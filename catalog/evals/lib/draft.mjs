// draft.mjs — generador determinista de borradores de eval en YAML acotado (spec 044, R8).
// Responsabilidad ÚNICA: construir borradores válidos (`typical.eval.yaml` y, para skills,
// `trigger.eval.yaml` sin nombrar la skill) y escribirlos de forma segura sin sobrescribir archivos
// existentes. Razón de cambio: plantillas de borradores o criterios de generación.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectDirChain, inspectRegularDir, resolveInsideRoot, writeAtomicFile } from './fsutil.mjs';
import { isPortableRelPath } from './workspace.mjs';

const TYPICAL_ES = 'Resuelve esta petición habitual del proyecto:';
const TYPICAL_EN = 'Handle this typical project request:';

// R23c: la señal se calcula con los mismos prefijos que usa el generador, sin guardar el encargo.
export function isTypicalPrompt(prompt) {
  return typeof prompt === 'string' && (prompt.startsWith(TYPICAL_ES) || prompt.startsWith(TYPICAL_EN));
}

const MIN_TOPIC_CHARS = 8;
const MAX_TERM_CHARS = 200;
const MAX_DESC_CHARS = 2000;
const SEP_CHAR_RE = /[\s_-]/;

const yamlStr = (text) => JSON.stringify(String(text));
const normalizePlain = (text) => text.toLowerCase().replace(/[\s_-]+/g, ' ');

function normalizeTerm(raw) {
  if (typeof raw !== 'string') return '';
  return normalizePlain(raw.trim().slice(0, MAX_TERM_CHARS)).trim();
}

// Normaliza id y nombre acotados para buscar menciones como subcadenas sin construir regex desde el repo.
function mentionTerms(id, name) {
  const unique = [...new Set([normalizeTerm(id), normalizeTerm(name)].filter(Boolean))];
  return unique.sort((a, b) => b.length - a.length);
}

// Normaliza en minúsculas colapsando `[\s_-]+` a un espacio y guarda el rango original de cada carácter.
function normalizeIndexed(text) {
  let norm = '';
  const starts = [];
  const ends = [];
  let inSep = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (SEP_CHAR_RE.test(ch)) {
      if (inSep) {
        ends[ends.length - 1] = i + 1;
      } else {
        norm += ' ';
        starts.push(i);
        ends.push(i + 1);
        inSep = true;
      }
      continue;
    }
    inSep = false;
    for (const c of ch.toLowerCase()) {
      norm += c;
      starts.push(i);
      ends.push(i + 1);
    }
  }
  return { norm, starts, ends };
}

function hasMention(text, terms) {
  const norm = normalizePlain(text);
  return terms.some((term) => norm.includes(term));
}

function removeTerm(text, term) {
  const { norm, starts, ends } = normalizeIndexed(text);
  let pos = norm.indexOf(term);
  if (pos < 0) return text;
  let out = '';
  let cursor = 0;
  while (pos >= 0) {
    const start = starts[pos];
    const end = ends[pos + term.length - 1];
    if (start >= cursor) {
      out += `${text.slice(cursor, start)} `;
      cursor = end;
    }
    pos = norm.indexOf(term, pos + term.length);
  }
  return out + text.slice(cursor);
}

