// Spec 044, R30, R30a y R35. Proponer, revisar y aceptar evals son pasos separados.
// El JSON guardado en el proyecto tampoco es de confianza: se vuelve a validar entero al aceptar.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { itemSources, projectTree } from './aisources.mjs';
import { gatherContext } from './contextpick.mjs';
import { serializeEval } from './draft.mjs';
import { lintEval } from './evallint.mjs';
import { FORBIDDEN_KEYS, inspectDirChain, isSafeFile, readSafeFile, writeAtomicFile } from './fsutil.mjs';
import { inventory } from './inventory.mjs';
import { findLastJsonObject, promptFailure, renderPrompt, runIsolatedPrompt } from './judge.mjs';
import { skillOrders } from './skillorders.mjs';
import { assignSplits, isSplit, trialsFor } from './splits.mjs';
import { isPortableRelPath } from './workspace.mjs';

const TEMPLATE = readFileSync(new URL('../prompts/author.prompt.xml', import.meta.url), 'utf8');
const CASE_FIELDS = new Set(['name', 'prompt', 'expected', 'expectations', 'files', 'checks', 'split', 'reference']);
const DEFAULT_MAX_CASES = 5;
/** R44: una propuesta de `author` trae de 6 a 10 casos para poder apartar los de prueba. */
export const MAX_PROPOSAL_CASES = 10;
const MAX_PROPOSAL_BYTES = 4 * 1024 * 1024;
const reject = reason => ({ ok: false, reason });
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// R43: `context` son archivos del proyecto, datos no confiables igual que las fuentes.
export function buildAuthorPrompt({ item, sources, tree, lang, context = [] }) {
  return renderPrompt(TEMPLATE, lang, {
    TARGET: `${item.kind}:${item.id}`, SOURCES: JSON.stringify(sources), TREE: JSON.stringify(tree),
    CONTEXT: JSON.stringify(context)
  });
}

/** Coste conocido de una propuesta: la elección de contexto más la redacción; null si no se sabe ninguno. */
export function proposalCost({ costUsd, contextCostUsd }) {
  const known = [costUsd, contextCostUsd].filter(Number.isFinite);
  return known.length ? known.reduce((sum, cost) => sum + cost, 0) : null;
}

// Rutas informativas de una propuesta guardada: nunca se abren, solo se muestran.
function contextPaths(value) {
  return Array.isArray(value) ? value.filter(safePath).slice(0, 30) : [];
}

// R44 y R45: la partición decide los intentos por defecto y la referencia viaja con el caso.
export function evalFromCase(item, c) {
  const { name, prompt, expected, expectations, files, checks = [], split, reference } = c;
  const { kind, id } = item;
  const usage = kind === 'skill' || kind === 'agent'
    ? [{ id: 'uses-target', kind: `${kind}-used`, [kind]: id, used: true }] : [];
  const only = { name, prompt, expected, expectations, ...(reference !== undefined && { reference }), checks: [...usage, ...checks] };
  return {
    name, type: 'capability', target: `${kind}:${id}`, trials: split === undefined ? 1 : trialsFor(split), timeout: 300, baseline: true,
    ...(split !== undefined && { split }), setup: { files }, cases: [only]
  };
}

