// Spec 044, R40 (T40–T43) — «Mejorar» con skills enlazadas DENTRO del proyecto.
// Layout real (caso real): `.agents/skills/x/` es la carpeta real y `.claude/skills/x` un enlace a ella.
// Nunca se lanza un modelo: el asistente es un script node en un archivo temporal (regla 3).
// Los enlaces de carpeta son `junction` (regla 7); los de archivo se saltan en win32.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync } from 'node:fs';
import { mkdir, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { itemSources } from '../catalog/evals/lib/aisources.mjs';
import { applyCandidate, candidateDiff, createCandidate } from '../catalog/evals/lib/candidates.mjs';
import { MESSAGES, candidateError } from '../catalog/evals/lib/i18n.mjs';
import { proposeImprovement } from '../catalog/evals/lib/improver.mjs';
import { itemLocations } from '../catalog/evals/lib/inventory.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';
import { createRun, finishRun, readRun, recordTrial } from '../catalog/evals/lib/runstore.mjs';
import { neutralize } from '../catalog/evals/lib/workspace.mjs';
import { main } from '../catalog/evals/evals.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const LINK = '.claude/skills/x';
const LINK_MD = `${LINK}/SKILL.md`;
const SKILL_MD = '---\nname: x\ndescription: notas\n---\nLista el trabajo.\n';
const NUEVA = SKILL_MD.replace('Lista el trabajo.', 'Lista solo lo terminado.');
const UNSAFE = { ok: false, reason: 'unsafe' };
const OUTSIDE = { ok: false, reason: 'unsafe', cause: 'link-outside' };
const CAND = '.chalc/evals-out/candidates/skill.x';
const at = (root, rel) => join(root, ...rel.split('/'));

// `.claude/skills/x` → `<real>` (carpeta real dentro del proyecto, con un archivo extra).
async function linked(t, real = '.agents/skills/x') {
  const root = await tempDir(t, 'chalc-044-link-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    [`${real}/SKILL.md`]: SKILL_MD,
    [`${real}/notes/guia.md`]: 'guía'
  });
  await mkdir(at(root, '.claude/skills'), { recursive: true });
  await symlink(at(root, real), at(root, LINK), 'junction');
  const item = { kind: 'skill', id: 'x', paths: await itemLocations(root, { kind: 'skill', id: 'x', path: LINK_MD }) };
  return { root, real, item };
}

// La skill enlazada apunta a `target` (ruta absoluta); el proyecto no tiene copia real.
async function linkedTo(t, target) {
  const root = await tempDir(t, 'chalc-044-link-bad-');
  await writeFiles(root, { '.chalc.json': JSON.stringify({ target: 'claude' }) });
  await mkdir(at(root, '.claude/skills'), { recursive: true });
  await symlink(target, at(root, LINK), 'junction');
  return { root, item: { kind: 'skill', id: 'x', paths: [LINK_MD] } };
}

async function outsideSkill(t) {
  const outside = await tempDir(t, 'chalc-044-link-out-');
  await writeFiles(outside, { 'SKILL.md': 'INTACTO' });
  return outside;
}

function cli(root, lines, ...args) {
  return main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (l) => lines.push(l), launch: async () => null });
}

test('R40: el inventario da las dos rutas y el candidato trabaja sobre la carpeta real', async (t) => {
  const { root, real, item } = await linked(t);
  assert.deepEqual([...item.paths].sort(), [`${real}/SKILL.md`, LINK_MD]);
  assert.deepEqual(await createCandidate(root, item), { ok: true, n: 1, dir: `${CAND}/1` });
  assert.equal(await readFile(at(root, `${CAND}/1/${real}/SKILL.md`), 'utf8'), SKILL_MD);
  assert.equal(await readFile(at(root, `${CAND}/1/${real}/notes/guia.md`), 'utf8'), 'guía');
  assert.equal(existsSync(at(root, `${CAND}/1/${LINK}`)), false, 'la misma carpeta no se guarda dos veces');
  assert.deepEqual(await candidateDiff(root, item, 1), []);

  await writeFile(at(root, `${CAND}/1/${real}/SKILL.md`), NUEVA);
  const diff = await candidateDiff(root, item, 1);
  assert.deepEqual(diff.map((d) => [d.path, d.status]), [[`${real}/SKILL.md`, 'modified']]);
  assert.equal(await readFile(at(root, `${real}/SKILL.md`), 'utf8'), SKILL_MD, 'la vista previa no cambia nada');

  assert.deepEqual(await applyCandidate(root, item, 1, { confirm: true }), { ok: true, applied: [`${real}/SKILL.md`] });
  assert.equal(await readFile(at(root, `${real}/SKILL.md`), 'utf8'), NUEVA, 'se escribe en el destino real');
  assert.equal(lstatSync(at(root, LINK)).isSymbolicLink(), true, 'el enlace no se reemplaza por una carpeta');
  assert.equal(await readFile(at(root, LINK_MD), 'utf8'), NUEVA);
});

