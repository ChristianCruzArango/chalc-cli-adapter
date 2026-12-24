// manual.mjs — evals escritas a mano desde un formulario (spec 044, R42). Responsabilidad ÚNICA: traducir el
// formulario del tablero o del terminal a una eval y de vuelta, crearla sin sobrescribir y guardarla solo si
// el archivo sigue siendo el que se abrió. Razón de cambio: los campos del formulario o sus reglas.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { createHash } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { evalFromCase, publish, safePath } from './author.mjs';
import { serializeEval } from './draft.mjs';
import { inspectJsonValue, listEvalFiles, parseYamlSubset } from './evalfile.mjs';
import { lintEval } from './evallint.mjs';
import { FORBIDDEN_KEYS, readSafeFile, resolveInsideRoot, writeAtomicFile } from './fsutil.mjs';
import { inventory } from './inventory.mjs';
import { isSplit } from './splits.mjs';

const MAX_EVAL_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 64 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
const COMMAND_KEYS = ['command', 'commands', 'allow', 'setup'];
const PATH_CHECKS = new Set(['file-unchanged', 'file-exists']);
const TEXT_CHECKS = new Set(['output-contains', 'output-not-contains']);
const NOT_PREFIX = '^(?![\\s\\S]*';
const READ_ONLY = { ok: false, reason: 'read-only' };
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const blank = (v) => typeof v !== 'string' || !v.trim();
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

// «No contiene» no existe como comprobación: se expresa como un patrón negativo del texto literal.
const notContains = (text) => `${NOT_PREFIX}${text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')})`;

function literalOf(pattern) {
  if (typeof pattern !== 'string' || !pattern.startsWith(NOT_PREFIX) || !pattern.endsWith(')')) return null;
  const text = pattern.slice(NOT_PREFIX.length, -1).replace(/\\([\s\S])/g, '$1');
  return notContains(text) === pattern ? text : null;
}

function textProblem(value, max) {
  if (blank(value)) return 'required';
  return value.length > max ? 'too-long' : null;
}

function nameProblem(name) {
  if (typeof name !== 'string' || !name) return 'required';
  return NAME_RE.test(name) ? null : 'invalid-name';
}

function promptProblem(prompt, item) {
  const problem = textProblem(prompt, 4000);
  if (problem) return problem;
  return item.kind === 'skill' && prompt.toLowerCase().includes(item.id.toLowerCase()) ? 'names-target' : null;
}

// Cada lista devuelve sus errores con la posición, para pintarlos junto a la fila que falla.
function listProblems(list, max, problemOf, { min = 0 } = {}) {
  if (!Array.isArray(list)) return [{ code: 'invalid' }];
  if (list.length < min) return [{ code: 'required' }];
  if (list.length > max) return [{ code: 'too-many' }];
  const errors = [];
  list.forEach((entry, index) => {
    const code = problemOf(entry, index, list);
    if (code) errors.push({ index, code });
  });
  return errors;
}

function fileProblem(file, index, files) {
  if (!record(file) || typeof file.content !== 'string' || file.content.includes('\0')) return 'invalid';
  if (typeof file.path !== 'string' || !safePath(file.path) || FORBIDDEN_KEYS.has(file.path)) return 'unsafe-path';
  if (Buffer.byteLength(file.content) > MAX_FILE_BYTES) return 'too-long';
  return files.findIndex((other) => other?.path === file.path) < index ? 'invalid' : null;
}

function checkProblem(check) {
  if (!record(check)) return 'invalid-check';
  if (check.kind === 'command' || COMMAND_KEYS.some((key) => check[key] !== undefined) || check.run !== undefined) return 'command-not-allowed';
  if (!TEXT_CHECKS.has(check.kind) && !PATH_CHECKS.has(check.kind)) return 'invalid-check';
  const problem = textProblem(check.value, 1000);
  if (problem) return problem;
  return PATH_CHECKS.has(check.kind) && !safePath(check.value) ? 'unsafe-path' : null;
}

