// Spec 044, R34–R35. Consultas revisables y optimización con prueba reservada.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { itemSources } from './aisources.mjs';
import { proposalDir, publish } from './author.mjs';
import { createCandidate, locateItem } from './candidates.mjs';
import { runCaseChecks } from './casechecks.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { cmp, inspectDirChain, readSafeFile } from './fsutil.mjs';
import { realItem } from './itemlinks.mjs';
import { findLastJsonObject, promptFailure, renderPrompt, runIsolatedPrompt } from './judge.mjs';
import { copyProject, writeInsideDir } from './workspace.mjs';

const QUERIES = readFileSync(new URL('../prompts/queries.prompt.xml', import.meta.url), 'utf8');
const REWRITE = readFileSync(new URL('../prompts/rewrite.prompt.xml', import.meta.url), 'utf8');
const reject = reason => ({ ok: false, reason });
const validText = (s, limit) => typeof s === 'string' && s.trim() && s.length <= limit && !s.includes('\0');
export const REPETITIONS = 3;
export const ITERATIONS = 3;
export const boundedCount = n => Number.isInteger(n) && n >= 1 && n <= 10;

export function buildQueriesPrompt({ item, sources, lang }) {
  return renderPrompt(QUERIES, lang, { TARGET: item.id, SOURCES: JSON.stringify(sources) });
}

function validateQueries(rows, item) {
  const invalid = reject('invalid-queries');
  if (item.kind !== 'skill' || !Array.isArray(rows) || rows.length < 16 || rows.length > 20) return invalid;
  const seen = new Set(), queries = [];
  let positives = 0;
  for (const row of rows) {
    if (!validText(row?.query, 500) || typeof row.should !== 'boolean') return invalid;
    const key = row.query.trim().toLowerCase();
    if (key.includes(item.id.toLowerCase())) return reject('names-target');
    if (seen.has(key)) return invalid;
    seen.add(key);
    if (row.should) positives++;
    queries.push({ query: row.query, should: row.should });
  }
  const negatives = rows.length - positives;
  if (positives < 8 || positives > 10 || negatives < 8 || negatives > 10) return invalid;
  return { ok: true, queries };
}

export function parseQueriesReply(text, item) {
  const data = findLastJsonObject(text);
  return data ? validateQueries(data.queries, item) : reject('unparseable');
}

export async function proposeQueries({ root, item, assistant, lang, model, timeoutMs, signal, yes }) {
  if (yes !== true) return reject('needs-approval');
  const dir = proposalDir(root, item);
  if (item.kind !== 'skill' || !dir || (await inspectDirChain(root, dir)).status === 'unsafe') return reject('unsafe-path');
  // R40: un enlace que sale del proyecto se rechaza antes de llamar a la IA.
  const real = Array.isArray(item.paths) ? await realItem(resolve(root), item) : null;
  if (real && !real.ok) return real;
  const prompt = buildQueriesPrompt({ item, sources: await itemSources(root, item), lang });
  const reply = await runIsolatedPrompt({ assistant, lang, model, timeoutMs, signal, yes, prompt }, 'queries');
  if (reply.status === 'env-error') return promptFailure(reply);
  const parsed = parseQueriesReply(reply.output, item);
  if (!parsed.ok) return parsed;
  const { queries } = parsed, { costUsd } = reply;
  const content = JSON.stringify({ item: { kind: item.kind, id: item.id }, queries, costUsd, createdAt: new Date().toISOString() });
  for (let n = 1; n <= 20; n++) {
    const result = await publish(root, dir, `queries-${n}.json`, content);
    if (result === 'written') return { ok: true, n, queries, costUsd };
    if (result === 'unsafe') return reject('unsafe-path');
  }
  return reject('limit');
}

