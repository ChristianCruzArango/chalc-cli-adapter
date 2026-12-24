// Spec 044, R40 ampliado (T44–T46) — «Optimizar activación» y tablero con skills enlazadas DENTRO del proyecto.
// Layout real (caso real): `.agents/skills/<id>/` es la carpeta real y `.claude/skills/<id>` un enlace a ella.
// Nunca se lanza un modelo: el asistente es un script node en un archivo temporal (regla 3).
// Los enlaces de carpeta son `junction` (regla 7) y las rutas se arman con `join` (regla 8).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync } from 'node:fs';
import { mkdir, readFile, symlink, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { client } from './helpers/evals-client.mjs';
import { executeAI, progressOf } from '../catalog/evals/lib/aiplan.mjs';
import { candidateDiff } from '../catalog/evals/lib/candidates.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { itemLocations } from '../catalog/evals/lib/inventory.mjs';
import { loadQueries, optimizeDescription, proposeQueries } from '../catalog/evals/lib/triggeropt.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';

const ID = 'resumen';
const REAL = `.agents/skills/${ID}`;
const LINK = `.claude/skills/${ID}`;
const LINK_MD = `${LINK}/SKILL.md`;
const SKILL_MD = `---\nname: ${ID}\ndescription: notas\n---\nLista el trabajo.\n`;
const NUEVA = 'Prepara notas de entrega a partir del backlog';
const OUTSIDE = { ok: false, reason: 'unsafe', cause: 'link-outside' };
const CAND = `.chalc/evals-out/candidates/skill.${ID}`;
const at = (root, rel) => join(root, ...rel.split('/'));

const Q = (query, should) => ({ query, should });
const QUERIES = [...Array.from({ length: 8 }, (_, i) => Q(`prepara las notas de la entrega ${i}`, true)),
  ...Array.from({ length: 8 }, (_, i) => Q(`qué motor de node usa el proyecto ${i}`, false))];

// `.claude/skills/resumen` → `.agents/skills/resumen` (carpeta real dentro del proyecto).
async function linked(t) {
  const root = await tempDir(t, 'chalc-044-trig-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    [`${REAL}/SKILL.md`]: SKILL_MD,
    [`${REAL}/notes/guia.md`]: 'guía'
  });
  await mkdir(at(root, '.claude/skills'), { recursive: true });
  await symlink(at(root, REAL), at(root, LINK), 'junction');
  const item = { kind: 'skill', id: ID, paths: await itemLocations(root, { kind: 'skill', id: ID, path: LINK_MD }) };
  return { root, item };
}

// La skill enlazada apunta a `target` (ruta absoluta); el proyecto no tiene copia real.
async function linkedTo(t, target) {
  const root = await tempDir(t, 'chalc-044-trig-bad-');
  await writeFiles(root, { '.chalc.json': JSON.stringify({ target: 'claude' }) });
  await mkdir(at(root, '.claude/skills'), { recursive: true });
  await symlink(target, at(root, LINK), 'junction');
  return { root, item: { kind: 'skill', id: ID, paths: [LINK_MD] } };
}

async function outsideSkill(t) {
  const outside = await tempDir(t, 'chalc-044-trig-out-');
  await writeFiles(outside, { 'SKILL.md': SKILL_MD.replace('notas', 'INTACTO') });
  return outside;
}

// El asistente falso escribe una línea JSON con lo que ve. `parse` la devuelve tal cual.
async function fakeAssistant(t, source) {
  const tools = await tempDir(t, 'chalc-044-trig-tools-');
  const script = join(tools, 'fake.cjs');
  await writeFile(script, source);
  let launches = 0;
  const assistant = {
    id: 'claude', observes: new Set(['skills']),
    command: ({ prompt }) => { launches += 1; return { file: process.execPath, args: [script], stdin: prompt }; },
    parse: (lines) => { try { return JSON.parse(lines.at(-1)); } catch { return null; } }
  };
  return { tools, assistant, launches: () => launches };
}

// Activa la skill solo si la descripción vista por la ruta del inventario (el enlace) habla de «backlog».
// Deja constancia de la descripción que ve por las dos rutas en cada copia. El prompt de reescritura es el único con `<role>`.
const FAKE_OPTIMIZE = `
const fs = require('node:fs'); const path = require('node:path');
const described = (p) => { try { return /^description: (.*)$/m.exec(fs.readFileSync(p, 'utf8'))[1]; } catch { return null; } };
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const seen = { link: described(${JSON.stringify(LINK_MD)}), real: described(${JSON.stringify(`${REAL}/SKILL.md`)}) };
  fs.appendFileSync(path.join(__dirname, 'seen.jsonl'), JSON.stringify(seen) + '\\n');
  if (input.includes('<role>')) {
    console.log(JSON.stringify({ output: JSON.stringify({ description: ${JSON.stringify(NUEVA)} }), skills: [] }));
    return;
  }
  const used = input.startsWith('prepara') && String(seen.link).includes('backlog');
  console.log(JSON.stringify({ output: 'hecho', skills: used ? [${JSON.stringify(ID)}] : [] }));
});
`;