function formProblems(item, form) {
  if (COMMAND_KEYS.some((key) => form[key] !== undefined)) return [{ field: 'checks', code: 'command-not-allowed' }];
  const single = {
    name: nameProblem(form.name),
    prompt: promptProblem(form.prompt, item),
    expected: typeof form.expected !== 'string' ? 'invalid' : form.expected.length > 2000 ? 'too-long' : null
  };
  const lists = {
    expectations: listProblems(form.expectations, 10, (text) => textProblem(text, 300), { min: 1 }),
    files: listProblems(form.files, 10, fileProblem),
    checks: listProblems(form.checks, 10, checkProblem)
  };
  // R44 y R45: partición y respuestas de referencia son opcionales.
  const reference = (text) => (text === undefined ? null : typeof text !== 'string' ? 'invalid' : text.length > 4000 ? 'too-long' : null);
  const flags = {
    referenceGood: reference(form.referenceGood), referenceBad: reference(form.referenceBad),
    split: form.split === undefined || isSplit(form.split) ? null : 'invalid',
    trials: [1, 2, 3].includes(form.trials) ? null : 'invalid',
    baseline: typeof form.baseline === 'boolean' && typeof form.usesTarget === 'boolean' ? null : 'invalid'
  };
  const one = (codes) => Object.entries(codes).filter(([, code]) => code).map(([field, code]) => ({ field, code }));
  const many = Object.entries(lists).flatMap(([field, found]) => found.map((e) => ({ field, ...e })));
  return [...one(single), ...many, ...one(flags)];
}

function checkOf({ kind, value }, index) {
  const id = `check-${index + 1}`;
  if (kind === 'output-contains') return { id, kind, text: value };
  if (kind === 'output-not-contains') return { id, kind: 'output-matches', pattern: notContains(value) };
  return { id, kind, path: value };
}

// Lo que el lint aún rechace se atribuye al campo del formulario del que salió.
function lintField(field) {
  if (field.includes('reference')) return field.endsWith('bad') ? 'referenceBad' : 'referenceGood';
  for (const name of ['expectations', 'expected', 'prompt', 'checks']) if (field.includes(name)) return name;
  return field.startsWith('setup') ? 'files' : field === 'trials' ? 'trials' : 'name';
}

/** Valida el formulario y construye la eval. Devuelve `{ ok, doc }` o `{ ok: false, errors: [{ field, index?, code }] }`. */
export function evalOfForm(item, form) {
  if (!record(form)) return { ok: false, errors: [{ field: 'name', code: 'invalid' }] };
  const errors = formProblems(item, form);
  if (errors.length) return { ok: false, errors };
  const files = Object.fromEntries(form.files.map((f) => [f.path, f.content]));
  const reference = { ...(form.referenceGood?.trim() && { good: form.referenceGood }), ...(form.referenceBad?.trim() && { bad: form.referenceBad }) };
  const draft = evalFromCase(item, {
    name: form.name, prompt: form.prompt, expected: form.expected || undefined,
    expectations: form.expectations, files, checks: form.checks.map(checkOf),
    ...(form.split !== undefined && { split: form.split }), ...(Object.keys(reference).length && { reference })
  });
  const [only] = draft.cases;
  const checks = form.usesTarget ? only.checks : only.checks.filter((check) => check.id !== 'uses-target');
  const doc = { ...draft, trials: form.trials, baseline: form.baseline, cases: [{ ...only, checks }] };
  const [failed] = lintEval(doc, form.name);
  if (failed) return { ok: false, errors: [{ field: lintField(failed.field), code: 'invalid' }] };
  if (Buffer.byteLength(serializeEval(doc)) > MAX_EVAL_BYTES) return { ok: false, errors: [{ field: 'files', code: 'too-long' }] };
  return { ok: true, doc };
}

function formCheck(check) {
  if (!record(check)) return null;
  if (check.kind === 'output-contains') return { kind: check.kind, value: check.text };
  if (PATH_CHECKS.has(check.kind)) return { kind: check.kind, value: check.path };
  const text = check.kind === 'output-matches' ? literalOf(check.pattern) : null;
  return text === null ? null : { kind: 'output-not-contains', value: text };
}

function readForm(value, item) {
  const only = Array.isArray(value.cases) ? value.cases[0] : null;
  if (!record(only) || !Array.isArray(only.checks)) return null;
  const usage = only.checks.filter((check) => check?.kind === `${item.kind}-used`);
  const checks = only.checks.filter((check) => !usage.includes(check)).map(formCheck);
  if (checks.includes(null)) return null;
  const files = record(value.setup?.files) ? Object.entries(value.setup.files).map(([path, content]) => ({ path, content })) : [];
  return {
    name: only.name, prompt: only.prompt, expected: only.expected ?? '', expectations: only.expectations,
    files, checks, usesTarget: usage.length > 0, baseline: value.baseline === true, trials: value.trials,
    ...(value.split !== undefined && { split: value.split }),
    ...(typeof only.reference?.good === 'string' && { referenceGood: only.reference.good }),
    ...(typeof only.reference?.bad === 'string' && { referenceBad: only.reference.bad })
  };
}

