// judge.mjs — juez IA opcional para calificar respuestas contra una rúbrica (spec 044, R16, R17).
// Responsabilidad ÚNICA: construir el prompt XML (estándar HALLC) neutralizando cierres de etiqueta,
// parsear de forma iterativa y acotada el último objeto JSON con razonamiento y veredicto/nota, y
// lanzar el mismo asistente equipado en una carpeta temporal vacía con plazo y cancelación.
// Razón de cambio: plantilla del juez, formato de calificación o ejecución aislada del juez.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AI_TIMEOUT_MS } from './aitimeouts.mjs';
import { childEnv } from './childenv.mjs';

const IS_WINDOWS = process.platform === 'win32';
const MAX_PROMPT_FIELD = 256 * 1024;
const MAX_RUBRIC_ITEMS = 200;
const MAX_REPLY_CHARS = 1024 * 1024;
const MAX_JSON_ATTEMPTS = 128;
const MAX_STDOUT_BYTES = 4 * 1024 * 1024;
const CMD_UNSAFE = /[&|<>()^%!\r\n]/;
const RM_OPTS = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };

const BINARY_SCHEMA = '{ "reasoning": "<step-by-step analysis>", "verdict": "pass" | "fail" }';
const SCALE_SCHEMA = '{ "reasoning": "<step-by-step analysis>", "score": 1 | 2 | 3 | 4 | 5 } (4 or 5 = pass, 1 to 3 = fail)';

const JUDGE_TEMPLATE = readFileSync(new URL('../prompts/judge.prompt.xml', import.meta.url), 'utf8');

export const escapeXmlClose = (value) => String(value ?? '').slice(0, MAX_PROMPT_FIELD).replace(/<\//g, '<\\/');

export function renderPrompt(template, lang, fields) {
  const vars = { ...fields, LANGUAGE: lang === 'es' ? 'Spanish' : 'English' };
  return template.replace(/\$\{(\w+)\}/g, (match, key) => Object.hasOwn(vars, key) ? escapeXmlClose(vars[key]) : match);
}

function isPromptPortable(cmd, isWindows) {
  if (!isWindows || (cmd.stdin !== null && cmd.stdin !== undefined)) return true;
  return !(Array.isArray(cmd.args) && cmd.args.some((arg) => CMD_UNSAFE.test(String(arg))));
}

function killProcessTree(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (IS_WINDOWS) {
    try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; } catch { /* respaldo POSIX */ }
  }
  try { process.kill(-child.pid, 'SIGKILL'); } catch {
    try { child.kill('SIGKILL'); } catch { /* el proceso ya terminó */ }
  }
}

function formatRubric(rubric, lang) {
  const items = Array.isArray(rubric)
    ? rubric.slice(0, MAX_RUBRIC_ITEMS).filter((item) => typeof item === 'string' && item.trim())
    : [];
  if (!items.length) return lang === 'es' ? '(sin criterios adicionales)' : '(none)';
  return items.map((item) => `- ${escapeXmlClose(item)}`).join('\n');
}

/**
 * Construye el prompt XML (estándar HALLC) del juez con rúbrica, encargo y respuesta como datos
 * (neutralizando `</` para impedir que los datos cierren su etiqueta).
 */
export function buildJudgePrompt({ rubric = [], task = '', output = '', scoring = 'binary', lang = 'en' } = {}) {
  const vars = {
    LANGUAGE: lang === 'es' ? 'Spanish' : 'English',
    SCHEMA: scoring === 'scale' ? SCALE_SCHEMA : BINARY_SCHEMA,
    TASK: escapeXmlClose(task),
    RUBRIC: formatRubric(rubric, lang),
    RESPONSE: escapeXmlClose(output)
  };
  return JUDGE_TEMPLATE.replace(/\$\{(\w+)\}/g, (match, key) => (Object.hasOwn(vars, key) ? vars[key] : match));
}

