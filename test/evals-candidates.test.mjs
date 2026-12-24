// Spec 044, Bloque 6, T18 — candidatos de mejora: copia, diff, re-corrida y aplicar con aprobación (R20, R21).
//
// Contrato (plan.md, «Contrato del bloque 6») sobre `catalog/evals/lib/candidates.mjs`, `runEval({ candidate })`
// y los subcomandos `improve` / `apply` de `evals.mjs`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { createCandidate, candidateDiff, applyCandidate, compareRuns } from '../catalog/evals/lib/candidates.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const SKILL = '---\nname: release-notes\ndescription: notas\n---\nVersión original\n';
const ITEM = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md'] };
const CAND = (n) => join('.chalc', 'evals-out', 'candidates', 'skill.release-notes', String(n));

async function project(t, lang = 'es') {
  const root = await tempDir(t, 'chalc-044-cand-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    '.chalc/gate.json': JSON.stringify({ language: lang }),
    '.claude/skills/release-notes/SKILL.md': SKILL,
    '.claude/skills/release-notes/scripts/run.sh': 'echo hola\n'
  });
  return root;
}

test('R20: createCandidate copia la skill entera a un candidato numerado, separado del original', async (t) => {
  const root = await project(t);
  const first = await createCandidate(root, ITEM);
  assert.deepEqual({ ok: first.ok, n: first.n }, { ok: true, n: 1 });
  assert.equal(await readFile(join(root, CAND(1), '.claude/skills/release-notes/SKILL.md'), 'utf8'), SKILL);
  assert.equal(await readFile(join(root, CAND(1), '.claude/skills/release-notes/scripts/run.sh'), 'utf8'), 'echo hola\n');
  assert.equal((await createCandidate(root, ITEM)).n, 2);
});

test('R21: tope de 5 candidatos por elemento', async (t) => {
  const root = await project(t);
  for (let i = 1; i <= 5; i++) assert.equal((await createCandidate(root, ITEM)).n, i);
  assert.deepEqual(await createCandidate(root, ITEM), { ok: false, reason: 'limit' });
});

test('R20: candidateDiff muestra lo modificado, añadido y quitado con líneas - y +', async (t) => {
  const root = await project(t);
  await createCandidate(root, ITEM);
  await writeFile(join(root, CAND(1), '.claude/skills/release-notes/SKILL.md'), SKILL.replace('Versión original', 'Versión mejorada'));
  await writeFile(join(root, CAND(1), '.claude/skills/release-notes/ejemplo.md'), 'nuevo\n');
  const { rm } = await import('node:fs/promises');
  await rm(join(root, CAND(1), '.claude/skills/release-notes/scripts/run.sh'));
  const diff = await candidateDiff(root, ITEM, 1);
  const byPath = Object.fromEntries(diff.map((d) => [d.path, d]));
  assert.equal(byPath['.claude/skills/release-notes/SKILL.md'].status, 'modified');
  assert.ok(byPath['.claude/skills/release-notes/SKILL.md'].diff.includes('-Versión original'));
  assert.ok(byPath['.claude/skills/release-notes/SKILL.md'].diff.includes('+Versión mejorada'));
  assert.equal(byPath['.claude/skills/release-notes/ejemplo.md'].status, 'added');
  assert.equal(byPath['.claude/skills/release-notes/scripts/run.sh'].status, 'removed');
});

