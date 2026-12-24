// lib/safemerge.mjs — protección de fusiones JSON/TOML del proyecto contra anidamiento extremo y RangeError
// (spec 045, R5). Responsabilidad ÚNICA: comprobar profundidad antes de parsear/fusionar y avisar sin tocar
// el archivo cuando supera el límite seguro.

import { join } from 'node:path';
import { t } from './i18n.mjs';
import { readProjectRegularFile, recordProjectSkip } from './projectfs.mjs';
import { TARGET_LAYOUT } from './targetfiles.mjs';

export const MAX_CONFIG_DEPTH = 128;

// Avanza desde la comilla de apertura hasta el cierre de una cadena, respetando escapes.
function skipQuoted(text, start) {
  const quote = text[start];
  if (quote === "'") {
    const end = text.indexOf("'", start + 1);
    return end < 0 ? text.length - 1 : end;
  }
  for (let i = start + 1; i < text.length; i += 1) {
    if (text[i] === '\\') { i += 1; continue; }
    if (text[i] === '"') return i;
  }
  return text.length - 1;
}

/** Comprueba en tiempo lineal si un texto JSON supera `maxDepth` niveles de `{`/`[`. */
export function exceedsJsonDepth(text, maxDepth = MAX_CONFIG_DEPTH) {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') { i = skipQuoted(text, i); continue; }
    if (ch === '{' || ch === '[') {
      depth += 1;
      if (depth > maxDepth) return true;
    } else if (ch === '}' || ch === ']') {
      depth = Math.max(0, depth - 1);
    }
  }
  return false;
}

// Cuenta segmentos separados por `.` fuera de cadenas en una cabecera `[a.b.c]` o clave con puntos.
function dottedSegments(slice) {
  let count = 1;
  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice[i];
    if (ch === '"' || ch === "'") { i = skipQuoted(slice, i); continue; }
    if (ch === '.') count += 1;
  }
  return count;
}

// Quita un comentario `# …` fuera de cadenas y recorta espacios.
function stripTomlComment(line) {
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' || ch === "'") { i = skipQuoted(line, i); continue; }
    if (ch === '#') return line.slice(0, i).trim();
  }
  return line.trim();
}

// Comprueba si una línea TOML (sin comentarios) tiene cabecera o clave con puntos demasiado profunda.
function lineExceedsSegments(line, maxDepth) {
  if (line.startsWith('[') && line.endsWith(']')) {
    return dottedSegments(line.slice(1, -1)) > maxDepth;
  }
  const eq = line.indexOf('=');
  return eq > 0 && dottedSegments(line.slice(0, eq)) > maxDepth;
}

/** Comprueba en tiempo lineal si un TOML supera `maxDepth` en `{`/`[` o segmentos de tabla/clave. */
export function exceedsTomlDepth(text, maxDepth = MAX_CONFIG_DEPTH) {
  let depth = 0;
  for (const rawLine of String(text ?? '').split('\n')) {
    const line = stripTomlComment(rawLine);
    if (!line) continue;
    if (lineExceedsSegments(line, maxDepth)) return true;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"' || ch === "'") { i = skipQuoted(line, i); continue; }
      if (ch === '{' || ch === '[') {
        depth += 1;
        if (depth > maxDepth) return true;
      } else if (ch === '}' || ch === ']') {
        depth = Math.max(0, depth - 1);
      }
    }
  }
  return false;
}

/** Parsea JSON del proyecto sin abortar por anidamiento extremo o `RangeError`. */
export function safeParseProjectJson(text, maxDepth = MAX_CONFIG_DEPTH) {
  if (exceedsJsonDepth(text, maxDepth)) return { status: 'too-deep', value: null };
  try {
    return { status: 'ok', value: JSON.parse(text) };
  } catch (error) {
    return error instanceof RangeError
      ? { status: 'too-deep', value: null }
      : { status: 'invalid', value: null, error };
  }
}

/** Serializa JSON del proyecto capturando `RangeError` si la estructura excede la pila. */
export function safeStringifyProjectJson(value) {
  try {
    return { status: 'ok', text: `${JSON.stringify(value, null, 2)}\n` };
  } catch (error) {
    return { status: 'too-deep', text: null, error };
  }
}

/** Avisa (en el colector activo si lo hay, o directo a consola) que `rel` se dejó intacto por anidamiento. */
export function warnTooDeep(rel) {
  if (!recordProjectSkip(rel, 'too-deep')) console.warn(`  ! ${t('equipConfigTooDeep', rel)}`);
}

// Rutas de configuración del asistente en el proyecto que pueden traer anidamiento extremo al equipar.
function targetConfigPaths(targetName) {
  const layout = TARGET_LAYOUT[targetName];
  const entries = [];
  if (layout?.mcpFile) entries.push({ rel: layout.mcpFile.join('/'), format: layout.mcpFormat || 'json' });
  if (targetName === 'claude') {
    entries.push({ rel: '.claude/settings.json', format: 'json' });
    entries.push({ rel: '.claude/settings.local.json', format: 'json' });
  }
  return entries;
}

/** Revisa los JSON/TOML del asistente ya presentes en `projectPath` y avisa si alguno tiene anidamiento extremo. */
export async function inspectProjectConfigs(projectPath, targetName) {
  for (const { rel, format } of targetConfigPaths(targetName)) {
    const file = await readProjectRegularFile(projectPath, join(projectPath, ...rel.split('/')));
    if (file.status !== 'ok') continue;
    const tooDeep = format === 'toml' ? exceedsTomlDepth(file.text) : safeParseProjectJson(file.text).status === 'too-deep';
    if (tooDeep) warnTooDeep(rel);
  }
}