const FAKE_QUERIES = `
const fs = require('node:fs'); const path = require('node:path');
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.writeFileSync(path.join(__dirname, 'prompt.txt'), input);
  console.log(JSON.stringify({ output: JSON.stringify({ queries: ${JSON.stringify(QUERIES)} }), costUsd: 0.1 }));
});
`;

async function assertCandidate(root, item, n) {
  const diff = await candidateDiff(root, item, n);
  assert.deepEqual(diff.map((d) => [d.path, d.status]), [[`${REAL}/SKILL.md`, 'modified']]);
  assert.ok(diff[0].diff.includes(`+description: ${NUEVA}`), diff[0].diff);
  assert.ok(diff[0].diff.includes('-description: notas'), diff[0].diff);
  assert.equal(await readFile(at(root, `${CAND}/${n}/${REAL}/notes/guia.md`), 'utf8'), 'guía');
  assert.equal(existsSync(at(root, `${CAND}/${n}/${LINK}`)), false, 'el candidato solo guarda la ruta real');
  assert.equal(await readFile(at(root, `${REAL}/SKILL.md`), 'utf8'), SKILL_MD, 'el original no cambia');
  assert.equal(lstatSync(at(root, LINK)).isSymbolicLink(), true, 'el enlace se conserva');
}

test('R40: optimize sobre una skill enlazada deja el candidato con la descripción ganadora en la ruta real', async (t) => {
  const runQuery = async ({ query, description }) => query.startsWith('prepara') && description.includes('backlog');
  const rewrite = async () => NUEVA;
  // Vale tanto con las dos rutas del inventario como solo con la del enlace.
  for (const paths of [null, [LINK_MD]]) {
    const { root, item } = await linked(t);
    const listed = paths ? { ...item, paths } : item;
    if (!paths) assert.deepEqual([...item.paths].sort(), [`${REAL}/SKILL.md`, LINK_MD]);
    const res = await optimizeDescription({ root, item: listed, queries: QUERIES, runsPerQuery: 1, maxIterations: 2, runQuery, rewrite, yes: true });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.history[0].description, 'notas', 'parte de la descripción de la carpeta real');
    assert.equal(res.best.description, NUEVA);
    assert.equal(res.n, 1);
    await assertCandidate(root, listed, 1);
  }
});

