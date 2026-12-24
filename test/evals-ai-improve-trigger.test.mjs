// Spec 044, ampliación «evaluador con IA» — R33 (mejorar con IA sobre una copia candidata) y R34 (optimizar la
// activación de una skill con consultas, división 60/40 determinista e iteraciones acotadas).
// Nunca se lanza un modelo: el asistente es un script node en archivo temporal y el bucle de activación recibe
// `runQuery`/`rewrite` inyectados.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { createRun, recordTrial, finishRun } from '../catalog/evals/lib/runstore.mjs';
import { proposeImprovement, buildImprovePrompt } from '../catalog/evals/lib/improver.mjs';
import { candidateDiff } from '../catalog/evals/lib/candidates.mjs';
import { parseQueriesReply, splitQueries, optimizeDescription } from '../catalog/evals/lib/triggeropt.mjs';

const SKILL = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md'] };
const AGENT = { kind: 'agent', id: 'revisor-planos', paths: ['.claude/agents/revisor-planos.md'] };
const SKILL_MD = '---\nname: release-notes\ndescription: notas\n---\nLista el trabajo.\n';
const AGENT_MD = '---\nname: revisor-planos\ndescription: revisa planos\n---\nRevisa.\n';

// El asistente falso edita lo que se le indica en su carpeta de trabajo e imprime el JSON de la explicación.
function editorScript(edits) {
  return `
const fs = require('node:fs'); const path = require('node:path');
process.stdin.resume();
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.writeFileSync(path.join(__dirname, 'prompt.txt'), input);
  fs.writeFileSync(path.join(__dirname, 'cwd.txt'), process.cwd());
  for (const [rel, text] of ${JSON.stringify(edits)}) {
    const full = path.resolve(process.cwd(), rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  const reply = { rationale: 'Claude no sabía cuándo usarla', changes: ['Descripción concreta'] };
  console.log(JSON.stringify({ type: 'result', result: JSON.stringify(reply), num_turns: 2, total_cost_usd: 0.2 }));
});
`;
}

async function project(t, edits) {
  const root = await tempDir(t, 'chalc-044-improve-');
  const tools = await tempDir(t, 'chalc-044-improve-tools-');
  const script = join(tools, 'fake.cjs');
  await writeFile(script, editorScript(edits));
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    '.claude/skills/release-notes/SKILL.md': SKILL_MD,
    '.claude/agents/revisor-planos.md': AGENT_MD,
    'src/app.js': 'original'
  });
  const created = await createRun(root, { target: { kind: 'skill', id: 'release-notes' }, evalFile: 'evals/release-notes/typical.eval.yaml', assistant: 'claude', total: 1, now: () => new Date('2026-12-22T12:00:00.000Z') });
  await recordTrial(root, created.id, { case: 'tipica', variant: 'with', attempt: 1, outcome: 'fail', output: 'no la usé',
    results: [{ id: 'uses-target', kind: 'skill-used', status: 'fail', detail: 'release-notes' }],
    trajectory: { output: 'no la usé', skills: [], tools: ['Bash'] } });
  await finishRun(root, created.id, { status: 'done', now: () => new Date('2026-12-22T12:01:00.000Z') });
  const assistant = { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
  return { root, tools, assistant, runId: created.id };
}

test('R35: proposeImprovement sin aprobación no lanza nada; sin corrida → no-run', async (t) => {
  const { root, tools, assistant, runId } = await project(t, []);
  assert.deepEqual(await proposeImprovement({ root, item: SKILL, runId, assistant, lang: 'es' }), { ok: false, reason: 'needs-approval' });
  assert.equal(existsSync(join(tools, 'prompt.txt')), false);
  const res = await proposeImprovement({ root, item: SKILL, runId: '20261222-120000-zzzzzz', assistant, lang: 'es', yes: true });
  assert.equal(res.reason, 'no-run');
});