export async function loadQueries(root, item, n) {
  const dir = proposalDir(root, item);
  const missing = reject('no-proposal');
  if (!dir || !Number.isInteger(n) || n < 1 || n > 20 || (await inspectDirChain(root, dir)).status !== 'ok') return missing;
  const { text } = await readSafeFile(root, join(dir, `queries-${n}.json`), 128 * 1024);
  try {
    const data = JSON.parse(text);
    if (data.item.kind !== item.kind || data.item.id !== item.id) return missing;
    return validateQueries(data.queries, item);
  } catch { return missing; }
}

export function splitQueries(queries) {
  const hash = q => createHash('sha256').update(q.query).digest('base64');
  const sorted = [...queries].sort((a, b) => cmp(hash(a), hash(b)));
  const cut = Math.ceil(sorted.length * 0.6);
  return { train: sorted.slice(0, cut), test: sorted.slice(cut) };
}

// Preserva los saltos de línea, las claves vecinas y el cuerpo. Entrecomilla
// escalares que YAML podría interpretar como tipos, comentarios o estructuras.
function replaceDescription(text, description) {
  const lines = text.split('\n');
  const start = lines.findIndex(s => s.startsWith('description:'));
  let end = start + 1;
  for (let i = end; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (!/^[ \t]/.test(lines[i])) break;
    end = i + 1;
  }
  const plain = /^\p{L}[\p{L}\p{N} .,()-]*$/u.test(description) && !/^(yes|no|on|off|true|false|null)$/i.test(description);
  const line = 'description: ' + (plain ? description : JSON.stringify(description));
  lines.splice(start, end - start, line + (lines[start].endsWith('\r') ? '\r' : ''));
  return lines.join('\n');
}

// R40: la skill se lee por su ruta real. `mirrors` repite cada archivo en la ruta del enlace para las
// copias de prueba, donde los enlaces internos son carpetas reales.
async function skillFiles(root, item) {
  const located = await locateItem(root, item);
  if (!located.ok) return located.cause ? located : reject('invalid-description');
  const files = [];
  for (const path of located.item.paths) {
    const full = join(root, path);
    if ((await inspectDirChain(root, dirname(full))).status !== 'ok') return reject('invalid-description');
    const { text } = await readSafeFile(root, full, 1024 * 1024);
    const { description } = parseFrontmatter(text);
    if (!description || text.includes('\uFFFD') || text.includes('\0')) return reject('invalid-description');
    files.push({ path, text, description });
  }
  const mirrors = located.aliases.flatMap(({ from, to }) => files
    .filter(({ path }) => path.startsWith(`${to}/`))
    .map(file => ({ ...file, path: from + file.path.slice(to.length) })));
  return { ok: true, files, mirrors };
}

// El enlace pudo cambiar durante la búsqueda: el candidato solo se crea para las rutas que se midieron.
async function sameFiles(root, item, files) {
  const located = await locateItem(root, item);
  if (!located.ok) return located;
  const same = located.item.paths.length === files.length && files.every(({ path }, i) => path === located.item.paths[i]);
  return same ? located : reject('unsafe');
}

async function install(dir, files, description) {
  for (const file of files) {
    const full = join(dir, file.path);
    const content = replaceDescription(file.text, description);
    if ((await inspectDirChain(dir, dirname(full))).status !== 'ok' || !await writeInsideDir(dir, full, content)) return false;
  }
  return true;
}

async function inCopy(ctx, description, prompt, action) {
  const copy = await copyProject(ctx.root);
  try {
    if (!await install(copy.dir, [...ctx.files, ...ctx.mirrors], description)) return reject('unsafe');
    const result = await runIsolatedPrompt({ ...ctx, workspace: copy.dir, prompt }, action);
    return result.status === 'env-error' ? promptFailure(result) : result;
  } finally { await copy.cleanup(); }
}

async function activation(ctx, { query, description }) {
  const reply = await inCopy(ctx, description, query, 'activation');
  if (reply.reason) return reply;
  const checks = [{ kind: 'skill-used', skill: ctx.item.id }];
  const [result] = await runCaseChecks({ checks, trajectory: reply.trajectory });
  return result.status === 'unsupported' ? null : result.status === 'pass';
}