test('R40: sirve un destino real fuera de las carpetas de skills y la ruta del inventario sola', async (t) => {
  const { root, real } = await linked(t, 'shared/x');
  const item = { kind: 'skill', id: 'x', paths: [LINK_MD] };
  assert.equal((await createCandidate(root, item)).ok, true);
  await writeFile(at(root, `${CAND}/1/${real}/notes/guia.md`), 'otra');
  assert.deepEqual((await candidateDiff(root, item, 1)).map((d) => [d.path, d.status]), [[`${real}/notes/guia.md`, 'modified']]);
  assert.equal((await applyCandidate(root, item, 1, { confirm: true })).ok, true);
  assert.equal(await readFile(at(root, `${LINK}/notes/guia.md`), 'utf8'), 'otra');
  assert.equal(lstatSync(at(root, LINK)).isSymbolicLink(), true);
});

test('R40: una carpeta de skills enlazada entera también se resuelve a su carpeta real', async (t) => {
  const root = await tempDir(t, 'chalc-044-link-all-');
  await writeFiles(root, { '.agents/skills/x/SKILL.md': SKILL_MD });
  await mkdir(at(root, '.claude'), { recursive: true });
  await symlink(at(root, '.agents/skills'), at(root, '.claude/skills'), 'junction');
  const item = { kind: 'skill', id: 'x', paths: [LINK_MD] };
  assert.equal((await createCandidate(root, item)).ok, true);
  assert.equal(await readFile(at(root, `${CAND}/1/.agents/skills/x/SKILL.md`), 'utf8'), SKILL_MD);
});

test('R40: un enlace que sale del proyecto se rechaza con su causa y no se lee ni escribe fuera', async (t) => {
  const outside = await outsideSkill(t);
  const { root, item } = await linkedTo(t, outside);
  assert.deepEqual(await createCandidate(root, item), OUTSIDE);
  assert.equal(existsSync(at(root, `${CAND}/1`)), false);
  assert.equal(await candidateDiff(root, item, 1), null);
  assert.deepEqual(await applyCandidate(root, item, 1, { confirm: true }), OUTSIDE);
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'INTACTO');
});

test('R40: una cadena de enlaces que termina fuera se rechaza igual', async (t) => {
  const outside = await outsideSkill(t);
  const root = await tempDir(t, 'chalc-044-link-chain-');
  await mkdir(at(root, 'shared'), { recursive: true });
  await mkdir(at(root, '.claude/skills'), { recursive: true });
  await symlink(outside, at(root, 'shared/salto'), 'junction');
  await symlink(at(root, 'shared/salto'), at(root, LINK), 'junction');
  assert.deepEqual(await createCandidate(root, { kind: 'skill', id: 'x', paths: [LINK_MD] }), OUTSIDE);
});

test('R40: un enlace roto se rechaza sin causa de enlace externo', async (t) => {
  // El destino se crea y se borra después para que la junction exista en todas las plataformas.
  const { root, real, item } = await linked(t, 'shared/x');
  await rm(at(root, real), { recursive: true, maxRetries: 10, retryDelay: 100 });
  assert.deepEqual(await createCandidate(root, { ...item, paths: [LINK_MD] }), UNSAFE);
  assert.deepEqual(await itemSources(root, { ...item, paths: [LINK_MD] }), []);
});

test('R40: un enlace dentro de la carpeta real que apunta fuera invalida el candidato', async (t) => {
  const outside = await outsideSkill(t);
  const { root, real, item } = await linked(t);
  await symlink(outside, at(root, `${real}/fuera`), 'junction');
  assert.deepEqual(await createCandidate(root, item), UNSAFE);
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'INTACTO');
});

