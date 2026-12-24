// evallint.mjs — validación estática de archivos de eval (spec 044, R7). Responsabilidad ÚNICA:
// validar estructura, campos permitidos/obligatorios, tipos de comprobación, expresiones regulares y
// rutas relativas seguras. El lint del proyecto comprueba además los scripts en disco. Razón de cambio: el esquema
// de evals o sus comprobaciones.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lintAllow, lintScriptFiles } from './allow.mjs';

const TOP_ALLOWED = new Set(['name', 'type', 'target', 'trials', 'timeout', 'baseline', 'allow', 'setup', 'cases', 'split']);
const TOP_REQUIRED = ['name', 'type', 'target', 'cases'];
const EVAL_TYPES = new Set(['capability', 'regression']);
const TARGET_KINDS = new Set(['skill', 'mcp', 'agent', 'instructions', 'command', 'hook']);
const SETUP_ALLOWED = new Set(['files', 'commands']);
const CASE_ALLOWED = new Set(['name', 'prompt', 'rubric', 'checks', 'expected', 'expectations', 'reference']);
const CASE_REQUIRED = ['name', 'prompt', 'checks'];
const SCORING_MODES = new Set(['binary', 'scale']);
const EVAL_SPLITS = new Set(['train', 'test']);
const REFERENCE_KINDS = ['good', 'bad'];
const MAX_REFERENCE_CHARS = 4000;
const VALID_REGEX_FLAGS = new Set(['d', 'g', 'i', 'm', 's', 'u', 'y']);
const UNSAFE_PATH_RE = /^(?:[A-Za-z]:|[\\/])/;

const CHECK_SCHEMAS = {
  'output-contains': { required: ['text'], optional: [] },
  'output-matches': { required: ['pattern'], optional: ['flags'] },
  'file-exists': { required: ['path'], optional: [] },
  'file-contains': { required: ['path', 'text'], optional: [] },
  'file-matches': { required: ['path', 'pattern'], optional: ['flags'] },
  'file-unchanged': { required: ['path'], optional: [] },
  'diff-empty': { required: [], optional: [] },
  command: { required: ['run'], optional: ['exit', 'output'] },
  'skill-used': { required: ['skill'], optional: ['used'] },
  'agent-used': { required: ['agent'], optional: ['used'] },
  'tool-called': { required: ['tool'], optional: ['called'] },
  'max-turns': { required: ['max'], optional: [] },
  'max-time': { required: ['seconds'], optional: [] },
  judge: { required: ['scoring'], optional: [] }
};

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;
const hasField = (obj, key) => Object.hasOwn(obj, key) && obj[key] !== undefined;

function isSafeRelativePath(p) {
  if (!p || !p.trim() || p.includes('\0') || UNSAFE_PATH_RE.test(p)) return false;
  return !p.split(/[\\/]/).includes('..');
}

function validTarget(target) {
  if (!isNonEmptyString(target)) return false;
  const colon = target.indexOf(':');
  if (colon < 0) return true;
  const kind = target.slice(0, colon);
  const id = target.slice(colon + 1);
  return TARGET_KINDS.has(kind) && id.trim().length > 0;
}

function validRegexFlags(flags) {
  if (typeof flags !== 'string') return false;
  const seen = new Set();
  for (const ch of flags) {
    if (!VALID_REGEX_FLAGS.has(ch) || seen.has(ch)) return false;
    seen.add(ch);
  }
  return true;
}

function validRegex(pattern, flags = '') {
  try {
    // eslint-disable-next-line no-new
    new RegExp(pattern, flags);
    return true;
  } catch {
    return false;
  }
}

function checkUnknownFields(obj, allowed, prefix, add) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) add(prefix ? `${prefix}.${key}` : key, 'unknown-field');
  }
}

function lintSetup(setup, add) {
  if (!isPlainObject(setup)) { add('setup', 'invalid-value'); return; }
  checkUnknownFields(setup, SETUP_ALLOWED, 'setup', add);
  if (hasField(setup, 'files')) {
    if (!isPlainObject(setup.files)) {
      add('setup.files', 'invalid-value');
    } else {
      for (const [relPath, content] of Object.entries(setup.files)) {
        if (!isSafeRelativePath(relPath)) add(`setup.files.${relPath}`, 'path-outside');
        if (typeof content !== 'string') add(`setup.files.${relPath}`, 'invalid-value');
      }
    }
  }
  if (hasField(setup, 'commands')) {
    if (!Array.isArray(setup.commands)) {
      add('setup.commands', 'invalid-value');
    } else {
      setup.commands.forEach((cmd, idx) => {
        if (!isNonEmptyString(cmd)) add(`setup.commands[${idx}]`, 'invalid-value');
      });
    }
  }
}