function stripMentions(text, terms) {
  let clean = text.replace(/[\r\n]+/g, ' ');
  for (const term of terms) clean = removeTerm(clean, term);
  return clean.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractTopic(description, terms) {
  if (typeof description !== 'string' || !description) return '';
  const cleaned = stripMentions(description.slice(0, MAX_DESC_CHARS), terms);
  return cleaned.replace(/[^A-Za-z0-9\u00C0-\u024F]/g, '').length >= MIN_TOPIC_CHARS ? cleaned : '';
}

function safeTriggerPrompt(candidate, fallback, terms) {
  if (!hasMention(candidate, terms)) return candidate;
  if (!hasMention(fallback, terms)) return fallback;
  const cleaned = stripMentions(fallback, terms);
  return cleaned && !hasMention(cleaned, terms) ? cleaned : 'Execute.';
}

function serializeCheck(check) {
  const lines = [`      - id: ${yamlStr(check.id)}`, `        kind: ${check.kind}`];
  for (const [key, val] of Object.entries(check)) {
    if (key === 'id' || key === 'kind') continue;
    lines.push(`        ${key}: ${typeof val === 'string' ? yamlStr(val) : String(val)}`);
  }
  return lines;
}

export function serializeEval(doc) {
  const lines = [
    `name: ${yamlStr(doc.name)}`,
    `type: ${doc.type}`,
    `target: ${yamlStr(doc.target)}`,
    `trials: ${doc.trials}`,
    `timeout: ${doc.timeout}`
  ];
  if (typeof doc.baseline === 'boolean') lines.push(`baseline: ${doc.baseline}`);
  if (doc.split) lines.push(`split: ${doc.split}`);
  if (doc.allow) {
    lines.push(doc.allow.length ? 'allow:' : 'allow: []');
    for (const command of doc.allow) lines.push(`  - ${yamlStr(command)}`);
  }
  const files = Object.entries(doc.setup?.files ?? {});
  if (files.length) {
    lines.push('setup:', '  files:');
    for (const [path, text] of files) lines.push(`    ${yamlStr(path)}: ${yamlStr(text)}`);
  }
  lines.push('cases:');
  for (const c of doc.cases) {
    lines.push(`  - name: ${yamlStr(c.name)}`);
    lines.push(`    prompt: ${yamlStr(c.prompt)}`);
    if (c.expected !== undefined) lines.push(`    expected: ${yamlStr(c.expected)}`);
    for (const key of ['rubric', 'expectations']) {
      if (!c[key]?.length) continue;
      lines.push(`    ${key}:`);
      for (const r of c[key]) lines.push(`      - ${yamlStr(r)}`);
    }
    const reference = Object.entries(c.reference ?? {});
    if (reference.length) {
      lines.push('    reference:');
      for (const [kind, text] of reference) lines.push(`      ${kind}: ${yamlStr(text)}`);
    }
    lines.push(c.checks.length ? '    checks:' : '    checks: []');
    for (const check of c.checks) lines.push(...serializeCheck(check));
  }
  return `${lines.join('\n')}\n`;
}

/** Construye el contenido YAML del borrador de petición típica para `item` (R8). */
export function buildTypicalDraft(item, lang = 'es') {
  const isEs = lang === 'es';
  const terms = mentionTerms(item.id, item.name);
  const topic = extractTopic(item.description, terms);
  const prompt = isEs
    ? (topic
      ? `${TYPICAL_ES} ${topic}.`
      : `Realiza una petición habitual relacionada con ${item.id} en este proyecto.`)
    : (topic
      ? `${TYPICAL_EN} ${topic}.`
      : `Perform a typical request involving ${item.id} in this project.`);
  const rubric = isEs
    ? ['Cumple el encargo completo sin inventar datos ni salir del alcance.']
    : ['Completes the request accurately without inventing data or going out of scope.'];
  const checks = [];
  if (item.kind === 'skill') checks.push({ id: 'skill-activated', kind: 'skill-used', skill: item.id, used: true });
  if (item.kind === 'agent') checks.push({ id: 'agent-used', kind: 'agent-used', agent: item.id, used: true });
  checks.push({ id: 'has-response', kind: 'output-matches', pattern: '\\S' });

  return serializeEval({
    name: isEs ? `Petición típica: ${item.id}` : `Typical request: ${item.id}`,
    type: 'capability',
    target: `${item.kind}:${item.id}`,
    trials: 1,
    timeout: 120,
    baseline: true,
    cases: [{ name: 'typical-request', prompt, rubric, checks }]
  });
}

function triggerPromptSet(topic, isEs, patterns) {
  const raw = isEs
    ? [
      [topic ? `Necesito ayuda con esta tarea del proyecto: ${topic}.` : 'Necesito completar esta tarea concreta del flujo habitual del equipo.', 'Realiza la tarea solicitada siguiendo el proceso habitual.'],
      [topic ? `Por favor, aplica el procedimiento habitual para resolver esto: ${topic}.` : 'Por favor, prepara el entregable siguiendo las convenciones habituales del equipo.', 'Aplica el procedimiento habitual para este entregable.'],
      ['Solo quiero entender la estructura general de carpetas sin modificar ningún archivo.', 'Explica brevemente la organización de carpetas sin hacer cambios.'],
      ['Indícame qué versión del entorno de ejecución se declara en este repositorio.', 'Consulta qué versión del entorno aparece declarada.']
    ]
    : [
      [topic ? `I need help with this project task: ${topic}.` : 'I need to complete this specific workflow task for the team.', 'Perform the requested task following the usual workflow.'],
      [topic ? `Please follow the standard procedure to handle this: ${topic}.` : 'Please prepare the deliverable following the usual team conventions.', 'Apply the standard procedure for this deliverable.'],
      ['I only want to understand the general folder structure without modifying any files.', 'Briefly explain the folder layout without making changes.'],
      ['Tell me which runtime version is declared in this repository.', 'Check which runtime version is declared.']
    ];
  return raw.map(([candidate, fallback]) => safeTriggerPrompt(candidate, fallback, patterns));
}

/** Construye el contenido YAML del borrador de activación de una skill sin nombrarla (R8). */
export function buildTriggerDraft(item, lang = 'es') {
  const isEs = lang === 'es';
  const terms = mentionTerms(item.id, item.name);
  const [pos1, pos2, neg1, neg2] = triggerPromptSet(extractTopic(item.description, terms), isEs, terms);

  return serializeEval({
    name: isEs ? `Activación: ${item.id}` : `Trigger: ${item.id}`,
    type: 'regression',
    target: `${item.kind}:${item.id}`,
    trials: 1,
    timeout: 120,
    cases: [
      { name: 'should-trigger-1', prompt: pos1, checks: [{ id: 'activates', kind: 'skill-used', skill: item.id, used: true }] },
      { name: 'should-trigger-2', prompt: pos2, checks: [{ id: 'activates', kind: 'skill-used', skill: item.id, used: true }] },
      { name: 'near-miss-1', prompt: neg1, checks: [{ id: 'stays-inactive', kind: 'skill-used', skill: item.id, used: false }] },
      { name: 'near-miss-2', prompt: neg2, checks: [{ id: 'stays-inactive', kind: 'skill-used', skill: item.id, used: false }] }
    ]
  });
}

async function existingState(dirPath, fileName) {
  try {
    return (await lstat(join(dirPath, fileName))).isFile() ? 'exists' : 'unsafe';
  } catch (err) {
    return err.code === 'ENOENT' ? 'missing' : 'unsafe';
  }
}

async function writeSingleDraft(root, targetDir, draft) {
  const currentDir = await inspectRegularDir(root, targetDir);
  if (currentDir.status === 'unsafe') return 'unsafe';
  if (currentDir.status === 'ok') {
    const state = await existingState(currentDir.realDir, draft.fileName);
    if (state !== 'missing') return state;
  }
  return (await writeAtomicFile(root, targetDir, draft.fileName, draft.content)) ? 'written' : 'unsafe';
}

async function writeDraftsInner(root, item, { lang, shared }) {
  const evalsDir = join(root, 'evals');
  const rootCheck = await inspectRegularDir(root, evalsDir);
  if (rootCheck.status === 'unsafe') return { ok: false, status: 'unsafe', written: [], kept: [] };

  const folderId = shared ? `${item.kind}.${item.id}` : item.id;
  const targetDir = resolveInsideRoot(evalsDir, folderId);
  if (!targetDir || !isPortableRelPath(folderId) || folderId.includes('\\')
    || folderId.split('/').some((s) => /[. ]$/.test(s))
    || (await inspectDirChain(root, targetDir)).status === 'unsafe') return { ok: false, status: 'unsafe', written: [], kept: [] };

  const drafts = [{ fileName: 'typical.eval.yaml', content: buildTypicalDraft(item, lang) }];
  if (item.kind === 'skill') {
    drafts.push({ fileName: 'trigger.eval.yaml', content: buildTriggerDraft(item, lang) });
  }

  const written = [];
  const kept = [];
  for (const draft of drafts) {
    const rel = `evals/${folderId}/${draft.fileName}`;
    const outcome = await writeSingleDraft(root, targetDir, draft);
    if (outcome === 'unsafe') return { ok: false, status: 'unsafe', written, kept };
    (outcome === 'exists' ? kept : written).push(rel);
  }
  return { ok: true, status: 'ok', written, kept };
}

/**
 * Escribe los borradores deterministas de `item` bajo `evals/<carpeta>/` sin sobrescribir
 * archivos existentes ni escribir fuera de `root` (R8).
 * Devuelve `{ ok: boolean, status: 'ok' | 'unsafe' | 'error', written: string[], kept: string[], error?: string }`.
 */
export async function writeDrafts(root, item, { lang = 'es', shared = false } = {}) {
  try {
    return await writeDraftsInner(root, item, { lang, shared });
  } catch (err) {
    return { ok: false, status: 'error', written: [], kept: [], error: err?.message || String(err) };
  }
}