test('R20: runEval con candidato corre la eval con los archivos del candidato y lo registra; compareRuns da antes/después', async (t) => {
  const root = await project(t);
  const tools = await tempDir(t, 'chalc-044-cand-tools-');
  const fake = join(tools, 'fake.cjs');
  // Responde con el contenido de la skill que ve en su copia.
  await writeFile(fake, "const fs=require('node:fs');process.stdin.resume();process.stdin.on('end',()=>{console.log(JSON.stringify({type:'result',result:fs.readFileSync('.claude/skills/release-notes/SKILL.md','utf8'),num_turns:1}));});\n");
  const real = assistantFor('claude');
  const assistant = { ...real, bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [fake], stdin: prompt }) };
  const value = { name: 'n', type: 'capability', target: 'skill:release-notes', trials: 1, timeout: 30, cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'm', kind: 'output-contains', text: 'mejorada' }] }] };
  const before = await runEval({ root, evalFile: 'e', value, item: ITEM, assistant });
  await createCandidate(root, ITEM);
  await writeFile(join(root, CAND(1), '.claude/skills/release-notes/SKILL.md'), SKILL.replace('original', 'mejorada'));
  const after = await runEval({ root, evalFile: 'e', value, item: ITEM, assistant, candidate: 1 });
  const runBefore = await readRun(root, before.id);
  const runAfter = await readRun(root, after.id);
  assert.equal(runBefore.passRate, 0);
  assert.equal(runAfter.passRate, 1);
  assert.equal(runAfter.candidate, 1);
  assert.equal(await readFile(join(root, '.claude/skills/release-notes/SKILL.md'), 'utf8'), SKILL, 'el original no cambia al correr');
  assert.deepEqual(compareRuns(runBefore, runAfter), { before: 0, after: 1, delta: 1 });
  assert.deepEqual(compareRuns({ passRate: null }, runAfter), { before: null, after: 1, delta: null });
});

test('R21: applyCandidate solo con confirmación explícita; sin ella no cambia nada', async (t) => {
  const root = await project(t);
  await createCandidate(root, ITEM);
  await writeFile(join(root, CAND(1), '.claude/skills/release-notes/SKILL.md'), 'NUEVA');
  assert.deepEqual(await applyCandidate(root, ITEM, 1, {}), { ok: false, reason: 'needs-approval' });
  assert.equal(await readFile(join(root, '.claude/skills/release-notes/SKILL.md'), 'utf8'), SKILL);
  const done = await applyCandidate(root, ITEM, 1, { confirm: true });
  assert.equal(done.ok, true);
  assert.ok(done.applied.includes('.claude/skills/release-notes/SKILL.md'));
  assert.equal(await readFile(join(root, '.claude/skills/release-notes/SKILL.md'), 'utf8'), 'NUEVA');
  assert.equal((await applyCandidate(root, ITEM, 9, { confirm: true })).ok, false, 'candidato inexistente');
});

test('R21: aplicar no escribe por un enlace que sale del proyecto', NO_WIN, async (t) => {
  const root = await project(t);
  const outside = await tempDir(t, 'chalc-044-cand-out-');
  await writeFile(join(outside, 'victima.md'), 'INTACTO');
  await createCandidate(root, ITEM);
  const { rm } = await import('node:fs/promises');
  await rm(join(root, '.claude/skills/release-notes/SKILL.md'));
  await symlink(join(outside, 'victima.md'), join(root, '.claude/skills/release-notes/SKILL.md'));
  const res = await applyCandidate(root, ITEM, 1, { confirm: true });
  assert.equal(res.ok, false);
  assert.equal(await readFile(join(outside, 'victima.md'), 'utf8'), 'INTACTO');
});

for (const lang of ['es', 'en']) {
  test(`R20, R21 (${lang}): \`improve\` crea el candidato; \`apply\` sin --yes muestra el diff y no cambia, con --yes aplica`, async (t) => {
    const root = await project(t, lang);
    const msg = MESSAGES[lang];
    const lines = [];
    const run = (...args) => main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (l) => lines.push(l), launch: async () => null });
    assert.equal(await run('improve', 'release-notes'), 0, lines.join('\n'));
    assert.ok(lines.join('\n').includes(CAND(1).split('\\').join('/')), lines.join('\n'));
    await writeFile(join(root, CAND(1), '.claude/skills/release-notes/SKILL.md'), SKILL.replace('original', 'mejorada'));
    lines.length = 0;
    assert.equal(await run('apply', 'release-notes', '1'), 0);
    const text = lines.join('\n');
    assert.ok(text.includes('+Versión mejorada') && text.includes(msg.applyNeedsYes), text);
    assert.equal(await readFile(join(root, '.claude/skills/release-notes/SKILL.md'), 'utf8'), SKILL);
    assert.equal(await run('apply', 'release-notes', '1', '--yes'), 0);
    assert.ok((await readFile(join(root, '.claude/skills/release-notes/SKILL.md'), 'utf8')).includes('mejorada'));
    assert.equal(existsSync(join(root, CAND(1))), true, 'el candidato se conserva como historial');
  });
}