const CHECK_FIELD_VALIDATORS = {
  path: (val) => (typeof val !== 'string' ? 'invalid-value' : isSafeRelativePath(val) ? null : 'path-outside'),
  text: (val) => (isNonEmptyString(val) ? null : 'invalid-value'),
  run: (val) => (isNonEmptyString(val) ? null : 'invalid-value'),
  skill: (val) => (isNonEmptyString(val) ? null : 'invalid-value'),
  agent: (val) => (isNonEmptyString(val) ? null : 'invalid-value'),
  tool: (val) => (isNonEmptyString(val) ? null : 'invalid-value'),
  pattern: (val) => (typeof val !== 'string' || !val.length ? 'invalid-value' : validRegex(val) ? null : 'invalid-regex'),
  flags: (val) => (typeof val !== 'string' ? 'invalid-value' : validRegexFlags(val) ? null : 'invalid-regex'),
  output: (val) => (typeof val !== 'string' ? 'invalid-value' : validRegex(val) ? null : 'invalid-regex'),
  exit: (val) => (Number.isInteger(val) && val >= 0 ? null : 'invalid-value'),
  used: (val) => (typeof val === 'boolean' ? null : 'invalid-value'),
  called: (val) => (typeof val === 'boolean' ? null : 'invalid-value'),
  max: (val) => (Number.isInteger(val) && val >= 1 ? null : 'invalid-value'),
  seconds: (val) => (typeof val === 'number' && Number.isFinite(val) && val > 0 ? null : 'invalid-value'),
  scoring: (val) => (SCORING_MODES.has(val) ? null : 'invalid-value')
};

function lintCheckField(check, key, prefix, add) {
  const validator = CHECK_FIELD_VALIDATORS[key];
  const code = validator ? validator(check[key]) : null;
  if (code) add(`${prefix}.${key}`, code);
}

function lintCheck(check, prefix, seenIds, add) {
  if (!isPlainObject(check)) { add(prefix, 'invalid-value'); return; }
  if (!hasField(check, 'id')) {
    add(`${prefix}.id`, 'missing-field');
  } else if (!isNonEmptyString(check.id)) {
    add(`${prefix}.id`, 'invalid-value');
  } else if (seenIds.has(check.id)) {
    add(`${prefix}.id`, 'duplicate-check-id');
  } else {
    seenIds.add(check.id);
  }

  if (!hasField(check, 'kind')) { add(`${prefix}.kind`, 'missing-field'); return; }
  if (typeof check.kind !== 'string' || !Object.hasOwn(CHECK_SCHEMAS, check.kind)) {
    add(`${prefix}.kind`, 'unknown-check-kind');
    return;
  }

  const schema = CHECK_SCHEMAS[check.kind];
  const allowed = new Set(['id', 'kind', ...schema.required, ...schema.optional]);
  checkUnknownFields(check, allowed, prefix, add);

  for (const req of schema.required) {
    if (!hasField(check, req)) add(`${prefix}.${req}`, 'missing-field');
  }
  for (const key of [...schema.required, ...schema.optional]) {
    if (hasField(check, key)) lintCheckField(check, key, prefix, add);
  }
  if (
    hasField(check, 'pattern')
    && hasField(check, 'flags')
    && typeof check.pattern === 'string'
    && check.pattern.length > 0
    && validRegex(check.pattern)
    && validRegexFlags(check.flags)
    && !validRegex(check.pattern, check.flags)
  ) {
    add(`${prefix}.pattern`, 'invalid-regex');
  }
}

function expectationIds(item, prefix, add) {
  const ids = new Set();
  if (hasField(item, 'expected') && (typeof item.expected !== 'string' || item.expected.length > 2000)) {
    add(`${prefix}.expected`, 'invalid-value');
  }
  if (!hasField(item, 'expectations')) return ids;
  const list = item.expectations;
  if (!Array.isArray(list) || !list.length || list.length > 10) {
    add(`${prefix}.expectations`, 'invalid-value');
    return ids;
  }
  list.forEach((text, i) => {
    if (!isNonEmptyString(text) || text.length > 300) add(`${prefix}.expectations[${i}]`, 'invalid-value');
    ids.add(`expectation-${i + 1}`);
  });
  return ids;
}

