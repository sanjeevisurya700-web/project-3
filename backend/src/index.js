import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { authRouter, requireAuth } from './auth.js';
import { initDb } from './db.js';
import { filesRouter } from './files.js';

if (!process.env.JWT_SECRET || !process.env.DATABASE_URL) {
  console.error('Missing JWT_SECRET or DATABASE_URL. Copy backend/.env.example to backend/.env and fill it in.');
  process.exit(1);
}

const app = express();
const origins = (process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors(origins.length && !origins.includes('*') ? { origin: origins } : undefined));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRouter);
app.use('/api/files', requireAuth, filesRouter);

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.name === 'EngineError') return res.status(400).json({ error: err.message });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large.' });
  if (err.status === 400) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const port = Number(process.env.PORT || 4000); // Render injects PORT
await initDb();
app.listen(port, () => console.log(`API listening on http://localhost:${port}`));
