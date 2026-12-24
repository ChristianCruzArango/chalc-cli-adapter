// frontmatter.mjs — lectura mínima de frontmatter YAML (spec 044, R1). Responsabilidad ÚNICA: extraer
// `name` y `description` de un documento markdown con frontmatter. Razón de cambio: cómo se leen esos metadatos.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

const BLOCK_INDICATOR = /^[>|][+-]?$/;

// Extrae las líneas interiores del bloque `--- ... ---` inicial, o null si no existe.
function frontmatterLines(text) {
  const lines = String(text ?? '').split('\n');
  if (lines[0].trimEnd() !== '---') return null;
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
  return end < 0 ? null : lines.slice(1, end);
}

// Lee una clave de primer nivel del frontmatter, admitiendo comillas, continuaciones sangradas y bloques `|` / `>`.
function readKey(lines, key) {
  const prefix = `${key}:`;
  const start = lines.findIndex((line) => line.startsWith(prefix));
  if (start < 0) return '';
  const inline = lines[start].slice(prefix.length).trim();
  if (inline.startsWith('"')) {
    try { return JSON.parse(inline); } catch { return inline; }
  }
  if (inline.startsWith("'") && inline.endsWith("'") && inline.length > 1) {
    return inline.slice(1, -1).replace(/''/g, "'");
  }
  const rest = lines.slice(start + 1);
  const nextKey = rest.findIndex((line) => line.trim() && !/^[ \t]/.test(line));
  const continuation = (nextKey < 0 ? rest : rest.slice(0, nextKey)).map((line) => line.trim()).filter(Boolean);
  if (BLOCK_INDICATOR.test(inline)) return continuation.join(inline.startsWith('|') ? '\n' : ' ');
  return [inline, ...continuation].filter(Boolean).join(' ');
}

/** Devuelve `{ name, description }` extraídos del frontmatter de `text` (vacíos si no hay frontmatter). */
export function parseFrontmatter(text) {
  const lines = frontmatterLines(text);
  if (!lines) return { name: '', description: '' };
  return { name: readKey(lines, 'name'), description: readKey(lines, 'description') };
}