test('R40: en cada copia de prueba el asistente ve la misma descripción por el enlace y por la ruta real', async (t) => {
  const { root, item } = await linked(t);
  const { tools, assistant } = await fakeAssistant(t, FAKE_OPTIMIZE);
  const res = await optimizeDescription({ root, item, queries: QUERIES, runsPerQuery: 1, maxIterations: 1, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res.history.map((h) => [h.iteration, h.description, h.test]), [[0, 'notas', 0.5], [1, NUEVA, 1]]);
  assert.equal(res.n, 1);
  await assertCandidate(root, item, 1);
  const seen = (await readFile(join(tools, 'seen.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(seen.length, QUERIES.length * 2 + 1, 'dos versiones medidas y una reescritura');
  for (const row of seen) assert.equal(row.link, row.real, JSON.stringify(row));
  assert.deepEqual([...new Set(seen.map((row) => row.link))], ['notas', NUEVA]);
});

test('R40: queries sobre una skill enlazada entrega a la IA las fuentes reales y guarda el lote', async (t) => {
  const { root, item } = await linked(t);
  const { tools, assistant } = await fakeAssistant(t, FAKE_QUERIES);
  const res = await proposeQueries({ root, item, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.n, 1);
  const prompt = await readFile(join(tools, 'prompt.txt'), 'utf8');
  assert.ok(prompt.includes('Lista el trabajo.'), 'el prompt lleva el SKILL.md real');
  assert.ok(prompt.includes(`${REAL}/SKILL.md`), 'las fuentes se citan por la ruta real');
  assert.deepEqual(await loadQueries(root, item, 1), { ok: true, queries: QUERIES });
});

test('R40: un enlace que sale del proyecto se rechaza en queries y optimize sin llamar a la IA', async (t) => {
  const outside = await outsideSkill(t);
  const { root, item } = await linkedTo(t, outside);
  let calls = 0;
  const runQuery = async () => { calls += 1; return true; };
  assert.deepEqual(await optimizeDescription({ root, item, queries: QUERIES, runQuery, rewrite: async () => NUEVA, yes: true }), OUTSIDE);
  assert.equal(calls, 0);

  const fake = await fakeAssistant(t, FAKE_QUERIES);
  assert.deepEqual(await proposeQueries({ root, item, assistant: fake.assistant, lang: 'es', yes: true }), OUTSIDE);
  assert.equal(fake.launches(), 0, 'la IA no se llama');
  assert.equal(existsSync(join(fake.tools, 'prompt.txt')), false);
  assert.equal(existsSync(at(root, '.chalc/evals-out/proposals')), false);
  assert.equal(existsSync(at(root, '.chalc/evals-out/candidates')), false);
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), SKILL_MD.replace('notas', 'INTACTO'));
});

test('R40: un enlace roto sigue rechazándose en optimize como hasta ahora', async (t) => {
  const gone = join(await tempDir(t, 'chalc-044-trig-gone-'), 'no-existe');
  const { root, item } = await linkedTo(t, gone);
  let calls = 0;
  const res = await optimizeDescription({ root, item, queries: QUERIES, runQuery: async () => { calls += 1; return true; }, rewrite: async () => NUEVA, yes: true });
  assert.deepEqual(res, { ok: false, reason: 'invalid-description' });
  assert.equal(calls, 0);
});

test('R40: si el enlace cambia de destino durante la optimización no se escribe ningún candidato', async (t) => {
  const outside = await outsideSkill(t);
  const moves = {
    'fuera del proyecto': async (root) => { await symlink(outside, at(root, LINK), 'junction'); return OUTSIDE; },
    'a otra carpeta interna': async (root) => {
      await writeFiles(root, { 'shared/otra/SKILL.md': SKILL_MD });
      await symlink(at(root, 'shared/otra'), at(root, LINK), 'junction');
      return { ok: false, reason: 'unsafe' };
    }
  };
  for (const [name, move] of Object.entries(moves)) {
    const { root } = await linked(t);
    const item = { kind: 'skill', id: ID, paths: [LINK_MD] };
    let expected;
    const rewrite = async () => {
      await unlink(at(root, LINK));
      expected = await move(root);
      return NUEVA;
    };
    const runQuery = async ({ query, description }) => query.startsWith('prepara') && description.includes('backlog');
    const res = await optimizeDescription({ root, item, queries: QUERIES, runsPerQuery: 1, maxIterations: 1, runQuery, rewrite, yes: true });
    assert.deepEqual(res, expected, name);
    assert.equal(await readFile(at(root, `${REAL}/SKILL.md`), 'utf8'), SKILL_MD, name);
    for (const rel of [`${CAND}/1/${REAL}/SKILL.md`, `${CAND}/1/shared/otra/SKILL.md`]) {
      if (existsSync(at(root, rel))) assert.ok(!(await readFile(at(root, rel), 'utf8')).includes(NUEVA), `${name}: ${rel}`);
    }
  }
  assert.equal(await readFile(join(outside, 'SKILL.md'), 'utf8'), SKILL_MD.replace('notas', 'INTACTO'));
});

test('R40: el progreso de la acción con IA conserva la causa «enlace fuera del proyecto»', async (t) => {
  const { root, item } = await linkedTo(t, await outsideSkill(t));
  const result = await executeAI('optimize', { root, item, queries: QUERIES, runQuery: async () => true, rewrite: async () => NUEVA, yes: true });
  assert.deepEqual(result, OUTSIDE);
  const saved = await progressOf(root, item, 'optimize');
  assert.deepEqual([saved.status, saved.reason, saved.cause], ['failed', 'unsafe', 'link-outside']);
});

for (const lang of ['es', 'en']) {
  test(`R40 (${lang}): el tablero muestra el mismo texto que el CLI cuando el enlace apunta fuera del proyecto`, async () => {
    const l = LABELS[lang].evals;
    const outside = MESSAGES[lang].candidateLinkOutside;
    assert.equal(l.unsafeOutside, outside);
    assert.notEqual(l.unsafeOutside, l.unsafe);
    const item = { kind: 'skill', id: ID, name: 'Resumen', evalFiles: [], candidates: [] };
    const summary = { own: { skill: 1, agent: 0, instructions: 0, hook: 0, command: 0, mcp: 0 }, generic: 0, withEvals: 0 };
    const view = (data) => ({ evals: { summary, relevant: [{ ...item, ...data }], generic: [], runs: [] } });

    // Trabajo con IA fallido (queries, optimize, improve --ai): causa guardada en el progreso.
    for (const job of ['ai', 'optimize']) {
      const failed = client(lang, view({ [job]: { status: 'failed', reason: 'unsafe', cause: 'link-outside' } }));
      assert.ok(failed.text().includes(outside), job);
      assert.ok(!failed.text().includes(l.unsafe), job);
      const generic = client(lang, view({ [job]: { status: 'failed', reason: 'unsafe' } }));
      assert.ok(generic.text().includes(l.unsafe), job);
      assert.ok(!generic.text().includes(outside), job);
    }

    // Respuesta inmediata del servidor al confirmar «Mejorar».
    const ui = client(lang, view({}), () => ({ status: 400, data: { error: 'unsafe', cause: 'link-outside' } }));
    await ui.click(l.improve);
    await ui.click(l.confirmImprove);
    assert.deepEqual(ui.calls.at(-1), ['/evals/improve', { id: `skill:${ID}`, confirm: true }]);
    assert.ok(ui.text().includes(outside));
    assert.ok(!ui.text().includes(l.unsafe));
    const plain = client(lang, view({}), () => ({ status: 400, data: { error: 'unsafe' } }));
    await plain.click(l.improve);
    await plain.click(l.confirmImprove);
    assert.ok(plain.text().includes(l.unsafe));
    assert.ok(!plain.text().includes(outside));
  });
}
