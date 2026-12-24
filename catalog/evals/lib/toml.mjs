// toml.mjs — lector mínimo de servidores MCP en `.codex/config.toml` (spec 044, R1, R1f, R1g, R2).
// Responsabilidad ÚNICA: extraer las configuraciones de `mcp_servers` (cabeceras `[mcp_servers.<id>]`,
// claves con punto en la raíz y entradas dentro de `[mcp_servers]`) y señalar nombres reservados sin
// contaminar prototipos. Razón de cambio: sintaxis TOML admitida para MCP de Codex.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { FORBIDDEN_KEYS } from './fsutil.mjs';

const BARE_KEY = /^[A-Za-z0-9_-]+$/;
const INT_RE = /^-?\d+$/;
const MAX_TABLE_SEGMENTS = 64;

// Devuelve el índice justo después del cierre de una cadena que empieza en `start`, o -1 si no cierra.
function findStringEnd(text, start) {
  if (text[start] === "'") {
    const end = text.indexOf("'", start + 1);
    return end < 0 ? -1 : end + 1;
  }
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === '\\') { i += 1; continue; }
    if (text[i] === '"') return i + 1;
  }
  return -1;
}

// Busca la primera aparición de `target` fuera de cadenas entrecomilladas, o -1 si no aparece.
function findChar(text, target) {
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = findStringEnd(text, i);
      if (end < 0) return -1;
      i = end - 1;
    } else if (ch === target) {
      return i;
    }
  }
  return -1;
}

// Divide `text` por `sep` fuera de cadenas entrecomilladas; devuelve null si hay una cadena sin cerrar.
function splitBy(text, sep) {
  const parts = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = findStringEnd(text, i);
      if (end < 0) return null;
      i = end - 1;
    } else if (ch === sep) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Elimina un comentario `# ...` fuera de cadenas entrecomilladas y recorta espacios (incluido `\r`).
function stripComment(line) {
  const hash = findChar(line, '#');
  return (hash < 0 ? line : line.slice(0, hash)).trim();
}

// Parsea una cadena TOML: comillas dobles con escapes básicos (`\" \\ \n \t`) o comillas simples literales.
function parseString(text) {
  if (text.startsWith('"')) {
    try { return JSON.parse(text); } catch { return undefined; }
  }
  const literal = /^'([^']*)'$/.exec(text);
  return literal ? literal[1] : undefined;
}

// Parsea una clave TOML (bare o cadena entrecomillada) y devuelve su nombre o undefined.
function parseKey(raw) {
  const text = raw.trim();
  return BARE_KEY.test(text) ? text : parseString(text);
}

// Parsea un array de strings en una sola línea: `["a", 'b']`.
function parseStringArray(text) {
  const inner = text.slice(1, -1).trim();
  if (!inner) return [];
  const parts = splitBy(inner, ',');
  if (!parts) return undefined;
  if (!parts.at(-1).trim()) parts.pop();
  const values = [];
  for (const part of parts) {
    const value = parseString(part.trim());
    if (value === undefined) return undefined;
    values.push(value);
  }
  return values;
}

// Parsea los tipos soportados (string, boolean, entero, array de strings en una línea) o undefined.
function parseValue(raw) {
  const text = raw.trim();
  const str = parseString(text);
  if (str !== undefined) return str;
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (INT_RE.test(text)) return Number(text);
  if (text.startsWith('[') && text.endsWith(']')) return parseStringArray(text);
  return undefined;
}

// Garantiza el camino de objetos anidados `segments` dentro de `root` sin tocar claves prohibidas.
function ensureNode(root, segments) {
  let node = root;
  for (const segment of segments) {
    if (!Object.hasOwn(node, segment) || typeof node[segment] !== 'object' || Array.isArray(node[segment])) {
      node[segment] = {};
    }
    node = node[segment];
  }
  return node;
}

// Resuelve una cabecera `[...]` a uno de: `{ kind: 'mcp_root' }`, `{ kind: 'server', node, serverId }`,
// `{ kind: 'too_deep', serverId }`, `{ kind: 'reserved' }` o `{ kind: 'other' }`.
function parseHeader(servers, rawHeader) {
  const parts = splitBy(rawHeader, '.');
  if (!parts || parseKey(parts[0]) !== 'mcp_servers') return { kind: 'other' };
  if (parts.length === 1) return { kind: 'mcp_root' };
  const serverId = parseKey(parts[1]);
  if (!serverId) return { kind: 'other' };
  if (FORBIDDEN_KEYS.has(serverId)) return { kind: 'reserved' };
  if (parts.length > MAX_TABLE_SEGMENTS) return { kind: 'too_deep', serverId };
  const segments = parts.slice(2).map(parseKey);
  if (segments.some((segment) => !segment || FORBIDDEN_KEYS.has(segment))) return { kind: 'other' };
  return { kind: 'server', node: ensureNode(servers, [serverId, ...segments]), serverId };
}