// Recorre `text` en una sola pasada iterativa recolectando pares `{...}` equilibrados sin recursión.
function extractJsonSpans(text) {
  const spans = [];
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '"' || ch === '\n' || ch === '\r') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') { stack.push(i); continue; }
    if (ch === '}' && stack.length) spans.push([stack.pop(), i]);
  }
  return spans;
}

export function findLastJsonObject(text) {
  if (typeof text !== 'string' || text.length > MAX_STDOUT_BYTES) return null;
  const spans = extractJsonSpans(text);
  let attempts = 0;
  for (let i = spans.length - 1; i >= 0 && attempts < MAX_JSON_ATTEMPTS; i -= 1) {
    const [start, end] = spans[i];
    attempts += 1;
    try {
      const parsed = JSON.parse(text.slice(start, end + 1));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch { /* probar el bloque anterior */ }
  }
  return null;
}

/**
 * Interpreta la respuesta del juez tomando el último objeto JSON válido del texto.
 * Exige `reasoning` no vacío y `verdict` (`pass`|`fail`) en `binary` o `score` entero 1..5 en `scale` (≥ 4 pasa).
 */
export function parseJudgeReply(text, scoring) {
  if (typeof text !== 'string') return { status: 'env-error', detail: 'judge-unparseable' };
  const parsed = findLastJsonObject(text.slice(0, MAX_REPLY_CHARS));
  if (!parsed || !Object.hasOwn(parsed, 'reasoning') || typeof parsed.reasoning !== 'string' || !parsed.reasoning.trim()) {
    return { status: 'env-error', detail: 'judge-unparseable' };
  }
  if (scoring === 'binary') {
    if (!Object.hasOwn(parsed, 'verdict') || (parsed.verdict !== 'pass' && parsed.verdict !== 'fail')) {
      return { status: 'env-error', detail: 'judge-unparseable' };
    }
    return { status: parsed.verdict, reasoning: parsed.reasoning };
  }
  if (scoring === 'scale') {
    const score = Object.hasOwn(parsed, 'score') ? parsed.score : null;
    if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) {
      return { status: 'env-error', detail: 'judge-unparseable' };
    }
    return { status: score >= 4 ? 'pass' : 'fail', reasoning: parsed.reasoning, score };
  }
  return { status: 'env-error', detail: 'judge-unparseable' };
}

function spawnJudge(cmd, { cwd, timeoutMs, signal, maxStdoutBytes }) {
  if (signal?.aborted) return Promise.resolve({ cancelled: true });
  return new Promise((done) => {
    const chunks = [];
    let bytes = 0;
    let truncated = false;
    let timedOut = false;
    let cancelled = false;
    let settled = false;
    const opts = { cwd, shell: false, detached: !IS_WINDOWS, windowsHide: true, stdio: [cmd.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], env: childEnv() };
    let child;
    // Windows rechaza de forma síncrona algunos binarios (`.cmd` sin shell).
    try { child = spawn(cmd.file, cmd.args, opts); } catch (err) { return done({ spawnError: err.code || 'spawn-error', code: null, stdout: '' }); }
    const onAbort = () => { cancelled = true; killProcessTree(child); };
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      done(res);
    };
    const timer = setTimeout(() => { timedOut = true; killProcessTree(child); }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout?.on('data', (chunk) => {
      if (bytes + chunk.length > maxStdoutBytes) truncated = true;
      if (bytes >= maxStdoutBytes) return;
      const room = maxStdoutBytes - bytes;
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
      bytes += Math.min(chunk.length, room);
    });
    child.stderr?.resume();
    if (child.stdin) {
      child.stdin.on('error', () => {});
      if (cmd.stdin != null) child.stdin.write(String(cmd.stdin));
      child.stdin.end();
    }
    child.on('error', (err) => finish({ cancelled, timedOut, spawnError: err.code || 'spawn-error', code: null, stdout: '' }));
    child.on('close', (code) => finish({ cancelled, timedOut, truncated, spawnError: null, code, stdout: Buffer.concat(chunks).toString('utf8') }));
  });
}

/**
 * Lanza el mismo asistente equipado en una carpeta temporal vacía con el prompt del juez
 * y devuelve `{ status, reasoning?, score?, detail?, costUsd }`.
 */