test('R40: el destino se comprueba de nuevo al aplicar; un enlace movido fuera no se sigue', async (t) => {
  const outside = await outsideSkill(t);
  const { root, real } = await linked(t, 'shared/x');
  const item = { kind: 'skill', id: 'x', paths: [LINK_MD] };
  await createCandidate(root, item);
  await writeFile(at(root, `${CAND}/1/${real}/SKILL.md`), NUEVA);
  await unlink(at(root, LINK));
  await symlink(outside, at(root, LINK), 'junction');
  assert.equal(await candidateDiff(root, item, 1), null);
  assert.deepEqual(await applyCandidate(root, item, 1, { confirm: true }), OUTSIDE);
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'INTACTO');
  assert.equal(await readFile(at(root, `${real}/SKILL.md`), 'utf8'), SKILL_MD);
});

test('R40: un candidato creado para otro destino no se aplica sobre el destino nuevo', async (t) => {
  const { root, item } = await linked(t, 'shared/x');
  const only = { ...item, paths: [LINK_MD] };
  await createCandidate(root, only);
  await writeFiles(root, { 'shared/y/SKILL.md': 'OTRA' });
  await unlink(at(root, LINK));
  await symlink(at(root, 'shared/y'), at(root, LINK), 'junction');
  assert.deepEqual(await applyCandidate(root, only, 1, { confirm: true }), UNSAFE);
  assert.equal(await readFile(at(root, 'shared/y/SKILL.md'), 'utf8'), 'OTRA');
});

test('R40: un agente enlazado a un archivo del proyecto se mejora en su archivo real', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-link-agent-');
  const outside = await outsideSkill(t);
  await writeFiles(root, { 'shared/rev.md': 'original', '.claude/agents/.keep': '' });
  await symlink(join('..', '..', 'shared', 'rev.md'), at(root, '.claude/agents/rev.md'));
  const item = { kind: 'agent', id: 'rev', paths: ['.claude/agents/rev.md'] };
  assert.equal((await createCandidate(root, item)).ok, true);
  await writeFile(at(root, '.chalc/evals-out/candidates/agent.rev/1/shared/rev.md'), 'mejorado');
  assert.deepEqual(await applyCandidate(root, item, 1, { confirm: true }), { ok: true, applied: ['shared/rev.md'] });
  assert.equal(await readFile(at(root, 'shared/rev.md'), 'utf8'), 'mejorado');
  assert.equal(lstatSync(at(root, '.claude/agents/rev.md')).isSymbolicLink(), true);
  assert.deepEqual(await itemSources(root, item), [{ path: 'shared/rev.md', text: 'mejorado' }]);

  await symlink(join(outside, 'SKILL.md'), at(root, '.claude/agents/fuera.md'));
  const bad = { kind: 'agent', id: 'fuera', paths: ['.claude/agents/fuera.md'] };
  assert.deepEqual(await createCandidate(root, bad), OUTSIDE);
  assert.deepEqual(await itemSources(root, bad), []);
  // Solo el archivo del elemento puede ser un enlace: un `SKILL.md` enlazado sigue sin admitirse.
  await writeFiles(root, { 'skills/s/x': '' });
  await symlink(join('..', '..', 'shared', 'rev.md'), at(root, 'skills/s/SKILL.md'));
  assert.deepEqual(await createCandidate(root, { kind: 'skill', id: 's', paths: ['skills/s/SKILL.md'] }), UNSAFE);
});

test('R40: la IA recibe las fuentes de la skill enlazada con su ruta real', async (t) => {
  const { root, real } = await linked(t, 'shared/x');
  const item = { kind: 'skill', id: 'x', paths: [LINK_MD] };
  const expected = [{ path: `${real}/SKILL.md`, text: SKILL_MD }, { path: `${real}/notes/guia.md`, text: 'guía' }];
  assert.deepEqual(await itemSources(root, item), expected);
  assert.deepEqual(await itemSources(root, { ...item, paths: [LINK_MD, `${real}/SKILL.md`] }), expected, 'sin duplicados');
  const outside = await outsideSkill(t);
  const bad = await linkedTo(t, outside);
  assert.deepEqual(await itemSources(bad.root, bad.item), []);
});