async function askReviewer(ctx, prompt) {
  const { reviewer: assistant, timeoutMs, signal, yes } = ctx;
  const result = await runIsolatedPrompt({ assistant, timeoutMs, signal, yes, prompt }, 'rewrite');
  return result.status === 'env-error' ? promptFailure(result) : result;
}

async function rewriteDescription(ctx, { description, failures }) {
  const prompt = renderPrompt(REWRITE, ctx.lang, {
    TARGET: ctx.item.id, DESCRIPTION: description, FAILURES: JSON.stringify(failures)
  });
  // R52: el proveedor solo redacta; no necesita la copia del proyecto.
  const reply = ctx.reviewer ? await askReviewer(ctx, prompt) : await inCopy(ctx, description, prompt, 'rewrite');
  return reply.reason ? reply : findLastJsonObject(reply.output)?.description;
}

async function measure(rows, description, ctx) {
  const failures = [];
  let hits = 0, count = 0;
  for (const row of rows) {
    for (let i = 0; i < ctx.runsPerQuery; i++) {
      if (ctx.signal?.aborted) return promptFailure({ detail: 'cancelled' });
      const used = await ctx.runQuery({ query: row.query, description });
      if (used?.reason) return used;
      if (typeof used !== 'boolean') continue;
      count++;
      if (used === row.should) hits++;
      else failures.push(row);
    }
  }
  return { rate: count ? hits / count : null, failures };
}

async function search(ctx, queries) {
  const { train, test } = splitQueries(queries);
  const history = [];
  let best, description = ctx.files[0].description;
  for (let iteration = 0; iteration <= ctx.maxIterations; iteration++) {
    const fit = await measure(train, description, ctx);
    if (fit.reason) return fit;
    const held = await measure(test, description, ctx);
    if (held.reason) return held;
    if (held.rate === null) return reject('unmeasurable');
    const score = { description, train: fit.rate, test: held.rate, iteration };
    history.push(score);
    if (!best || score.test > best.test) best = score;
    await ctx.onProgress?.(score);
    if (best.test === 1 || iteration === ctx.maxIterations) break;
    description = await ctx.rewrite({ description, failures: fit.failures });
    if (description?.reason) return description;
    if (!validText(description, 1024) || /[\r\n\u0085\u2028\u2029]/.test(description)) return reject('invalid-description');
  }
  return { ok: true, best, history, n: null };
}

export async function optimizeDescription({ root, item, queries, runsPerQuery = REPETITIONS,
  maxIterations = ITERATIONS, runQuery, rewrite, onProgress, yes, assistant, reviewer, lang, model, timeoutMs, signal }) {
  if (yes !== true) return reject('needs-approval');
  if (!boundedCount(maxIterations) || !boundedCount(runsPerQuery)) return reject('invalid-count');
  const parsed = validateQueries(queries, item);
  if (!parsed.ok) return parsed;
  if (!runQuery && assistant?.observes && !assistant.observes.has('skills')) return reject('unmeasurable');
  const located = await skillFiles(root, item);
  if (!located.ok) return located;
  const { files, mirrors } = located;
  const ctx = { root, item, files, mirrors, runsPerQuery, maxIterations, yes, assistant, reviewer, lang, model, timeoutMs, signal, onProgress };
  ctx.runQuery = runQuery ?? (args => activation(ctx, args));
  ctx.rewrite = rewrite ?? (args => rewriteDescription(ctx, args));
  const result = await search(ctx, parsed.queries);
  if (!result.ok || result.best.iteration === 0) return result;
  const current = await sameFiles(root, item, files);
  if (!current.ok) return current;
  const candidate = await createCandidate(root, item);
  if (!candidate.ok) return candidate;
  const dir = await inspectDirChain(root, join(root, candidate.dir));
  if (dir.status !== 'ok' || !await install(dir.realDir, files, result.best.description)) return reject('unsafe');
  return { ...result, n: candidate.n };
}
