// yamlsubset.mjs — parser iterativo del subconjunto YAML para evals (spec 044, R6). Responsabilidad
// ÚNICA: interpretar mapas, listas, escalares, comillas, bloques `|`/`>` y comentarios `#` sin
// recursión ligada a la entrada y rechazando construcciones fuera del subconjunto con línea 1-based.
// Razón de cambio: reglas sintácticas del subconjunto YAML.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { FORBIDDEN_KEYS } from './fsutil.mjs';

export const MAX_YAML_DEPTH = 32;
const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const UNSUPPORTED_PREFIX_RE = /^[&*![{?]/;
const BLOCK_HEADER_RE = /^([>|][+-]?)(?:$|[ \t]*(?:#.*)?$)/;

const fail = (line, code) => ({ ok: false, line, code });

function countIndent(line) {
  let spaces = 0;
  while (spaces < line.length && line[spaces] === ' ') spaces += 1;
  return { spaces, tab: line[spaces] === '\t' };
}

function stripInlineComment(text) {
  if (text[0] === '#') return '';
  for (let i = 1; i < text.length; i += 1) {
    if (text[i] === '#' && (text[i - 1] === ' ' || text[i - 1] === '\t')) return text.slice(0, i).trimEnd();
  }
  return text.trimEnd();
}

const validQuoteTail = (after) => !after.trim() || /^[ \t]+#/.test(after);

function findQuoteEnd(raw, quote) {
  for (let i = 1; i < raw.length; i += 1) {
    if (quote === '"' && raw[i] === '\\') { i += 1; continue; }
    if (raw[i] !== quote) continue;
    if (quote === "'" && raw[i + 1] === "'") { i += 1; continue; }
    return i;
  }
  return -1;
}

function parseQuoted(raw, quote) {
  const end = findQuoteEnd(raw, quote);
  if (end < 0 || !validQuoteTail(raw.slice(end + 1))) return { error: 'bad-quote' };
  if (quote === "'") return { value: raw.slice(1, end).replace(/''/g, "'") };
  try {
    return { value: JSON.parse(raw.slice(0, end + 1)) };
  } catch {
    return { error: 'bad-quote' };
  }
}

function parseScalar(raw) {
  const s = raw.trimStart();
  if (!s || s[0] === '#') return { value: null };
  if (s[0] === '"' || s[0] === "'") return parseQuoted(s, s[0]);
  const clean = stripInlineComment(s);
  if (!clean) return { value: null };
  if (UNSUPPORTED_PREFIX_RE.test(clean)) return { error: 'unsupported' };
  if (clean === 'null') return { value: null };
  if (clean === 'true') return { value: true };
  if (clean === 'false') return { value: false };
  if (NUMBER_RE.test(clean)) {
    const num = Number(clean);
    if (Number.isFinite(num)) return { value: num };
  }
  return { value: clean };
}

function parseQuotedKey(content) {
  const quote = content[0];
  const end = findQuoteEnd(content, quote);
  if (end < 0) return { error: 'bad-quote' };
  let next = end + 1;
  while (next < content.length && content[next] === ' ') next += 1;
  if (content[next] !== ':' || (next + 1 < content.length && content[next + 1] !== ' ' && content[next + 1] !== '\t')) {
    return { isMap: false };
  }
  const decoded = parseQuoted(content.slice(0, end + 1), quote);
  return decoded.error ? decoded : { isMap: true, key: decoded.value, rest: content.slice(next + 1) };
}

function parseKeyValue(content) {
  if (content[0] === '"' || content[0] === "'") return parseQuotedKey(content);
  if (UNSUPPORTED_PREFIX_RE.test(content)) return { error: 'unsupported' };
  for (let i = 0; i < content.length; i += 1) {
    if (content[i] === '#' && i > 0 && (content[i - 1] === ' ' || content[i - 1] === '\t')) break;
    if (content[i] === ':' && (i + 1 === content.length || content[i + 1] === ' ' || content[i + 1] === '\t')) {
      const key = content.slice(0, i).trimEnd();
      return key ? { isMap: true, key, rest: content.slice(i + 1) } : { error: 'unsupported' };
    }
  }
  return { isMap: false };
}

function foldBlockLines(lines) {
  let out = '';
  let blanks = 0;
  let started = false;
  for (const line of lines) {
    if (!line.length) { blanks += 1; continue; }
    out = started ? `${out}${blanks ? '\n'.repeat(blanks) : ' '}${line}` : `${'\n'.repeat(blanks)}${line}`;
    started = true;
    blanks = 0;
  }
  return out;
}

function readBlockScalar(lines, startIdx, parentIndent, indicator) {
  let blockIndent = -1;
  const rawLines = [];
  let i = startIdx;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { rawLines.push(''); i += 1; continue; }
    const { spaces, tab } = countIndent(line);
    if (tab && (blockIndent < 0 || spaces < blockIndent)) return { error: 'tab-indent', line: i + 1 };
    if (spaces <= parentIndent) break;
    if (blockIndent < 0) blockIndent = spaces;
    else if (spaces < blockIndent) return { error: 'bad-indent', line: i + 1 };
    // En `>` las líneas más sangradas conservan saltos en YAML; fuera del subconjunto → unsupported.
    else if (indicator[0] === '>' && (spaces > blockIndent || tab)) return { error: 'unsupported', line: i + 1 };
    rawLines.push(line.slice(blockIndent));
    i += 1;
  }
  let last = rawLines.length - 1;
  while (last >= 0 && !rawLines[last].length) last -= 1;
  const chomp = indicator[1] || '';
  if (last < 0) return { value: chomp === '+' ? '\n'.repeat(rawLines.length) : '', nextIdx: i };
  const content = rawLines.slice(0, last + 1);
  const body = indicator[0] === '|' ? content.join('\n') : foldBlockLines(content);
  const tail = chomp === '-' ? '' : chomp === '+' ? '\n'.repeat(rawLines.length - last) : '\n';
  return { value: `${body}${tail}`, nextIdx: i };
}

function readBlockFromHeader(state, parentIndent, headerText, lineNo) {
  const match = BLOCK_HEADER_RE.exec(headerText);
  if (!match) return { error: fail(lineNo, 'unsupported') };
  const blk = readBlockScalar(state.lines, state.i + 1, parentIndent, match[1]);
  if (blk.error) return { error: fail(blk.line, blk.error) };
  state.i = blk.nextIdx;
  return { value: blk.value };
}

function assignMapEntry(state, frame, kv, lineNo) {
  if (FORBIDDEN_KEYS.has(kv.key)) return fail(lineNo, 'forbidden-key');
  if (Object.hasOwn(frame.value, kv.key)) return fail(lineNo, 'duplicate-key');
  const valStr = kv.rest.trimStart();
  if (valStr[0] === '|' || valStr[0] === '>') {
    const blk = readBlockFromHeader(state, frame.indent, valStr, lineNo);
    if (blk.error) return blk.error;
    frame.value[kv.key] = blk.value;
    return null;
  }
  if (!valStr || valStr[0] === '#') {
    frame.value[kv.key] = null;
    state.pending = { container: frame.value, key: kv.key, parentIndent: frame.indent, allowSameIndentSeq: true };
    state.i += 1;
    return null;
  }
  // R31: la lista vacía de comprobaciones solo es válida con expectativas (lo verifica el lint).
  const sc = (kv.key === 'checks' || kv.key === 'allow') && stripInlineComment(valStr) === '[]' ? { value: [] } : parseScalar(valStr);
  if (sc.error) return fail(lineNo, sc.error);
  frame.value[kv.key] = sc.value;
  state.i += 1;
  return null;
}

function processSeqLine(state, top, content, lineNo) {
  const afterDash = content.slice(1);
  let spAfter = 0;
  while (spAfter < afterDash.length && afterDash[spAfter] === ' ') spAfter += 1;
  if (afterDash[spAfter] === '\t') return fail(lineNo, 'tab-indent');
  const itemContent = afterDash.slice(spAfter);
  if (!itemContent || itemContent[0] === '#') {
    top.value.push(null);
    state.pending = { container: top.value, key: top.value.length - 1, parentIndent: top.indent, allowSameIndentSeq: false };
    state.i += 1;
    return null;
  }
  // Lista compacta anidada (`- - x`, `- - id: x`, `- -`): fuera del subconjunto → unsupported.
  if (itemContent === '-' || itemContent.startsWith('- ') || itemContent.startsWith('-\t')) {
    return fail(lineNo, 'unsupported');
  }
  if (itemContent[0] === '|' || itemContent[0] === '>') {
    const blk = readBlockFromHeader(state, top.indent, itemContent, lineNo);
    if (blk.error) return blk.error;
    top.value.push(blk.value);
    return null;
  }
  const kv = parseKeyValue(itemContent);
  if (kv.error) return fail(lineNo, kv.error);
  if (kv.isMap) {
    if (state.stack.length >= MAX_YAML_DEPTH) return fail(lineNo, 'too-deep');
    const frame = { type: 'map', indent: top.indent + 1 + spAfter, value: {} };
    top.value.push(frame.value);
    state.stack.push(frame);
    return assignMapEntry(state, frame, kv, lineNo);
  }
  const sc = parseScalar(itemContent);
  if (sc.error) return fail(lineNo, sc.error);
  top.value.push(sc.value);
  state.i += 1;
  return null;
}

function resolvePending(state, spaces, isSeqItem, lineNo) {
  if (!state.pending) return null;
  const p = state.pending;
  state.pending = null;
  if (spaces <= p.parentIndent && !(p.allowSameIndentSeq && isSeqItem && spaces === p.parentIndent)) return null;
  if (state.stack.length >= MAX_YAML_DEPTH) return fail(lineNo, 'too-deep');
  const child = isSeqItem ? [] : {};
  p.container[p.key] = child;
  state.stack.push({ type: isSeqItem ? 'seq' : 'map', indent: spaces, value: child });
  return null;
}

function initRoot(state, lineInfo) {
  const { spaces, content, isSeqItem, lineNo } = lineInfo;
  state.hasRoot = true;
  if (isSeqItem) {
    state.root = [];
    state.stack.push({ type: 'seq', indent: spaces, value: state.root });
    return null;
  }
  const kv = parseKeyValue(content);
  if (kv.error) return fail(lineNo, kv.error);
  if (kv.isMap) {
    state.root = {};
    state.stack.push({ type: 'map', indent: spaces, value: state.root });
    return null;
  }
  const sc = parseScalar(content);
  if (sc.error) return fail(lineNo, sc.error);
  state.root = sc.value;
  state.i += 1;
  return { doneLine: true };
}

function alignStack(stack, spaces, isSeqItem) {
  while (stack.length && spaces < stack[stack.length - 1].indent) stack.pop();
  const top = stack[stack.length - 1];
  if (stack.length > 1 && top.type === 'seq' && !isSeqItem && top.indent === spaces && stack[stack.length - 2].indent === spaces) {
    stack.pop();
  }
  const current = stack[stack.length - 1];
  return current && current.indent === spaces ? current : null;
}

function stepLine(state) {
  const line = state.lines[state.i];
  const lineNo = state.i + 1;
  const { spaces, tab } = countIndent(line);
  const content = line.slice(spaces);
  if (!content.trim() || content[0] === '#') { state.i += 1; return null; }
  if (tab || content.startsWith('-\t')) return fail(lineNo, 'tab-indent');
  const trimmed = content.trimEnd();
  if (trimmed === '---' || trimmed === '...') return fail(lineNo, 'unsupported');
  const isSeqItem = content === '-' || content.startsWith('- ');

  const pendingErr = resolvePending(state, spaces, isSeqItem, lineNo);
  if (pendingErr) return pendingErr;
  if (!state.hasRoot) {
    const res = initRoot(state, { spaces, content, isSeqItem, lineNo });
    if (res?.ok === false) return res;
    if (res?.doneLine) return null;
  }
  const top = alignStack(state.stack, spaces, isSeqItem);
  if (!top) return fail(lineNo, 'bad-indent');
  if (top.type === 'seq') return isSeqItem ? processSeqLine(state, top, content, lineNo) : fail(lineNo, 'bad-indent');
  if (isSeqItem) return fail(lineNo, 'bad-indent');
  const kv = parseKeyValue(content);
  if (kv.error) return fail(lineNo, kv.error);
  return kv.isMap ? assignMapEntry(state, top, kv, lineNo) : fail(lineNo, 'bad-indent');
}

/**
 * Parsea de forma iterativa el subconjunto YAML de evals (mapas, listas, escalares, comillas, `|` y `>`,
 * comentarios `#`). Rechaza características fuera del subconjunto y anidamiento > 32 con línea 1-based.
 */
export function parseYamlSubset(text) {
  const normalized = String(text ?? '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  // Quita el elemento vacío tras el salto final para no inflar `|+` al final del archivo.
  if (normalized.endsWith('\n')) lines.pop();
  const state = { lines, i: 0, stack: [], pending: null, hasRoot: false, root: null };
  while (state.i < lines.length) {
    const err = stepLine(state);
    if (err) return err;
  }
  return { ok: true, value: state.hasRoot ? state.root : null };
}
