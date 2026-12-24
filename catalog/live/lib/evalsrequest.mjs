// evalsrequest.mjs — lectura acotada del cuerpo de `POST /evals/<acción>` (spec 044, R24, R42). Responsabilidad
// ÚNICA: decodificar el JSON con tope de 64 KiB y rechazar cualquier forma que ninguna acción espera.
// Razón de cambio: qué campos compuestos admite el tablero.
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { FORBIDDEN_KEYS } from '../../evals/lib/fsutil.mjs';

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_ENTRIES = 20;
const INVALID_JSON = { ok: false, status: 400, error: 'invalid-json' };
const strings = (value, max) => Array.isArray(value) && value.length <= max && value.every((v) => typeof v === 'string');

// El formulario de R42: objeto → listas → filas de valores simples. Nada más hondo ni más ancho.
function boundedForm(value, depth = 1) {
  if (value === null || typeof value !== 'object') return true;
  if (depth > 3) return false;
  const entries = Array.isArray(value) ? value.map((v) => ['', v]) : Object.entries(value);
  return entries.length <= MAX_ENTRIES && entries.every(([key, v]) => !FORBIDDEN_KEYS.has(key) && boundedForm(v, depth + 1));
}

// Campos compuestos admitidos: la selección de casos y sus particiones (R44), las rutas de contexto (R43) y el formulario (R42).
function allowedField(key, value) {
  if (FORBIDDEN_KEYS.has(key)) return false;
  if (value === null || typeof value !== 'object') return true;
  if (key === 'names') return strings(value, 10);   // R44: una propuesta trae hasta 10 casos.
  if (key === 'splits') return !Array.isArray(value) && strings(Object.values(value), 10) && !Object.keys(value).some((name) => FORBIDDEN_KEYS.has(name));
  if (key === 'context') return strings(value, 10);
  return key === 'form' && !Array.isArray(value) && boundedForm(value);
}

function parseBody(chunks) {
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (!body || typeof body !== 'object' || Array.isArray(body)) return INVALID_JSON;
    return Object.entries(body).every(([key, value]) => allowedField(key, value)) ? { ok: true, body } : INVALID_JSON;
  } catch { return INVALID_JSON; }
}

/** Al rebasar el límite se contesta enseguida y se descarta el resto sin cortar el 413. */
export function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((done) => {
    const chunks = [];
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) return done({ ok: false, status: 413, error: 'payload-too-large' });
      chunks.push(chunk);
    });
    req.once('end', () => { if (bytes <= maxBytes) done(parseBody(chunks)); });
    req.once('error', () => done(INVALID_JSON));
  });
}