test('R40: la línea base retira el enlace y la carpeta real del elemento', async (t) => {
  const { root, real } = await linked(t, 'shared/x');
  await writeFiles(root, { 'shared/otra/SKILL.md': 'queda' });
  assert.deepEqual(await neutralize(root, { kind: 'skill', id: 'x', paths: [LINK_MD] }), { ok: true });
  assert.equal(existsSync(at(root, LINK)), false);
  assert.throws(() => lstatSync(at(root, LINK)), { code: 'ENOENT' }, 'tampoco queda un enlace roto');
  assert.equal(existsSync(at(root, real)), false);
  assert.equal(await readFile(at(root, 'shared/otra/SKILL.md'), 'utf8'), 'queda');

  // Con las dos rutas en el inventario el orden no importa: primero se comprueba todo y luego se borra.
  for (const order of [(p) => p, (p) => [...p].reverse()]) {
    const both = await linked(t);
    assert.deepEqual(await neutralize(both.root, { ...both.item, paths: order(both.item.paths) }), { ok: true });
    assert.throws(() => lstatSync(at(both.root, LINK)), { code: 'ENOENT' });
    assert.equal(existsSync(at(both.root, `${both.real}/SKILL.md`)), false);
  }

  const outside = await outsideSkill(t);
  const bad = await linkedTo(t, outside);
  assert.deepEqual(await neutralize(bad.root, bad.item), UNSAFE);
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'INTACTO');
});

// Asistente falso al estilo de claude: responde con lo que ve en las dos rutas de la skill.
const FAKE_SEES = `
const fs = require('node:fs');
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
process.stdin.resume();
process.stdin.on('data', () => {});
process.stdin.on('end', () => {
  const seen = { link: read('.claude/skills/x/SKILL.md'), real: read('shared/x/SKILL.md') };
  console.log(JSON.stringify({ type: 'system', subtype: 'init', mcp_servers: [] }));
  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'VISTO ' + JSON.stringify(seen), num_turns: 1, duration_ms: 5, total_cost_usd: 0.01 }));
});
`;

async function fakeAssistant(t, source) {
  const tools = await tempDir(t, 'chalc-044-link-tools-');
  const script = join(tools, 'fake.cjs');
  await writeFile(script, source);
  const assistant = { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
  return { tools, assistant };
}

async function seenByVariant(root, item, assistant, candidate) {
  const value = {
    name: 'enlazada', type: 'capability', target: 'skill:x', trials: 1, timeout: 30, baseline: true,
    cases: [{ name: 'tipica', prompt: 'Mira', checks: [{ id: 'eco', kind: 'output-contains', text: 'VISTO' }] }]
  };
  const run = await runEval({ root, evalFile: 'evals/x/typical.eval.json', value, item, assistant, candidate, lang: 'es' });
  assert.ok(run.id, JSON.stringify(run));
  const seen = {};
  for (const trial of (await readRun(root, run.id)).trials) {
    assert.equal(trial.outcome, 'pass', JSON.stringify(trial));
    seen[trial.variant] = JSON.parse(trial.output.slice('VISTO '.length));
  }
  return seen;
}

test('R40: en la corrida, sin la skill no queda ni por la ruta del inventario ni por la real', async (t) => {
  const { root } = await linked(t, 'shared/x');
  const item = { kind: 'skill', id: 'x', paths: [LINK_MD] };
  const { assistant } = await fakeAssistant(t, FAKE_SEES);
  assert.deepEqual(await seenByVariant(root, item, assistant), {
    with: { link: SKILL_MD, real: SKILL_MD },
    without: { link: null, real: null }
  });
});

test('R40: run --candidate prueba el candidato por la ruta del inventario y por la real', async (t) => {
  const { root, real } = await linked(t, 'shared/x');
  const item = { kind: 'skill', id: 'x', paths: [LINK_MD] };
  const { assistant } = await fakeAssistant(t, FAKE_SEES);
  await createCandidate(root, item);
  await writeFile(at(root, `${CAND}/1/${real}/SKILL.md`), NUEVA);
  assert.deepEqual(await seenByVariant(root, item, assistant, 1), {
    with: { link: NUEVA, real: NUEVA },
    without: { link: null, real: null }
  });
  assert.equal(await readFile(at(root, `${real}/SKILL.md`), 'utf8'), SKILL_MD, 'el proyecto no cambia');
});

// El asistente falso edita la ruta que se le indica en su carpeta de trabajo y deja constancia de que corrió.
function editorScript(rel) {
  return `
const fs = require('node:fs'); const path = require('node:path');
process.stdin.resume();
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.writeFileSync(path.join(__dirname, 'prompt.txt'), input);
  fs.writeFileSync(path.resolve(process.cwd(), ${JSON.stringify(rel)}), ${JSON.stringify(NUEVA)});
  const reply = { rationale: 'No decía cuándo usarla', changes: ['Solo lo terminado'] };
  console.log(JSON.stringify({ type: 'result', result: JSON.stringify(reply), num_turns: 2, total_cost_usd: 0.2 }));
});
`;
}

async function finishedRun(root) {
  const created = await createRun(root, { target: { kind: 'skill', id: 'x' }, evalFile: 'evals/x/typical.eval.yaml', assistant: 'claude', total: 1, now: () => new Date('2026-12-23T12:00:00.000Z') });
  await recordTrial(root, created.id, { case: 'tipica', variant: 'with', attempt: 1, outcome: 'fail', output: 'no la usé',
    results: [{ id: 'uses-target', kind: 'skill-used', status: 'fail', detail: 'x' }],
    trajectory: { output: 'no la usé', skills: [], tools: ['Bash'] } });
  await finishRun(root, created.id, { status: 'done', now: () => new Date('2026-12-23T12:01:00.000Z') });
  return created.id;
}

test('R40: improve --ai sobre una skill enlazada edita la copia de la carpeta real', async (t) => {
  const { root, real, item } = await linked(t);
  const { tools, assistant } = await fakeAssistant(t, editorScript(`${real}/SKILL.md`));
  const runId = await finishedRun(root);
  const res = await proposeImprovement({ root, item, runId, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.changed, 1);
  assert.deepEqual((await candidateDiff(root, item, res.n)).map((d) => [d.path, d.status]), [[`${real}/SKILL.md`, 'modified']]);
  assert.equal(await readFile(at(root, LINK_MD), 'utf8'), SKILL_MD, 'el original no cambia');
  const prompt = await readFile(join(tools, 'prompt.txt'), 'utf8');
  assert.ok(prompt.includes('Lista el trabajo.'), 'la IA recibe el contenido de la skill enlazada');
  assert.ok(prompt.includes(`${real}/SKILL.md`), 'la IA sabe qué ruta editar');
});

test('R40: si el candidato no se puede crear no se llama a la IA', async (t) => {
  const outside = await outsideSkill(t);
  const { root, item } = await linkedTo(t, outside);
  const { tools, assistant } = await fakeAssistant(t, editorScript('SKILL.md'));
  const runId = await finishedRun(root);
  assert.deepEqual(await proposeImprovement({ root, item, runId, assistant, lang: 'es', yes: true }), OUTSIDE);
  assert.equal(existsSync(join(tools, 'prompt.txt')), false, 'el asistente falso no se invoca');
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), 'INTACTO');
});

