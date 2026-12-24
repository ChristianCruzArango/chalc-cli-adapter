// sessionlines.mjs — leer un registro enorme línea a línea (spec 044, R47). Responsabilidad ÚNICA: entregar
// cada línea de un archivo en flujo, sin retener las que pasan del tope ni seguir más allá del plazo.
// Razón de cambio: los límites de esa lectura.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

const READ_ONLY = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
const NEWLINE = 0x0a;

/** Abre un archivo regular solo para leer y sin seguir enlaces; `null` si no lo es o no se puede. */
export async function openSession(path) {
  let handle;
  try {
    if (!(await lstat(path)).isFile()) return null;
    handle = await open(path, READ_ONLY);
    if ((await handle.stat()).isFile()) return handle;
  } catch { /* desapareció o no es legible */ }
  await handle?.close().catch(() => {});
  return null;
}

// Junta los trozos de la línea en curso. Al pasar del tope los suelta y descarta hasta el salto siguiente.
function lineBuffer(maxLineBytes, onLine, stats) {
  let parts = [];
  let size = 0;
  const add = (piece) => {
    size += piece.length;
    if (size <= maxLineBytes) parts.push(piece);
    else parts = [];
  };
  const end = () => {
    if (size > maxLineBytes) stats.skipped += 1;
    else if (size) {
      stats.lines += 1;
      onLine(Buffer.concat(parts, size).toString('utf8'));
    }
    parts = [];
    size = 0;
  };
  return { add, end };
}

/** Llama a `onLine(texto)` por cada línea. Devuelve `{ lines, skipped, timedOut }`, o `null` si no se pudo abrir. */
export async function readLines(path, onLine, { maxLineBytes = 1024 * 1024, chunkBytes = 1024 * 1024, deadline = Infinity, clock = Date.now } = {}) {
  const handle = await openSession(path);
  if (!handle) return null;
  const stats = { lines: 0, skipped: 0, timedOut: false };
  const line = lineBuffer(maxLineBytes, onLine, stats);
  try {
    for await (const chunk of handle.createReadStream({ highWaterMark: chunkBytes, autoClose: false })) {
      if (clock() > deadline) { stats.timedOut = true; return stats; }
      let from = 0;
      for (let at = chunk.indexOf(NEWLINE); at !== -1; at = chunk.indexOf(NEWLINE, from)) {
        line.add(chunk.subarray(from, at));
        line.end();
        from = at + 1;
      }
      if (from < chunk.length) line.add(chunk.subarray(from));
    }
    line.end();
    return stats;
  } catch {
    return stats;   // El asistente puede estar escribiendo o rotando el archivo: vale lo ya leído.
  } finally {
    await handle.close().catch(() => {});
  }
}