// Asigna una clave con punto o tabla en línea (`parts[0]` = id del servidor) bajo `servers` (R1f, R1g).
function assignScopedEntry(state, parts, rhsRaw, line) {
  const serverId = parseKey(parts[0]);
  if (!serverId) return;
  const subParts = parts.slice(1);
  const rhs = rhsRaw.trim();
  const isInlineTable = !subParts.length && rhs.startsWith('{');
  if (!subParts.length && !isInlineTable) return;
  if (FORBIDDEN_KEYS.has(serverId)) { state.hasReserved = true; return; }
  ensureNode(state.servers, [serverId]);
  if (isInlineTable || subParts.length + 2 > MAX_TABLE_SEGMENTS) {
    state.recordRaw(serverId, line);
    return;
  }
  const segments = subParts.map(parseKey);
  if (segments.some((segment) => !segment)) { state.recordRaw(serverId, line); return; }
  if (segments.some((segment) => FORBIDDEN_KEYS.has(segment))) return;
  const value = parseValue(rhs);
  if (value === undefined) { state.recordRaw(serverId, line); return; }
  const parent = ensureNode(state.servers, [serverId, ...segments.slice(0, -1)]);
  parent[segments.at(-1)] = value;
}

// Procesa una línea dentro de la sección actual (`root`, `mcp_root` o `server`).
function parseAssignment(state, section, line) {
  const eq = findChar(line, '=');
  if (section.kind === 'server') {
    if (eq < 0) { state.recordRaw(section.serverId, line); return; }
    const key = parseKey(line.slice(0, eq));
    if (!key) { state.recordRaw(section.serverId, line); return; }
    if (FORBIDDEN_KEYS.has(key)) return;
    const value = parseValue(line.slice(eq + 1));
    if (value !== undefined) section.node[key] = value;
    else state.recordRaw(section.serverId, line);
    return;
  }
  if (eq < 0) return;
  const parts = splitBy(line.slice(0, eq), '.');
  if (!parts) return;
  const rhs = line.slice(eq + 1);
  if (section.kind === 'root') {
    if (parts.length >= 2 && parseKey(parts[0]) === 'mcp_servers') {
      assignScopedEntry(state, parts.slice(1), rhs, line);
    }
    return;
  }
  if (section.kind === 'mcp_root') {
    assignScopedEntry(state, parts, rhs, line);
  }
}

// Parsea las declaraciones de `mcp_servers`, recogiendo líneas no entendidas en `raw` y marcando nombres reservados.
function parseToml(text) {
  const servers = {};
  const raw = {};
  const state = {
    servers,
    hasReserved: false,
    recordRaw(serverId, line) {
      if (!Object.hasOwn(raw, serverId)) raw[serverId] = [];
      raw[serverId].push(line);
    }
  };
  let section = { kind: 'root' };
  const clean = String(text ?? '').replace(/^\uFEFF/, '');
  for (const rawLine of clean.split('\n')) {
    const line = stripComment(rawLine);
    if (!line) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      const target = parseHeader(servers, line.slice(1, -1));
      if (target.kind === 'reserved') { state.hasReserved = true; section = { kind: 'other' }; }
      else if (target.kind === 'too_deep') { state.recordRaw(target.serverId, line); section = { kind: 'other' }; }
      else section = target;
      continue;
    }
    if (section.kind !== 'other') parseAssignment(state, section, line);
  }
  return { servers, raw, hasReserved: state.hasReserved };
}

/**
 * Conservada por compatibilidad con pruebas congeladas (`evals-toml.test.mjs`, `revision-v01.test.mjs`).
 * Extrae las tablas de `mcp_servers` devolviendo un mapa `{ [id]: config }` sin `$raw` ni claves prohibidas.
 */
export const parseTomlMcpServers = (text) => parseToml(text).servers;

/** Extrae las configuraciones de `mcp_servers` (con `$raw` si hubo líneas no entendidas) y si hubo claves reservadas (R1f, R1g). */
export function inspectTomlMcp(text) {
  const { servers, raw, hasReserved } = parseToml(text);
  for (const [id, lines] of Object.entries(raw)) {
    servers[id] = { ...servers[id], $raw: lines };
  }
  return { servers, hasReserved };
}

/** Extrae las configuraciones de `mcp_servers` incorporando `$raw` si existen líneas no entendidas. */
export const parseTomlMcpConfig = (text) => inspectTomlMcp(text).servers;
