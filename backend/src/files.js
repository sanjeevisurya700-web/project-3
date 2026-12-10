import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { pool } from './db.js';
import { runEngine } from './engine.js';

const ALLOWED = new Set(['.csv', '.xlsx', '.xls']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 25) * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    ALLOWED.has(path.extname(file.originalname).toLowerCase())
      ? cb(null, true)
      : cb(Object.assign(new Error('Only CSV and Excel (.xlsx, .xls) files are supported.'), { status: 400 })),
});

export const filesRouter = Router();

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(s);
const tmpName = (ext) => path.join(os.tmpdir(), `${crypto.randomUUID()}${ext}`);

/** Write bytes to a temp file (the engine reads from disk), run fn(path), always clean up. */
async function withTempFile(buffer, originalName, fn) {
  const p = tmpName(path.extname(originalName).toLowerCase());
  await fs.writeFile(p, buffer);
  try {
    return await fn(p);
  } finally {
    fs.rm(p, { force: true });
  }
}

async function ownedFile(req, res) {
  if (!isUuid(req.params.id)) return res.status(404).json({ error: 'File not found.' }), null;
  const { rows } = await pool.query(
    'SELECT id, original_name, row_count, col_count FROM files WHERE id = $1 AND user_id = $2', [req.params.id, req.userId]);
  if (!rows[0]) return res.status(404).json({ error: 'File not found.' }), null;
  return rows[0];
}

/** Run the engine against a stored file's bytes. */
async function engineOn(f, request) {
  const { rows } = await pool.query('SELECT content FROM files WHERE id = $1', [f.id]);
  return withTempFile(rows[0].content, f.original_name, (p) => runEngine({ ...request, path: p }));
}

// A workflow graph is stored as-is, but only if it looks like {nodes:[], edges:[]} and is a sane size.
const cleanGraph = (g) =>
  g && Array.isArray(g.nodes) && Array.isArray(g.edges) && g.nodes.length <= 200 && g.edges.length <= 400 ? { nodes: g.nodes, edges: g.edges } : null;

const cleanOps = (ops) => (Array.isArray(ops) ? ops.filter((o) => o && typeof o === 'object') : []);

// ---- list / upload / delete -------------------------------------------------

filesRouter.get('/', asyncRoute(async (req, res) => {
  const { rows } = await pool.query(
    `SELECT f.id, f.original_name, f.size_bytes, f.row_count, f.col_count, f.created_at,
            (SELECT count(*) FROM cleaning_operations o WHERE o.file_id = f.id)::int AS versions
       FROM files f WHERE f.user_id = $1 ORDER BY f.created_at DESC`, [req.userId]);
  res.json({ files: rows });
}));

filesRouter.post('/', upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });
  try {
    const info = await withTempFile(req.file.buffer, req.file.originalname, (p) =>
      runEngine({ action: 'preview', path: p, ops: [], page: 1, page_size: 1 }));
    const { rows } = await pool.query(
      `INSERT INTO files (user_id, original_name, content, size_bytes, row_count, col_count)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, original_name, size_bytes, row_count, col_count, created_at`,
      [req.userId, req.file.originalname, req.file.buffer, req.file.size, info.total_rows, info.profile.columns]);
    res.status(201).json({ file: rows[0] });
  } catch (e) {
    if (e.name === 'EngineError') return res.status(400).json({ error: `Could not read this file: ${e.message}` });
    throw e;
  }
}));

filesRouter.delete('/:id', asyncRoute(async (req, res) => {
  const f = await ownedFile(req, res);
  if (!f) return;
  await pool.query('DELETE FROM files WHERE id = $1', [f.id]);
  res.status(204).end();
}));

// ---- preview (live, nothing saved) -----------------------------------------

filesRouter.post('/:id/preview', asyncRoute(async (req, res) => {
  const f = await ownedFile(req, res);
  if (!f) return;
  const { ops, page, pageSize, sortBy, sortDir, search } = req.body || {};
  res.json(await engineOn(f, {
    action: 'preview', ops: cleanOps(ops), page, page_size: pageSize,
    sort_by: typeof sortBy === 'string' ? sortBy : undefined,
    sort_dir: sortDir === 'desc' ? 'desc' : 'asc',
    search: typeof search === 'string' ? search.slice(0, 100) : undefined,
  }));
}));

// ---- saved pipelines / history ---------------------------------------------

filesRouter.get('/:id/operations', asyncRoute(async (req, res) => {
  const f = await ownedFile(req, res);
  if (!f) return;
  const { rows } = await pool.query(
    `SELECT id, ops, graph, rows_before, rows_after, cols_after, exported_format, created_at
       FROM cleaning_operations WHERE file_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100`, [f.id]);
  res.json({ history: rows, active: rows[0]?.ops ?? [], graph: rows[0]?.graph ?? null });
}));

async function record(f, userId, ops, result, format = null, graph = null) {
  await pool.query(
    `INSERT INTO cleaning_operations (file_id, user_id, ops, graph, rows_before, rows_after, cols_after, exported_format)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [f.id, userId, JSON.stringify(ops), graph ? JSON.stringify(graph) : null, f.row_count, result.rows, result.columns, format]);
}

filesRouter.post('/:id/operations', asyncRoute(async (req, res) => {
  const f = await ownedFile(req, res);
  if (!f) return;
  const ops = cleanOps(req.body?.ops);
  // run it first so an invalid pipeline is never stored
  const info = await engineOn(f, { action: 'preview', ops, page: 1, page_size: 1 });
  await record(f, req.userId, ops, { rows: info.total_rows, columns: info.profile.columns }, null, cleanGraph(req.body?.graph));
  res.status(201).json({ saved: true, rows: info.total_rows });
}));

// ---- export -----------------------------------------------------------------

filesRouter.post('/:id/export', asyncRoute(async (req, res) => {
  const f = await ownedFile(req, res);
  if (!f) return;
  const format = req.body?.format === 'xlsx' ? 'xlsx' : 'csv';
  const ops = cleanOps(req.body?.ops);
  const out = tmpName(`.${format}`);
  try {
    const result = await engineOn(f, { action: 'export', ops, out_path: out, format });
    await record(f, req.userId, ops, result, format, cleanGraph(req.body?.graph));
    const base = path.parse(f.original_name).name.replace(/[^\w.-]+/g, '_');
    res.download(out, `${base}_cleaned.${format}`, () => fs.rm(out, { force: true }));
  } catch (e) {
    fs.rm(out, { force: true });
    throw e;
  }
}));