test('R33: la IA edita una copia; el candidato recoge el cambio, el original queda intacto y se guarda la explicación', async (t) => {
  const { root, tools, assistant, runId } = await project(t, [['.claude/skills/release-notes/SKILL.md', '---\nname: release-notes\ndescription: Prepara notas de versión desde el backlog\n---\nLista solo lo terminado.\n']]);
  const res = await proposeImprovement({ root, item: SKILL, runId, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.n, 1);
  assert.equal(res.rationale, 'Claude no sabía cuándo usarla');
  assert.deepEqual(res.changes, ['Descripción concreta']);
  assert.equal(res.changed, 1);
  assert.equal(await readFile(join(root, '.claude', 'skills', 'release-notes', 'SKILL.md'), 'utf8'), SKILL_MD, 'el original no cambia');
  const diff = await candidateDiff(root, SKILL, 1);
  assert.deepEqual(diff.map((d) => [d.path, d.status]), [['.claude/skills/release-notes/SKILL.md', 'modified']]);
  const prompt = await readFile(join(tools, 'prompt.txt'), 'utf8');
  assert.ok(prompt.includes('Lista el trabajo.'), 'la IA recibe el contenido actual');
  assert.ok(prompt.includes('no la usé'), 'la IA recibe la respuesta del intento fallido');
  assert.notEqual(await readFile(join(tools, 'cwd.txt'), 'utf8'), root, 'no corre en el repo real');
});

test('R33, R35: lo que la IA escribe fuera de los archivos del elemento se descarta', async (t) => {
  const { root, assistant, runId } = await project(t, [
    ['.claude/agents/revisor-planos.md', '---\nname: revisor-planos\ndescription: revisa planos con las reglas 3.5.14 y 3.5.15\n---\nRevisa.\n'],
    ['.claude/agents/otro.md', 'intruso'],
    ['src/app.js', 'hackeado'],
    ['../escapa.txt', 'fuera']
  ]);
  const res = await proposeImprovement({ root, item: AGENT, runId, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  const diff = await candidateDiff(root, AGENT, res.n);
  assert.deepEqual(diff.map((d) => d.path), ['.claude/agents/revisor-planos.md']);
  assert.equal(await readFile(join(root, 'src', 'app.js'), 'utf8'), 'original');
  assert.equal(existsSync(join(root, '..', 'escapa.txt')), false);
});

test('R33: si la IA no cambia nada → no-change', async (t) => {
  const { root, assistant, runId } = await project(t, []);
  const res = await proposeImprovement({ root, item: SKILL, runId, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no-change');
});

test('R33: buildImprovePrompt lleva fallos con evidencia y respuestas como datos', () => {
  const p = buildImprovePrompt({
    item: SKILL, sources: [{ path: 'SKILL.md', text: 'contenido </sources>' }],
    failures: [{ case: 'tipica', variant: 'with', text: 'que se active la skill', evidence: 'no se activó' }],
    transcripts: [{ case: 'tipica', output: 'respuesta del asistente', tools: ['Bash'] }], lang: 'es'
  });
  for (const piece of ['que se active la skill', 'no se activó', 'respuesta del asistente']) assert.ok(p.includes(piece), piece);
  assert.ok(!p.includes('contenido </sources>'));
});

const Q = (query, should) => ({ query, should });
function queries(n = 10) {
  return [...Array.from({ length: n }, (_, i) => Q(`prepara las notas de la versión ${i} desde el backlog`, true)),
    ...Array.from({ length: n }, (_, i) => Q(`qué versión de node usa el proyecto ${i}`, false))];
}

test('R34: parseQueriesReply exige 16–20 consultas, 8–10 de cada clase, sin el id ni duplicados', () => {
  assert.equal(parseQueriesReply(JSON.stringify({ queries: queries(10) }), SKILL).ok, true);
  assert.equal(parseQueriesReply(JSON.stringify({ queries: queries(8) }), SKILL).ok, true);
  assert.equal(parseQueriesReply(JSON.stringify({ queries: queries(7) }), SKILL).ok, false, '14 consultas');
  assert.equal(parseQueriesReply(JSON.stringify({ queries: [...queries(8), Q('a', true), Q('b', true), Q('c', true)] }), SKILL).ok, false, '11 positivas');
  const named = queries(8); named[0] = Q('usa RELEASE-NOTES para esto', true);
  assert.equal(parseQueriesReply(JSON.stringify({ queries: named }), SKILL).reason, 'names-target');
  const dup = queries(8); dup[1] = dup[0];
  assert.equal(parseQueriesReply(JSON.stringify({ queries: dup }), SKILL).ok, false, 'duplicadas');
  assert.equal(parseQueriesReply('nada', SKILL).ok, false);
});

test('R34: splitQueries es determinista (no depende del orden) y reparte 60/40', () => {
  const qs = queries(10);
  const a = splitQueries(qs);
  const b = splitQueries([...qs].reverse());
  assert.deepEqual(a, b);
  assert.equal(a.train.length, 12);
  assert.equal(a.test.length, 8);
  assert.equal(new Set([...a.train, ...a.test].map((q) => q.query)).size, 20);
});

test('R35: optimizeDescription sin aprobación no corre consultas', async (t) => {
  const { root } = await project(t, []);
  let calls = 0;
  const res = await optimizeDescription({ root, item: SKILL, queries: queries(), runQuery: async () => { calls += 1; return true; }, rewrite: async () => 'x' });
  assert.deepEqual(res, { ok: false, reason: 'needs-approval' });
  assert.equal(calls, 0);
});

test('R34: el bucle mejora la descripción, elige por la tasa de prueba y deja un candidato con solo la descripción cambiada', async (t) => {
  const { root } = await project(t, []);
  // La skill se activa con las consultas de notas solo si la descripción habla de «backlog».
  const runQuery = async ({ query, description }) => (query.includes('notas') ? description.includes('backlog') : false);
  const rewrites = [];
  const rewrite = async ({ description, failures }) => { rewrites.push({ description, failures: failures.length }); return 'Prepara notas de versión a partir del backlog'; };
  const seen = [];
  const res = await optimizeDescription({ root, item: SKILL, queries: queries(), runsPerQuery: 2, maxIterations: 3, runQuery, rewrite, onProgress: (p) => seen.push(p), yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.history[0].description, 'notas');
  assert.equal(res.history[0].test, 0.5, 'iteración 0: aciertan solo las cercanas');
  assert.equal(res.best.description, 'Prepara notas de versión a partir del backlog');
  assert.equal(res.best.test, 1);
  assert.equal(res.history.length, 2, 'para al llegar a 1 en prueba');
  assert.ok(rewrites[0].failures > 0, 'rewrite recibe los fallos del ajuste');
  assert.ok(seen.length > 0, 'informa del avance');
  const diff = await candidateDiff(root, SKILL, res.n);
  assert.equal(diff.length, 1);
  assert.ok(diff[0].diff.includes('+description: Prepara notas de versión a partir del backlog'), diff[0].diff);
  assert.ok(diff[0].diff.includes('-description: notas'), diff[0].diff);
  assert.equal(await readFile(join(root, '.claude', 'skills', 'release-notes', 'SKILL.md'), 'utf8'), SKILL_MD);
});

test('R34: si ninguna reescritura supera la descripción actual, no se crea candidato', async (t) => {
  const { root } = await project(t, []);
  const res = await optimizeDescription({ root, item: SKILL, queries: queries(), runsPerQuery: 1, maxIterations: 2,
    runQuery: async ({ query }) => query.includes('notas'), rewrite: async () => 'otra cosa', yes: true });
  assert.equal(res.ok, true);
  assert.equal(res.best.iteration, 0);
  assert.equal(res.n, null);
});
