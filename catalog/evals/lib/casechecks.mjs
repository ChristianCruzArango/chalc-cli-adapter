// casechecks.mjs — comprobaciones deterministas por caso (spec 044, R7, R10, R15, R17).
// Responsabilidad ÚNICA: tomar instantánea segura de la copia de trabajo, evaluar cada
// comprobación determinista sobre respuesta, archivos, diff, comandos y trayectoria, y
// agregar el resultado final del caso. Razón de cambio: tipos o reglas de comprobación.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { spawn } from 'node:child_process';
import { lstat, readdir, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { StringDecoder } from 'node:string_decoder';
import { runInNewContext } from 'node:vm';
import { childEnv } from './childenv.mjs';
import { commandMissing } from './commandmissing.mjs';
import { cmp, inspectRegularDir, isSafeFile, openSafeRead, readSafeFile, resolveInsideRoot } from './fsutil.mjs';
import { gradeResults } from './grader.mjs';

const IS_WINDOWS = process.platform === 'win32';
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_TEXT_LEN = 1024 * 1024;
const MAX_REGEX_PATTERN = 1000;
const REGEX_TIMEOUT_MS = 500;
const MAX_SNAPSHOT_DEPTH = 8;
const MAX_SNAPSHOT_FILES = 2000;
const VALID_REGEX_FLAGS = new Set(['d', 'g', 'i', 'm', 's', 'u', 'y']);
const VALID_CHECK_STATUSES = new Set(['pass', 'fail', 'unsupported', 'env-error']);

const outcome = (status, detail = '') => ({ status, detail });
const capText = (text) => text.slice(0, MAX_TEXT_LEN);

// Confirma que ningún segmento de directorio entre `dir` y `dirname(fullPath)` es un enlace simbólico.
async function hasRegularAncestors(dir, fullPath) {
  const base = resolve(dir);
  const parent = dirname(resolve(fullPath));
  if (parent === base) return true;
  let cur = base;
  for (const part of relative(base, parent).split(sep)) {
    cur = join(cur, part);
    if ((await inspectRegularDir(dir, cur)).status !== 'ok') return false;
  }
  return true;
}

// Resuelve una ruta relativa dentro de `dir` verificando que todos sus directorios padre sean regulares.
async function resolveSafePath(dir, relPath) {
  const full = resolveInsideRoot(dir, relPath);
  if (!full || !(await hasRegularAncestors(dir, full))) return null;
  return full;
}

// Lee como máximo 1 MiB de un archivo regular dentro de `dir` (sin seguir enlaces).
async function readCappedFile(dir, relPath) {
  const full = await resolveSafePath(dir, relPath);
  if (!full) return null;
  const opened = await openSafeRead(dir, full);
  if (opened.status !== 'ok') return null;
  try {
    const limit = Math.min(opened.size, MAX_TEXT_LEN);
    if (limit === 0) return '';
    const buf = Buffer.alloc(limit);
    let offset = 0;
    while (offset < limit) {
      const { bytesRead } = await opened.handle.read(buf, offset, limit - offset, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    return buf.subarray(0, offset).toString('utf8');
  } catch {
    return null;
  } finally {
    await opened.handle.close();
  }
}

// Compila una expresión regular acotada (≤ 1000 caracteres) eliminando flags con estado (`g`/`y`).
function compileRegex(pattern, flags = '') {
  if (typeof pattern !== 'string' || pattern.length > MAX_REGEX_PATTERN || typeof flags !== 'string') return null;
  let cleanFlags = '';
  for (const ch of flags) {
    if (!VALID_REGEX_FLAGS.has(ch)) return null;
    if (ch !== 'g' && ch !== 'y') cleanFlags += ch;
  }
  try { return new RegExp(pattern, cleanFlags); } catch { return null; }
}

// R7: el script es fijo. La regex y el texto del repo entran solo como datos.
async function matchRegex(re, text, failure) {
  try {
    const matched = runInNewContext('re.test(text)', { re, text }, { timeout: REGEX_TIMEOUT_MS });
    return matched ? outcome('pass') : outcome('fail', failure);
  } catch (err) {
    if (err.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') return outcome('env-error', 'regex');
    // Deja que el tablero cancele antes de encadenar otra regex costosa.
    await setImmediate();
    return outcome('env-error', 'regex-timeout');
  }
}

// Detiene el árbol completo de procesos del hijo: grupo POSIX o `taskkill /T /F` en Windows.
function killProcessTree(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (IS_WINDOWS) {
    try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; } catch { /* respaldo POSIX */ }
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch {
    try { child.kill('SIGKILL'); } catch { /* el proceso ya terminó */ }
  }
}

// Ejecuta un comando en `dir` capturando hasta 1 MiB de salida y matando su árbol al vencer el plazo.
function runShellCommand(dir, cmd, timeoutMs, signal) {
  return new Promise((done) => {
    const chunks = [];
    let totalBytes = 0;
    let timedOut = false;
    let settled = false;
    const child = spawn(cmd, { cwd: dir, shell: true, detached: !IS_WINDOWS, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv() });
    const abort = () => killProcessTree(child);
    signal?.addEventListener('abort', abort, { once: true });
    const collect = (chunk) => {
      if (totalBytes >= MAX_TEXT_LEN) return;
      const room = MAX_TEXT_LEN - totalBytes;
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
      totalBytes += Math.min(chunk.length, room);
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      done(result);
    };
    const timer = setTimeout(() => { timedOut = true; killProcessTree(child); }, timeoutMs);
    child.stdout?.on('data', collect);
    child.stderr?.on('data', collect);
    child.on('error', () => finish({ error: true, timedOut: false, code: 127, output: '' }));
    child.on('close', (code) => finish({ error: false, timedOut, code, output: Buffer.concat(chunks).toString('utf8') }));
  });
}

// Registra una clave en un objeto plano sin alterar su prototipo (p. ej. si existiera un archivo `__proto__`).
const defineSnapEntry = (snap, key, value) => Object.defineProperty(snap, key, { value, enumerable: true, writable: true, configurable: true });

// Recorrido común a la instantánea y a la selección de evidencia, sin seguir enlaces.
async function* snapshotPaths(dir, { maxDepth = MAX_SNAPSHOT_DEPTH, maxFiles = MAX_SNAPSHOT_FILES } = {}) {
  try { if (!(await stat(dir)).isDirectory()) return; } catch { return; }
  const stack = [{ rel: '', depth: 0 }];
  let seen = 0;
  while (stack.length && seen < maxFiles) {
    const { rel, depth } = stack.pop();
    const current = rel ? join(dir, ...rel.split('/')) : dir;
    let names;
    try { names = (await readdir(current)).sort(cmp); } catch { continue; }
    const dirs = [];
    for (const name of names) {
      if (name === '.git') continue;
      const childPath = join(current, name);
      let info;
      try { info = await lstat(childPath); } catch { continue; }
      const childRel = rel ? `${rel}/${name}` : name;
      if (info.isDirectory()) {
        if (depth < maxDepth) dirs.push({ rel: childRel, depth: depth + 1 });
        continue;
      }
      if (!info.isFile()) continue;
      seen += 1;
      yield childRel;
      if (seen >= maxFiles) break;
    }
    for (let i = dirs.length - 1; i >= 0; i -= 1) stack.push(dirs[i]);
  }
}

/** Instantánea de archivos regulares, con topes de profundidad (8) y cantidad (2000). */
export async function snapshotDir(dir, options) {
  const snap = {};
  for await (const path of snapshotPaths(dir, options)) {
    const read = await readSafeFile(dir, join(dir, path));
    if (read.status === 'ok') defineSnapEntry(snap, path, read.text);
  }
  return snap;
}

// R31: comparar por bloques para no confundir un archivo grande intacto con su prefijo.
async function changedPrefix(dir, path, before) {
  const full = await resolveSafePath(dir, path);
  if (!full) return null;
  const opened = await openSafeRead(dir, full);
  if (opened.status !== 'ok') return null;
  const { handle, size } = opened;
  try {
    const original = typeof before === 'string' && Buffer.byteLength(before) === size ? Buffer.from(before) : null;
    const block = Buffer.alloc(16 * 1024);
    let prefix = '';
    let offset = 0;
    while (offset < size) {
      const { bytesRead } = await handle.read(block, 0, Math.min(size - offset, block.length), offset);
      if (!bytesRead) return null;
      const chunk = block.subarray(0, bytesRead);
      if (!offset) prefix = new StringDecoder('utf8').write(chunk);
      if (!original || !chunk.equals(original.subarray(offset, offset + bytesRead))) return prefix;
      offset += bytesRead;
    }
    return original ? null : prefix;
  } catch { return null; } finally { await handle.close(); }
}

// Solo archivos de texto nuevos o modificados. No partir el último carácter UTF-8.
export async function changedFiles(dir, initial) {
  const files = [];
  for await (const path of snapshotPaths(dir)) {
    const text = await changedPrefix(dir, path, initial[path]);
    if (text === null || text.includes('\0') || text.includes('\uFFFD')) continue;
    files.push({ path, text });
    if (files.length === 10) break;
  }
  return files;
}

function checkOutputContains({ trajectory }, check) {
  if (typeof trajectory?.output !== 'string') return outcome('unsupported', 'output');
  return capText(trajectory.output).includes(String(check.text)) ? outcome('pass') : outcome('fail', check.text);
}

function checkOutputMatches({ trajectory }, check) {
  if (typeof trajectory?.output !== 'string') return outcome('unsupported', 'output');
  const re = compileRegex(check.pattern, check.flags);
  if (!re) return outcome('env-error', 'regex');
  return matchRegex(re, capText(trajectory.output), check.pattern);
}

async function checkFileExists({ dir }, check) {
  const full = await resolveSafePath(dir, check.path);
  return full && await isSafeFile(dir, full) ? outcome('pass') : outcome('fail', check.path);
}

async function checkFileContains({ dir }, check) {
  const text = await readCappedFile(dir, check.path);
  if (text === null) return outcome('fail', check.path);
  return text.includes(String(check.text)) ? outcome('pass') : outcome('fail', check.path);
}

async function checkFileMatches({ dir }, check) {
  const re = compileRegex(check.pattern, check.flags);
  if (!re) return outcome('env-error', 'regex');
  const text = await readCappedFile(dir, check.path);
  if (text === null) return outcome('fail', check.path);
  return matchRegex(re, text, check.path);
}

async function checkFileUnchanged({ dir, initial }, check) {
  const full = await resolveSafePath(dir, check.path);
  if (!full) return outcome('fail', check.path);
  const key = relative(resolve(dir), full).replace(/\\/g, '/');
  if (!initial || !Object.hasOwn(initial, key)) return outcome('fail', check.path);
  const read = await readSafeFile(dir, full);
  return read.status === 'ok' && read.text === initial[key] ? outcome('pass') : outcome('fail', check.path);
}

async function checkDiffEmpty({ dir, initial }) {
  const base = initial || {};
  const current = await snapshotDir(dir);
  const baseKeys = Object.keys(base);
  const curKeys = Object.keys(current);
  if (baseKeys.length !== curKeys.length) return outcome('fail', 'diff');
  for (const key of curKeys) {
    if (!Object.hasOwn(base, key) || base[key] !== current[key]) return outcome('fail', key);
  }
  return outcome('pass');
}

async function checkCommand({ dir, timeoutMs, signal }, check) {
  const outputRe = check.output !== undefined ? compileRegex(check.output, '') : null;
  if (check.output !== undefined && !outputRe) return outcome('env-error', 'regex');
  const limit = check.timeoutMs ?? timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const run = await runShellCommand(dir, check.run, limit, signal);
  if (run.timedOut) return outcome('fail', 'timeout');
  if (run.error || await commandMissing({ run: check.run, code: run.code, dir })) return outcome('env-error', `exit ${run.code}`);
  if (run.code !== (check.exit ?? 0)) return outcome('fail', `exit ${run.code}`);
  return outputRe ? matchRegex(outputRe, run.output, 'output') : outcome('pass');
}

function checkUsed(list, field) {
  return ({ trajectory }, check) => {
    const observed = trajectory?.[list];
    if (!Array.isArray(observed)) return outcome('unsupported', list);
    const name = check[field];
    return observed.includes(name) === (check.used ?? true) ? outcome('pass') : outcome('fail', name);
  };
}

function checkToolCalled({ trajectory }, check) {
  if (!Array.isArray(trajectory?.tools)) return outcome('unsupported', 'tools');
  const wanted = check.called ?? true;
  return trajectory.tools.includes(check.tool) === wanted ? outcome('pass') : outcome('fail', check.tool);
}

function checkMaxTurns({ trajectory }, check) {
  if (!Number.isFinite(trajectory?.turns)) return outcome('unsupported', 'turns');
  return trajectory.turns <= check.max ? outcome('pass') : outcome('fail', String(trajectory.turns));
}

function checkMaxTime({ trajectory }, check) {
  if (!Number.isFinite(trajectory?.durationMs)) return outcome('unsupported', 'durationMs');
  return trajectory.durationMs <= check.seconds * 1000 ? outcome('pass') : outcome('fail', String(trajectory.durationMs));
}

async function checkJudge({ judge }, check) {
  if (typeof judge !== 'function') return outcome('unsupported', 'judge');
  let res;
  try {
    res = await judge(check);
  } catch {
    return outcome('env-error', 'judge-error');
  }
  if (!res || !VALID_CHECK_STATUSES.has(res.status)) return outcome('env-error', 'judge-unparseable');
  const detail = typeof res.detail === 'string' && res.detail
    ? res.detail
    : (typeof res.reasoning === 'string' ? res.reasoning : '');
  const out = outcome(res.status, detail);
  if (typeof res.reasoning === 'string') out.reasoning = res.reasoning;
  if (typeof res.score === 'number' && Number.isFinite(res.score)) out.score = res.score;
  return out;
}

const HANDLERS = {
  'output-contains': checkOutputContains,
  'output-matches': checkOutputMatches,
  'file-exists': checkFileExists,
  'file-contains': checkFileContains,
  'file-matches': checkFileMatches,
  'file-unchanged': checkFileUnchanged,
  'diff-empty': checkDiffEmpty,
  command: checkCommand,
  'skill-used': checkUsed('skills', 'skill'),
  'agent-used': checkUsed('agents', 'agent'),
  'tool-called': checkToolCalled,
  'max-turns': checkMaxTurns,
  'max-time': checkMaxTime,
  judge: checkJudge
};

async function checkExpectations(grade, input) {
  const { expectations } = input;
  let rows;
  let detail = 'grade-unparseable';
  if (grade) {
    try {
      const result = await grade(input);
      if (result?.ok === true) rows = gradeResults(result.results, expectations);
      else if (result?.reason === 'env-error' && typeof result.detail === 'string') detail = result.detail;
    } catch { /* Una calificación incompleta no puntúa ninguna expectativa. */ }
  }
  return expectations.map((text, i) => {
    const entry = { id: `expectation-${i + 1}`, kind: 'expectation', text };
    if (!grade) return { ...entry, ...outcome('unsupported', 'grade') };
    if (!rows) return { ...entry, ...outcome('env-error', detail) };
    return { ...entry, ...outcome(rows[i].passed ? 'pass' : 'fail', rows[i].evidence) };
  });
}

/**
 * Ejecuta las comprobaciones de un caso y devuelve `[{ id, kind, status, detail }]`.
 * `status` ∈ `'pass' | 'fail' | 'unsupported' | 'env-error'`. Si se inyecta `judge`, evalúa los
 * checks `judge`; sin él, quedan `unsupported`.
 */
export async function runCaseChecks({
  dir, initial = {}, trajectory = {}, checks = [], timeoutMs = DEFAULT_TIMEOUT_MS, judge = null, signal,
  grade, expectations, expected, files = []
}) {
  const ctx = { dir, initial, trajectory, timeoutMs, judge, signal };
  const results = [];
  for (const check of checks) {
    if (signal?.aborted) break;
    const handler = Object.hasOwn(HANDLERS, check.kind) ? HANDLERS[check.kind] : null;
    const res = handler ? await handler(ctx, check) : outcome('unsupported', 'unknown-kind');
    const entry = { id: check.id, kind: check.kind, status: res.status, detail: res.detail };
    if (res.reasoning !== undefined) entry.reasoning = res.reasoning;
    if (res.score !== undefined) entry.score = res.score;
    results.push(entry);
  }
  if (expectations?.length && !signal?.aborted) {
    const input = { expectations, expected, output: trajectory.output, files };
    results.push(...await checkExpectations(grade, input));
  }
  return results;
}

/**
 * Agrega los resultados de un caso: `env-error` domina, luego `fail`, luego `pass`;
 * si solo hay no soportadas (o ninguna), devuelve `unsupported`.
 */
export function caseOutcome(results) {
  if (!Array.isArray(results)) return 'unsupported';
  if (results.some((r) => r.status === 'env-error')) return 'env-error';
  if (results.some((r) => r.status === 'fail')) return 'fail';
  if (results.some((r) => r.status === 'pass')) return 'pass';
  return 'unsupported';
}
