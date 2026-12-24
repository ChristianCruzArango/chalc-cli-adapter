// Spec 044, R45 (brief 42, T57). Respuestas de referencia: el lint las valida, `check-refs` califica solo las
// referencias y una eval que no las distingue queda como «mal planteada». El asistente es un script local.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { evalFromCase, parseAuthorReply } from '../catalog/evals/lib/author.mjs';
import { serializeEval } from '../catalog/evals/lib/draft.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { textOf } from '../catalog/evals/lib/i18n.mjs';
import { evalOfForm, formOfEval } from '../catalog/evals/lib/manual.mjs';
import { checkReferences, referenceCalls, referenceState, referenceVerdict } from '../catalog/evals/lib/references.mjs';

const SKILL = { kind: 'skill', id: 'release-notes' };
const EXP = ['Incluye PM-101', 'No incluye PM-102'];
const CASE = {
  name: 'notas', prompt: 'Prepara las notas de la versión 2.3', expected: 'Solo lo terminado', expectations: EXP,
  files: {}, checks: [], split: 'test', reference: { good: 'RESPUESTA-BUENA: PM-101', bad: 'RESPUESTA-MALA: PM-101 y PM-102' }
};
const FILE = 'evals/release-notes/notas.eval.yaml';

test('R45: el lint valida las referencias y author y el formulario manual las admiten', () => {
  const doc = evalFromCase(SKILL, CASE);
  assert.deepEqual(lintEval(doc, 'x'), []);
  const withRef = (reference) => ({ ...doc, cases: [{ ...doc.cases[0], reference }] });
  assert.deepEqual(lintEval(withRef({ good: 'solo la buena' }), 'x'), []);
  for (const bad of [{}, 'texto', { good: '' }, { good: 'x'.repeat(4001) }, { good: 'a', otra: 'b' }, { bad: 3 }]) {
    assert.equal(lintEval(withRef(bad), 'x').length, 1, JSON.stringify(bad).slice(0, 40));
  }
  assert.equal(parseAuthorReply(JSON.stringify({ cases: [CASE] }), SKILL).ok, true);
  assert.equal(parseAuthorReply(JSON.stringify({ cases: [{ ...CASE, reference: { good: 'x'.repeat(4001) } }] }), SKILL).ok, false);
  const form = {
    name: 'notas', prompt: CASE.prompt, expected: '', expectations: EXP, files: [], checks: [], usesTarget: true, baseline: true,
    trials: 3, split: 'test', referenceGood: CASE.reference.good, referenceBad: CASE.reference.bad
  };
  const built = evalOfForm(SKILL, form);
  assert.equal(built.ok, true, JSON.stringify(built));
  assert.deepEqual(built.doc.cases[0].reference, CASE.reference);
  assert.equal(built.doc.split, 'test');
  assert.deepEqual(formOfEval(built.doc, SKILL).form, form, 'el formulario se recupera igual');
  const long = evalOfForm(SKILL, { ...form, referenceBad: 'x'.repeat(4001) });
  assert.deepEqual(long.errors, [{ field: 'referenceBad', code: 'too-long' }]);
  assert.equal(evalOfForm(SKILL, { ...form, split: 'dev' }).ok, false);
});

test('R45: referenceVerdict — la buena debe cumplir todo y la mala fallar algo', () => {
  const rows = (...passed) => EXP.map((text, i) => ({ text, passed: passed[i] }));
  assert.deepEqual(referenceVerdict(EXP, rows(true, true), rows(true, false)), { status: 'ok', weak: [] });
  assert.deepEqual(referenceVerdict(EXP, rows(true, false), rows(true, false)),
    { status: 'eval-mal-planteada', weak: [{ text: EXP[1], reason: 'good-fails' }] });
  assert.deepEqual(referenceVerdict(EXP, rows(true, true), rows(true, true)),
    { status: 'eval-mal-planteada', weak: EXP.map((text) => ({ text, reason: 'bad-passes' })) });
  assert.deepEqual(referenceVerdict(EXP, rows(true, true), null), { status: 'ok', weak: [] }, 'solo la buena');
  assert.deepEqual(referenceVerdict(EXP, null, rows(false, false)), { status: 'ok', weak: [] }, 'solo la mala');
});

// El calificador falso decide por la referencia que recibe y deja constancia de cada prompt.
function graderScript(verdicts) {
  return `
const fs = require('node:fs'); const path = require('node:path');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(path.join(__dirname, 'prompts.txt'), input + '\\n=====\\n');
  const passed = ${JSON.stringify(verdicts)}[input.includes('RESPUESTA-BUENA') ? 'good' : 'bad'];
  const results = ${JSON.stringify(EXP)}.map((text, i) => ({ text, passed: passed[i], evidence: 'cita' }));
  console.log(JSON.stringify({ type: 'result', result: JSON.stringify({ results, critique: [] }), total_cost_usd: 0.02 }));
});
`;
}