for (const lang of ['es', 'en']) {
  test(`R40 (${lang}): improve y apply del CLI con la skill enlazada`, async (t) => {
    const msg = MESSAGES[lang];
    const { root, real } = await linked(t);
    await writeFiles(root, { '.chalc/gate.json': JSON.stringify({ language: lang }) });
    const lines = [];
    assert.equal(await cli(root, lines, 'improve', 'x'), 0, lines.join('\n'));
    assert.deepEqual(lines, [msg.candidateCreated(`${CAND}/1`, 1)]);
    await writeFile(at(root, `${CAND}/1/${real}/SKILL.md`), NUEVA);
    lines.length = 0;
    assert.equal(await cli(root, lines, 'apply', 'x', '1'), 0, lines.join('\n'));
    assert.equal(lines[0], `${msg.candidateStatuses.modified} ${real}/SKILL.md`);
    lines.length = 0;
    assert.equal(await cli(root, lines, 'apply', 'x', '1', '--yes'), 0, lines.join('\n'));
    assert.deepEqual(lines, [msg.candidateApplied(1, 1)]);
    assert.equal(await readFile(at(root, LINK_MD), 'utf8'), NUEVA);

  });
}

// El inventario no lista una skill enlazada fuera: la causa solo llega al CLI si el enlace cambia entre el
// inventario y la operación. La elección del texto se prueba sobre el resultado.
test('R40: el motivo «apunta fuera del proyecto» tiene texto propio en los dos idiomas', () => {
  assert.match(MESSAGES.es.candidateLinkOutside, /apunta fuera del proyecto/);
  assert.match(MESSAGES.en.candidateLinkOutside, /points outside the project/);
  for (const msg of [MESSAGES.es, MESSAGES.en]) {
    assert.equal(candidateError(msg, OUTSIDE), msg.candidateLinkOutside);
    assert.equal(candidateError(msg, UNSAFE), msg.candidateUnsafe);
    assert.equal(candidateError(msg, { ok: false, reason: 'limit' }), msg.candidateLimit);
    assert.equal(candidateError(msg, { ok: false, reason: 'stale-preview', cause: 'otra' }), msg.candidateUnsafe);
  }
});