// R45: respuestas de referencia opcionales, una buena y una mala, de texto acotado.
function lintReference(reference, prefix, add) {
  if (!isPlainObject(reference) || !Object.keys(reference).length) { add(`${prefix}.reference`, 'invalid-value'); return; }
  for (const [kind, text] of Object.entries(reference)) {
    if (!REFERENCE_KINDS.includes(kind)) add(`${prefix}.reference.${kind}`, 'unknown-field');
    else if (!isNonEmptyString(text) || text.length > MAX_REFERENCE_CHARS) add(`${prefix}.reference.${kind}`, 'invalid-value');
  }
}

function lintCase(item, index, add) {
  const prefix = `cases[${index}]`;
  if (!isPlainObject(item)) { add(prefix, 'invalid-value'); return; }
  checkUnknownFields(item, CASE_ALLOWED, prefix, add);
  for (const req of CASE_REQUIRED) {
    if (!hasField(item, req)) add(`${prefix}.${req}`, 'missing-field');
  }
  if (hasField(item, 'name') && !isNonEmptyString(item.name)) add(`${prefix}.name`, 'invalid-value');
  if (hasField(item, 'prompt') && !isNonEmptyString(item.prompt)) add(`${prefix}.prompt`, 'invalid-value');
  if (hasField(item, 'rubric')) {
    if (!Array.isArray(item.rubric)) {
      add(`${prefix}.rubric`, 'invalid-value');
    } else {
      item.rubric.forEach((line, j) => {
        if (!isNonEmptyString(line)) add(`${prefix}.rubric[${j}]`, 'invalid-value');
      });
    }
  }
  if (hasField(item, 'reference')) lintReference(item.reference, prefix, add);
  const seenIds = expectationIds(item, prefix, add);
  if (hasField(item, 'checks')) {
    if (!Array.isArray(item.checks) || (!item.checks.length && !seenIds.size)) {
      add(`${prefix}.checks`, 'invalid-value');
    } else {
      item.checks.forEach((check, j) => lintCheck(check, `${prefix}.checks[${j}]`, seenIds, add));
    }
  }
}

/** Valida de forma pura el contenido de una eval y devuelve la lista de `{ file, field, code }`. */
export function lintEval(value, file) {
  const errors = [];
  const add = (field, code) => errors.push({ file, field, code });

  if (!isPlainObject(value)) { add('', 'invalid-value'); return errors; }
  checkUnknownFields(value, TOP_ALLOWED, '', add);
  for (const req of TOP_REQUIRED) {
    if (!hasField(value, req)) add(req, 'missing-field');
  }

  if (hasField(value, 'name') && !isNonEmptyString(value.name)) add('name', 'invalid-value');
  if (hasField(value, 'type') && !EVAL_TYPES.has(value.type)) add('type', 'invalid-value');
  if (hasField(value, 'target') && !validTarget(value.target)) add('target', 'invalid-value');
  if (hasField(value, 'trials') && (!Number.isInteger(value.trials) || value.trials < 1 || value.trials > 20)) {
    add('trials', 'invalid-value');
  }
  if (hasField(value, 'timeout') && (!Number.isInteger(value.timeout) || value.timeout < 1 || value.timeout > 3600)) {
    add('timeout', 'invalid-value');
  }
  if (hasField(value, 'baseline') && typeof value.baseline !== 'boolean') add('baseline', 'invalid-value');
  if (Object.hasOwn(value, 'split') && !EVAL_SPLITS.has(value.split)) add('split', 'invalid-value');
  lintAllow(value, add);
  if (hasField(value, 'setup')) lintSetup(value.setup, add);
  if (hasField(value, 'cases')) {
    if (!Array.isArray(value.cases) || !value.cases.length) add('cases', 'invalid-value');
    else value.cases.forEach((item, idx) => lintCase(item, idx, add));
  }

  return errors;
}

// R39: distinguir la validación pura del documento de la comprobación de sus permisos en disco.
export async function lintProjectEval(root, value, file) {
  const errors = lintEval(value, file);
  return errors.length || !value.allow?.length ? errors : lintScriptFiles(root, value, file);
}