export function safePath(path) {
  return isPortableRelPath(path) && path.length <= 4096 && !/[\\<>"|?*\x00-\x1f]/.test(path)
    && path.split('/').every(part => !/[. ]$/.test(part) && part.toLowerCase() !== '.git');
}

function fileProblem(files) {
  if (!record(files)) return 'invalid-case';
  const entries = Object.entries(files);
  if (entries.length > 10) return 'too-large';
  for (const [path, text] of entries) {
    if (!safePath(path) || FORBIDDEN_KEYS.has(path)) return 'unsafe-path';
    if (typeof text !== 'string' || text.includes('\0')) return 'invalid-case';
    if (Buffer.byteLength(text) > 64 * 1024) return 'too-large';
  }
}

function caseProblem(c, item) {
  if (!record(c)) return 'invalid-case';
  if (c.allow !== undefined || c.setup?.commands !== undefined || c.commands !== undefined
    || (Array.isArray(c.checks) && c.checks.some(k => k?.kind === 'command'))) return 'command-not-allowed';
  if (Object.keys(c).some(key => !CASE_FIELDS.has(key)) || typeof c.name !== 'string'
    || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(c.name) || !isPortableRelPath(c.name)
    || typeof c.prompt !== 'string' || c.prompt.length > 4000 || typeof c.expected !== 'string'
    || !Array.isArray(c.expectations) || (c.checks !== undefined && !Array.isArray(c.checks))
    || (c.split !== undefined && !isSplit(c.split))) return 'invalid-case';
  if (item.kind === 'skill' && c.prompt.toLowerCase().includes(item.id.toLowerCase())) return 'names-target';
  const problem = fileProblem(c.files);
  if (problem) return problem;
  if (c.checks?.some(k => k?.path !== undefined && !safePath(k.path))) return 'unsafe-path';
  const doc = evalFromCase(item, c);
  if (lintEval(doc, c.name).length) return 'invalid-case';
  if (Buffer.byteLength(serializeEval(doc)) > 1024 * 1024) return 'too-large';
}

function validateProposal(data, item, max = DEFAULT_MAX_CASES) {
  if (data.allow !== undefined || data.setup?.commands !== undefined || data.commands !== undefined) return reject('command-not-allowed');
  const { cases } = data;
  if (!Array.isArray(cases) || !cases.length || cases.length > max) return reject('invalid-case');
  const seen = new Set();
  for (const c of cases) {
    const reason = caseProblem(c, item);
    if (reason) return reject(reason);
    if (seen.has(c.name)) return reject('invalid-case');
    seen.add(c.name);
  }
  return { ok: true, cases };
}

/** Valida la respuesta de la IA. `max` es el tope de casos: 5 por compatibilidad, 10 en `author` (R44). */
export function parseAuthorReply(text, item, { max = DEFAULT_MAX_CASES } = {}) {
  const data = findLastJsonObject(text);
  return data ? validateProposal(data, item, max) : reject('unparseable');
}

// R44: el reparto lo decide chalc por el nombre, no la IA; el usuario puede cambiarlo después.
function withSplits(parsed) {
  if (!parsed.ok) return parsed;
  const splits = assignSplits(parsed.cases.map(c => c.name));
  return { ...parsed, cases: parsed.cases.map(c => ({ ...c, split: splits[c.name] })) };
}

export function proposalDir(root, item) {
  if (!safePath(item.id) || !/^(skill|agent|instructions|mcp|command|hook)$/.test(item.kind)) return null;
  return join(root, '.chalc', 'evals-out', 'proposals', `${item.kind}.${item.id}`);
}

export async function publish(root, dir, name, content) {
  if (await writeAtomicFile(root, dir, name, content, { exclusive: true })) return 'written';
  if ((await inspectDirChain(root, dir)).status === 'ok' && await isSafeFile(root, join(dir, name))) return 'kept';
  return 'unsafe';
}

// Solo el proyecto puede conceder permisos. Revisar todos los casos antes de publicar el primero.
async function localProposal(root, item, parsed) {
  if (!parsed.ok) return parsed;
  const allow = await skillOrders(root, item);
  if (!allow.length) return parsed;
  for (const c of parsed.cases) {
    const doc = { ...evalFromCase(item, c), allow };
    if (lintEval(doc, c.name).length) return reject('unsafe-path');
    if (Buffer.byteLength(serializeEval(doc)) > 1024 * 1024) return reject('too-large');
  }
  return { ...parsed, allow };
}

async function saveProposal(root, dir, record) {
  const content = JSON.stringify({ ...record, createdAt: new Date().toISOString() });
  if (Buffer.byteLength(content) > MAX_PROPOSAL_BYTES) return reject('too-large');
  for (let n = 1; n <= 20; n++) {
    const result = await publish(root, dir, `${n}.json`, content);
    if (result === 'written') return { ok: true, n };
    if (result === 'unsafe') return reject('unsafe-path');
  }
  return reject('limit');
}

// R43: con `context` del usuario hay una sola llamada; sin él, la IA elige antes qué archivos leer.
export async function proposeEvals({ root, item, assistant, lang, model, timeoutMs, signal, yes, context }) {
  if (yes !== true) return reject('needs-approval');
  const dir = proposalDir(root, item);
  if (!dir || (await inspectDirChain(root, dir)).status === 'unsafe') return reject('unsafe-path');
  const ask = prompt => runIsolatedPrompt({ assistant, prompt, model, timeoutMs, signal, yes }, 'author');
  const [sources, tree] = await Promise.all([itemSources(root, item), projectTree(root)]);
  const extra = await gatherContext({ root, item, sources, lang, context, ask });
  if (!extra.ok) return extra;
  const reply = await ask(buildAuthorPrompt({ item, sources, tree, lang, context: extra.files }));
  if (reply.status === 'env-error') return promptFailure(reply);
  const parsed = await localProposal(root, item, withSplits(parseAuthorReply(reply.output, item, { max: MAX_PROPOSAL_CASES })));
  if (!parsed.ok) return parsed;
  const { cases, allow } = parsed;
  const costs = { costUsd: reply.costUsd, contextCostUsd: extra.costUsd };
  const used = extra.files.map(file => file.path);
  const saved = await saveProposal(root, dir, { item, cases, allow, ...costs, context: used });
  return saved.ok ? { ...parsed, n: saved.n, ...costs, context: used } : saved;
}

export async function loadProposal(root, item, n) {
  const dir = proposalDir(root, item);
  if (!dir || !Number.isInteger(n) || n < 1 || n > 20 || (await inspectDirChain(root, dir)).status !== 'ok') {
    return reject('no-proposal');
  }
  const { text } = await readSafeFile(root, join(dir, `${n}.json`), MAX_PROPOSAL_BYTES);
  let data;
  try { data = JSON.parse(text); } catch { return reject('no-proposal'); }
  if (data?.item?.kind !== item.kind || data.item.id !== item.id) return reject('no-proposal');
  // La lista persistida es informativa. Nunca se usa como origen de permisos.
  const { allow, ...proposal } = data;
  const parsed = await localProposal(root, item, validateProposal(proposal, item, MAX_PROPOSAL_CASES));
  if (allow !== undefined && JSON.stringify(allow) !== JSON.stringify(parsed.allow)) return reject('command-not-allowed');
  return parsed.ok ? { ...parsed, context: contextPaths(data.context) } : parsed;
}

// `splits` (nombre → partición) es la elección del usuario al aceptar; lo demás conserva la sugerida.
export async function acceptProposal({ root, item, n, names, splits }) {
  const parsed = await loadProposal(root, item, n);
  if (!parsed.ok) return parsed;
  const chosen = splits === undefined ? {} : splits;
  if (!record(chosen) || Object.entries(chosen).some(([name, split]) => !isSplit(split) || !parsed.cases.some(c => c.name === name))) {
    return reject('invalid-case');
  }
  if (names !== undefined && (!Array.isArray(names) || names.some(name => !parsed.cases.some(c => c.name === name)))) {
    return reject('invalid-case');
  }
  const shared = (await inventory(root)).some(other => other.id === item.id && other.kind !== item.kind);
  const folder = shared ? `${item.kind}.${item.id}` : item.id;
  const dir = join(root, 'evals', folder);
  const written = [], kept = [];
  for (const c of parsed.cases) {
    if (names && !names.includes(c.name)) continue;
    const file = `${c.name}.eval.yaml`;
    const doc = evalFromCase(item, Object.hasOwn(chosen, c.name) ? { ...c, split: chosen[c.name] } : c);
    if (parsed.allow) doc.allow = parsed.allow;
    const result = await publish(root, dir, file, serializeEval(doc));
    if (result === 'unsafe') return reject('unsafe-path');
    (result === 'written' ? written : kept).push(`evals/${folder}/${file}`);
  }
  return { ok: true, written, kept };
}