export async function runJudge({
  assistant, rubric = [], task = '', output = '', scoring = 'binary', lang = 'en',
  model = null, timeoutMs = AI_TIMEOUT_MS.judge, signal = null, isWindows = IS_WINDOWS, maxStdoutBytes = MAX_STDOUT_BYTES
} = {}) {
  const prompt = buildJudgePrompt({ rubric, task, output, scoring, lang });
  const res = await executePrompt({ assistant, prompt, model, timeoutMs, signal, isWindows, maxStdoutBytes }, true);
  if (res.status === 'env-error') return res;
  return { ...parseJudgeReply(res.output, scoring), costUsd: res.costUsd };
}

// R30, R31, R35: mismo aislamiento y tratamiento de errores para todos los formatos de respuesta.
export async function runIsolatedPrompt(options, action = 'judge') {
  if (options.yes !== true) return { status: 'env-error', detail: 'needs-approval', costUsd: null };
  const timeoutMs = options.timeoutMs ?? AI_TIMEOUT_MS[action];
  try {
    const reply = await executePrompt({ ...options, timeoutMs }, false);
    if (reply.detail === 'judge-timeout') reply.timeoutMs = timeoutMs;
    return reply;
  } catch {
    return { status: 'env-error', detail: 'assistant-error', costUsd: null };
  }
}

// R35a: la optimización alterna dos plazos distintos. Se conserva el que se agotó.
export function promptFailure({ detail, timeoutMs }) {
  const failure = { ok: false, reason: 'env-error', detail };
  if (timeoutMs !== undefined) failure.timeoutMs = timeoutMs;
  return failure;
}

async function executePrompt({
  assistant, prompt, model = null, timeoutMs, signal = null, isWindows = IS_WINDOWS,
  maxStdoutBytes = MAX_STDOUT_BYTES, workspace
}, allowTruncated) {
  // R52: un proveedor de texto contesta por su API; no hay proceso ni carpeta que preparar.
  if (typeof assistant?.ask === 'function') return assistant.ask({ prompt, timeoutMs, signal });
  if (!assistant || typeof assistant.command !== 'function' || typeof assistant.parse !== 'function') {
    return { status: 'env-error', detail: 'judge-unavailable', costUsd: null };
  }
  const cmd = assistant.command({ prompt, model });
  if (!isPromptPortable(cmd, isWindows)) {
    return { status: 'env-error', detail: 'prompt-not-portable', costUsd: null };
  }
  const dir = workspace || await mkdtemp(join(tmpdir(), 'chalc-eval-judge-'));
  try {
    const exec = await spawnJudge(cmd, { cwd: dir, timeoutMs, signal, maxStdoutBytes });
    if (exec.cancelled) return { status: 'env-error', detail: 'cancelled', costUsd: null };
    if (exec.timedOut) return { status: 'env-error', detail: 'judge-timeout', costUsd: null };
    if (exec.spawnError) return { status: 'env-error', detail: exec.spawnError, costUsd: null };
    if (exec.truncated && !allowTruncated) return { status: 'env-error', detail: 'output-too-large', costUsd: null };

    const lines = exec.stdout.length ? exec.stdout.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [];
    const parsed = assistant.parse(lines);
    const costUsd = typeof parsed?.costUsd === 'number' && Number.isFinite(parsed.costUsd) && parsed.costUsd >= 0 ? parsed.costUsd : null;
    if (Array.isArray(parsed?.faults) && parsed.faults.length) {
      return { status: 'env-error', detail: parsed.faults[0], costUsd };
    }
    if (parsed?.is_error === true) return { status: 'env-error', detail: 'assistant-error', costUsd };
    if (exec.code !== 0 || typeof parsed?.output !== 'string') {
      return { status: 'env-error', detail: exec.code !== 0 ? `exit ${exec.code}` : 'judge-unparseable', costUsd };
    }
    return { output: parsed.output, costUsd, trajectory: parsed };
  } finally {
    if (!workspace) await rm(dir, RM_OPTS).catch(() => {});
  }
}