async function project(t, verdicts, c = CASE) {
  const root = await tempDir(t, 'chalc-044-refs-');
  const tools = await tempDir(t, 'chalc-044-refs-tools-');
  const script = join(tools, 'fake.cjs');
  await writeFile(script, graderScript(verdicts));
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }), '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: notas\n---\nx\n',
    [FILE]: serializeEval(evalFromCase(SKILL, c))
  });
  const assistant = { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
  return { root, tools, assistant };
}

async function cli(root, assistant, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, assistant, write: (s) => lines.push(s) });
  return { code, text: lines.join('\n') };
}

test('R45: check-refs pide aprobación, califica solo las referencias (2 llamadas) y guarda «comprobada»', async (t) => {
  const { root, tools, assistant } = await project(t, { good: [true, true], bad: [true, false] });
  const l = textOf('es').datasets;
  const plan = await cli(root, assistant, 'check-refs', FILE);
  assert.equal(plan.code, 0, plan.text);
  assert.ok(plan.text.includes(l.refsPlan(2)), plan.text);
  assert.equal(existsSync(join(tools, 'prompts.txt')), false, 'sin --yes no se llama a la IA');
  assert.deepEqual(await checkReferences({ root, file: FILE, assistant, lang: 'es' }), { ok: false, reason: 'needs-approval' });
  const out = await cli(root, assistant, 'check-refs', FILE, '--yes');
  assert.equal(out.code, 0, out.text);
  assert.ok(out.text.includes(l.refsOk('notas')), out.text);
  const prompts = (await readFile(join(tools, 'prompts.txt'), 'utf8')).split('\n=====\n').filter(Boolean);
  assert.equal(prompts.length, 2, 'una calificación por referencia; el encargo no se corre');
  assert.ok(prompts.every((p) => p.includes('<expectations>')), 'son llamadas de calificación');
  const saved = await referenceState(root, FILE);
  assert.equal(saved.status, 'ok');
  assert.equal(saved.costUsd, 0.04);
  // Si la eval cambia, el resultado guardado deja de valer.
  await writeFile(join(root, ...FILE.split('/')), serializeEval(evalFromCase(SKILL, { ...CASE, expectations: [...EXP, 'Otra'] })));
  assert.equal(await referenceState(root, FILE), null);
});

test('R45: una referencia mala que cumple todo → eval-mal-planteada, con la expectativa que no distingue', async (t) => {
  const { root, assistant } = await project(t, { good: [true, false], bad: [true, true] });
  const res = await checkReferences({ root, file: FILE, assistant, lang: 'es', yes: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.status, 'eval-mal-planteada');
  assert.deepEqual(res.cases[0].weak, [
    { text: EXP[1], reason: 'good-fails' }, { text: EXP[0], reason: 'bad-passes' }, { text: EXP[1], reason: 'bad-passes' }
  ]);
  const l = textOf('es').datasets;
  const out = await cli(root, assistant, 'check-refs', FILE, '--yes');
  assert.equal(out.code, 1);
  assert.ok(out.text.includes(l.refsBad('notas')), out.text);
  assert.ok(out.text.includes(l.refsWeak(EXP[1], l.refsReasons['good-fails'])), out.text);
  assert.equal((await referenceState(root, FILE)).status, 'eval-mal-planteada');
});

test('R45: sin referencias no hay nada que comprobar ni se llama a la IA; rutas fuera del listado se rechazan', async (t) => {
  const { reference, ...plain } = CASE;
  const { root, tools, assistant } = await project(t, { good: [true, true], bad: [false, false] }, plain);
  assert.equal(referenceCalls(evalFromCase(SKILL, plain)), 0);
  assert.equal(referenceCalls(evalFromCase(SKILL, CASE)), 2);
  assert.deepEqual(await checkReferences({ root, file: FILE, assistant, lang: 'es', yes: true }), { ok: false, reason: 'no-reference' });
  const out = await cli(root, assistant, 'check-refs', FILE, '--yes');
  assert.equal(out.code, 1);
  assert.equal(out.text, textOf('es').datasets.refsNone);
  assert.deepEqual(await checkReferences({ root, file: '../x.eval.yaml', assistant, lang: 'es', yes: true }), { ok: false, reason: 'invalid-file' });
  assert.equal(existsSync(join(tools, 'prompts.txt')), false);
});
