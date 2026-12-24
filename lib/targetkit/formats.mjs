// lib/targetkit/formats.mjs — formatos que chalc escribe en los proyectos: el bloque gestionado
// (markdown y TOML), las tablas MCP de Codex y el frontmatter YAML de las reglas .mdc.

import { assertSafeId } from '../ids.mjs';
import { t } from '../i18n.mjs';
import { fallbackRoot, readProjectRegularFile, recordProjectSkip, removeProjectPath, writeProjectFile } from '../projectfs.mjs';

export const START = '<!-- chalc:start -->';
export const END = '<!-- chalc:end -->';
// Marcadores para archivos TOML (comentarios válidos): mismo principio de bloque gestionado que en markdown.
export const TOML_START = '# chalc:start (no editar este bloque a mano)';
export const TOML_END = '# chalc:end';

// Marca de lo que chalc genera. Lo que la lleva es de chalc y se reemplaza al equipar; lo que no,
// puede ser del usuario y se respalda antes de tocarlo.
export const MANAGED_MARK = 'chalc:managed';

const occurrences = (text, marker) => text.split(marker).length - 1;

// `markers` permite gestionar bloques en formatos donde los comentarios HTML no valen (p. ej. TOML).
//
// Solo se reemplaza cuando hay EXACTAMENTE un inicio y un fin, en ese orden. Con un inicio huérfano
// (el usuario borró la última línea) se añadía un bloque nuevo al final y, en la ejecución siguiente,
// el reemplazo iba del inicio huérfano al fin del bloque nuevo y se llevaba por delante todo lo que el
// usuario escribió entre medias. Ante marcadores descabalados no se toca el archivo: se avisa y el
// bloque nuevo queda en `<archivo>.chalc-pending` para pegarlo a mano.
export async function writeManagedBlock(file, block, { start = START, end = END, root = fallbackRoot(file) } = {}) {
  const current = await readProjectRegularFile(root, file);
  if (current.status === 'unsafe') {
    recordProjectSkip(current.rel, current.reason);
    return { written: false };
  }
  const content = current.status === 'ok' ? current.text : '';
  const starts = occurrences(content, start);
  const ends = occurrences(content, end);
  let next;
  if (starts === 0 && ends === 0) {
    next = content.trimEnd() + (content ? '\n\n' : '') + block + '\n';
  } else if (starts === 1 && ends === 1 && content.indexOf(start) < content.indexOf(end)) {
    const from = content.indexOf(start);
    const to = content.indexOf(end) + end.length;
    next = content.slice(0, from) + block + content.slice(to);
  } else {
    const pending = `${file}.chalc-pending`;
    await writeProjectFile(root, pending, block + '\n');
    console.warn(`  ! ${t('kitMarkersUnpaired', file, starts, ends, pending)}`);
    return { written: false, pending };
  }
  const written = await writeProjectFile(root, file, next.endsWith('\n') ? next : next + '\n');
  return { written: written.ok };
}

// Quita el bloque de chalc de un archivo que ya no le toca (spec 021, R6): la inversa de `writeManagedBlock`,
// con su misma prudencia. Solo con EXACTAMENTE un inicio y un fin, en orden; si no, no se toca nada. Lo del
// usuario queda tal cual, salvo los blancos de la junta. Un archivo que solo tenía el bloque se borra.
// Devuelve { removed, deleted }.
export async function removeManagedBlock(file, { start = START, end = END, root = fallbackRoot(file) } = {}) {
  const current = await readProjectRegularFile(root, file);
  if (current.status !== 'ok') return { removed: false, deleted: false };
  const content = current.text;
  const from = content.indexOf(start);
  const to = content.indexOf(end);
  if (occurrences(content, start) !== 1 || occurrences(content, end) !== 1 || to < from) return { removed: false, deleted: false };
  const before = content.slice(0, from).trimEnd();
  const after = content.slice(to + end.length).replace(/^\s+/, '');
  const rest = [before, after].filter(Boolean).join('\n\n').trimEnd();
  if (!rest) {
    const removed = await removeProjectPath(root, file);
    return { removed: removed.ok, deleted: removed.ok };
  }
  const written = await writeProjectFile(root, file, `${rest}\n`);
  return { removed: written.ok, deleted: false };
}

// Serializa un escalar/array a TOML. Los strings van como basic strings (JSON.stringify es compatible).
function tomlValue(v) {
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(', ')}]`;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(String(v));
}

// Un texto cualquiera como cadena básica de TOML, en una línea. A diferencia de JSON, TOML tampoco admite DEL sin
// escapar. Nunca una cadena de comillas triples: el texto podría cerrarla y seguir con sus propias claves.
const TOML_ESCAPES = { '\\': '\\\\', '"': '\\"', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const tomlEscape = (char) => TOML_ESCAPES[char] || `\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
export const tomlString = (value) => `"${String(value ?? '').replace(/[\\"\u0000-\u001f\u007f]/g, tomlEscape)}"`;