// Forma canónica para comparar: sin ids de comprobación y con los valores por defecto explícitos.
function canonical(doc) {
  const copy = JSON.parse(JSON.stringify(doc));
  copy.baseline = copy.baseline === true;
  copy.setup = { ...copy.setup, files: copy.setup?.files ?? {} };
  for (const c of Array.isArray(copy.cases) ? copy.cases : []) {
    if (!record(c)) continue;
    if (c.expected === '') delete c.expected;
    if (Array.isArray(c.checks)) c.checks = c.checks.map((check) => (record(check) ? { ...check, id: '' } : check));
  }
  return copy;
}

/** El formulario de una eval, solo si al regenerarla desde él sale la misma eval; si no, solo lectura. */
export function formOfEval(value, item) {
  const form = record(value) ? readForm(value, item) : null;
  if (!form) return READ_ONLY;
  const back = evalOfForm(item, form);
  return back.ok && isDeepStrictEqual(canonical(back.doc), canonical(value)) ? { ok: true, form } : READ_ONLY;
}

/** Crea `evals/<elemento>/<nombre>.eval.yaml`. Un nombre que ya existe es un error del campo, nunca se pisa. */
export async function createManualEval({ root, item, shared, form }) {
  const built = evalOfForm(item, form);
  if (!built.ok) return built;
  if (!safePath(item.id)) return { ok: false, reason: 'unsafe-path' };
  const folder = shared ? `${item.kind}.${item.id}` : item.id;
  const base = `evals/${folder}/${form.name}.eval`;
  const exists = { ok: false, errors: [{ field: 'name', code: 'exists' }] };
  const known = (await listEvalFiles(root)).map((file) => file.toLowerCase());
  if ([`${base}.yaml`, `${base}.json`].some((file) => known.includes(file.toLowerCase()))) return exists;
  const result = await publish(root, join(root, 'evals', ...folder.split('/')), `${form.name}.eval.yaml`, serializeEval(built.doc));
  if (result === 'unsafe') return { ok: false, reason: 'unsafe-path' };
  return result === 'written' ? { ok: true, file: `${base}.yaml` } : exists;
}

function parse(file, text) {
  if (file.endsWith('.json')) {
    try {
      const value = JSON.parse(text);
      return inspectJsonValue(value) ? null : value;
    } catch { return null; }
  }
  const parsed = parseYamlSubset(text);
  return parsed.ok ? parsed.value : null;
}

function targetItem(items, target) {
  if (typeof target !== 'string') return null;
  const exact = items.find((item) => `${item.kind}:${item.id}` === target);
  if (exact) return exact;
  const matches = items.filter((item) => item.id === target);
  return matches.length === 1 ? matches[0] : null;
}

// Solo nombres del listado acotado de evals/, leídos sin seguir enlaces.
async function openEval(root, file) {
  if (typeof file !== 'string' || !(await listEvalFiles(root)).includes(file)) return null;
  const full = resolveInsideRoot(root, file);
  const { status, text } = full ? await readSafeFile(root, full, MAX_EVAL_BYTES) : {};
  if (status !== 'ok') return null;
  const value = parse(file, text);
  const found = record(value) ? targetItem(await inventory(root), value.target) : null;
  const item = found && { kind: found.kind, id: found.id };
  return { full, value, item, revision: sha256(text) };
}

/** Abre una eval para editarla: `{ ok, id, form, revision }`, o `{ ok, id, readonly: true }` si no es representable. */
export async function loadManualForm({ root, file }) {
  const opened = await openEval(root, file);
  if (!opened) return { ok: false, reason: 'invalid-file' };
  const { item, value, revision } = opened;
  const id = item ? `${item.kind}:${item.id}` : '';
  const read = item ? formOfEval(value, item) : READ_ONLY;
  return read.ok ? { ok: true, id, form: read.form, revision } : { ok: true, id, readonly: true };
}

/** Guarda el formulario sobre el mismo archivo, de forma atómica y solo si conserva la huella con la que se abrió. */
export async function saveManualEval({ root, file, form, revision }) {
  const opened = await openEval(root, file);
  if (!opened) return { ok: false, reason: 'invalid-file' };
  if (opened.revision !== revision) return { ok: false, reason: 'stale-preview' };
  const { item, value, full } = opened;
  if (!item || !formOfEval(value, item).ok) return READ_ONLY;
  const built = evalOfForm(item, form);
  if (!built.ok) return { ok: false, reason: 'invalid-form', errors: built.errors };
  const content = file.endsWith('.json') ? `${JSON.stringify(built.doc, null, 2)}\n` : serializeEval(built.doc);
  // Segunda lectura justo antes de escribir: estrecha la ventana frente a otra edición.
  if ((await openEval(root, file))?.revision !== revision) return { ok: false, reason: 'stale-preview' };
  const written = await writeAtomicFile(root, dirname(full), basename(full), content);
  return written ? { ok: true, file } : { ok: false, reason: 'unsafe-path' };
}
