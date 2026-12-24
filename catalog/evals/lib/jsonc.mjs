// jsonc.mjs — lector mínimo de JSONC (spec 044, R1h). Responsabilidad ÚNICA: eliminar BOM, comentarios
// `//` y `/* */` fuera de cadenas (respetando escapes) y comas finales antes de `}`/`]` en tiempo lineal,
// y devolver el objeto resultante de `JSON.parse`. Razón de cambio: sintaxis JSONC admitida en MCP/hooks.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

const isWhitespace = (ch) => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';

// Avanza desde la comilla de apertura de una cadena JSON hasta el índice de su comilla de cierre (o el final).
function skipString(text, start) {
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === '\\') { i += 1; continue; }
    if (text[i] === '"') return i;
  }
  return text.length - 1;
}

// Quita comentarios `//` y `/* */` fuera de cadenas en una sola pasada lineal; devuelve null si un `/*` no cierra.
function stripComments(text) {
  const parts = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') { i = skipString(text, i); continue; }
    if (ch !== '/') continue;
    const next = text[i + 1];
    if (next === '/') {
      parts.push(text.slice(start, i), ' ');
      let end = i + 2;
      while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end += 1;
      start = end;
      i = end - 1;
    } else if (next === '*') {
      const close = text.indexOf('*/', i + 2);
      if (close < 0) return null;
      parts.push(text.slice(start, i), ' ');
      start = close + 2;
      i = close + 1;
    }
  }
  if (!parts.length) return text;
  parts.push(text.slice(start));
  return parts.join('');
}

// Quita comas finales seguidas solo de espacios y `}` o `]` fuera de cadenas (en tiempo lineal).
function stripTrailingCommas(text) {
  const parts = [];
  let start = 0;
  let prev = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') { i = skipString(text, i); prev = '"'; continue; }
    if (ch === ',' && prev && prev !== '[' && prev !== '{' && prev !== ',') {
      let next = i + 1;
      while (next < text.length && isWhitespace(text[next])) next += 1;
      if (text[next] === '}' || text[next] === ']') {
        parts.push(text.slice(start, i));
        start = i + 1;
        continue;
      }
    }
    if (!isWhitespace(ch)) prev = ch;
  }
  if (!parts.length) return text;
  parts.push(text.slice(start));
  return parts.join('');
}

/**
 * Parsea un documento JSONC (BOM opcional, comentarios `//` y `/* *\/` fuera de cadenas y comas finales)
 * y devuelve el objeto plano resultante, o `null` si es inválido o no es un objeto.
 */
export function parseJsoncObject(text) {
  if (typeof text !== 'string') return null;
  const clean = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const noComments = stripComments(clean);
  if (noComments === null) return null;
  try {
    const parsed = JSON.parse(stripTrailingCommas(noComments));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