// Clave TOML: bare si puede, citada si no (p. ej. env con puntos).
function tomlKey(k) {
  return /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(String(k));
}

// mcps → tablas TOML [mcp_servers.<id>] (formato de Codex CLI). Escalares/arrays inline;
// objetos anidados (env) como sub-tabla [mcp_servers.<id>.<clave>].
export function tomlMcpServers(mcps) {
  const lines = [];
  for (const m of mcps || []) {
    const id = assertSafeId(m.id, 'MCP id');
    lines.push(`[mcp_servers.${id}]`);
    const nested = [];
    for (const [k, v] of Object.entries(m.server || {})) {
      if (v && typeof v === 'object' && !Array.isArray(v)) { nested.push([k, v]); continue; }
      lines.push(`${tomlKey(k)} = ${tomlValue(v)}`);
    }
    for (const [k, obj] of nested) {
      lines.push('', `[mcp_servers.${id}.${tomlKey(k)}]`);
      for (const [ek, ev] of Object.entries(obj)) lines.push(`${tomlKey(ek)} = ${tomlValue(ev)}`);
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd() + (lines.length ? '\n' : '');
}

// Un valor de frontmatter YAML válido. Texto llano cuando no hay nada que YAML pueda malinterpretar;
// si no, comillas dobles con escapes JSON (un subconjunto válido de YAML). Sin esto, un resumen con
// «: » (`Revisa: …`) hacía fallar a cualquier parser estricto con «mapping values are not allowed».
const YAML_PLAIN = /^[\p{L}\p{N}][\p{L}\p{N} _.()/-]*$/u;
const YAML_RESERVED = /^(true|false|yes|no|on|off|null|~)$/i;
export function yamlScalar(value) {
  const text = String(value ?? '');
  return YAML_PLAIN.test(text) && !text.endsWith(' ') && !YAML_RESERVED.test(text) ? text : JSON.stringify(text);
}

// El valor de una línea `clave: valor` de frontmatter, sin las comillas con que pudo escribirse.
export function yamlValue(raw) {
  const text = raw.trim();
  if (text.startsWith('"')) { try { return JSON.parse(text); } catch { return text; } }
  if (text.startsWith("'") && text.endsWith("'") && text.length > 1) return text.slice(1, -1).replace(/''/g, "'");
  return text;
}

// El valor de una clave de primer nivel del frontmatter (sin los `---`), aunque ocupe varias líneas:
// escalar llano que sigue en líneas sangradas, o bloque `>` (plegado) / `|` (literal). '' si no está.
// Las skills de terceros lo usan (spec 025, R16): leer solo una línea cortaba la descripción.
// Stryker disable next-line Regex: un valor que empieza por `>` o `|` y sigue con texto no es YAML válido
const YAML_BLOCK_INDICATOR = /^[>|][+-]?$/;
export function frontmatterValue(frontmatter, key) {
  const lines = String(frontmatter).split(/\r?\n/);
  const keyLine = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (keyLine < 0) return '';
  const inlineText = lines[keyLine].slice(key.length + 1).trim();
  const followingLines = lines.slice(keyLine + 1);
  // Stryker disable next-line MethodExpression: una línea de solo espacios ya está sangrada, así que nunca es la siguiente clave
  const nextKey = followingLines.findIndex((line) => line.trim() && !/^[ \t]/.test(line));
  const continuation = (nextKey < 0 ? followingLines : followingLines.slice(0, nextKey))
    .map((line) => line.trim()).filter(Boolean);
  if (YAML_BLOCK_INDICATOR.test(inlineText)) return continuation.join(inlineText.startsWith('|') ? '\n' : ' ');
  if (/^["']/.test(inlineText)) return yamlValue(inlineText);
  return [inlineText, ...continuation].filter(Boolean).join(' ');
}

// Construye un archivo .mdc (Cursor) con frontmatter.
export function mdc({ description = '', globs = '', alwaysApply = false, body = '' }) {
  const fm = ['---', `description: ${yamlScalar(description)}`];
  if (globs) fm.push(`globs: ${globs}`);
  fm.push(`alwaysApply: ${alwaysApply}`, '---');
  return fm.join('\n') + '\n\n' + body.trim() + `\n\n<!-- ${MANAGED_MARK} -->\n`;
}
