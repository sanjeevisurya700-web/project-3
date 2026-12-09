import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(here, '../../engine/engine.py');

export class EngineError extends Error {}

/** Run one request against the Python/pandas engine and resolve with its JSON reply. */
export function runEngine(request, { timeoutMs = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.env.PYTHON_BIN || 'python', [SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new EngineError('Processing timed out. Try a smaller file.'));
    }, timeoutMs);

    proc.stdout.on('data', (d) => (out += d));
    proc.stderr.on('data', (d) => (err += d));
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start the Python engine (${e.message}). Check PYTHON_BIN.`));
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      let json;
      try {
        json = JSON.parse(out);
      } catch {
        return reject(new Error(`Engine produced no valid output (exit ${code}): ${err.slice(-500)}`));
      }
      if (json.error) return reject(new EngineError(json.error));
      resolve(json);
    });
    proc.stdin.end(JSON.stringify(request));
  });
}
