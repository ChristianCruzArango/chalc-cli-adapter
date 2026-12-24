// Spec 044, R44 y R49 (brief 42, T54–T56). Partición mejora / prueba: lint, reparto estable, intentos por
// partición, `improve --ai` solo con casos de mejora y comparación de un candidato por partición.
// Nunca se lanza un modelo: el «asistente» es un script node en un archivo temporal (regla Windows 3).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { acceptProposal, evalFromCase, parseAuthorReply, proposeEvals } from '../catalog/evals/lib/author.mjs';
import { serializeEval } from '../catalog/evals/lib/draft.mjs';
import { parseYamlSubset, readEvalFile } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { generalization, candidateComparison } from '../catalog/evals/lib/generalize.mjs';
import { proposeImprovement } from '../catalog/evals/lib/improver.mjs';
import { buildPlan, formatPlanLines } from '../catalog/evals/lib/plan.mjs';
import { createRun, finishRun, recordTrial } from '../catalog/evals/lib/runstore.mjs';
import { assignSplits, setEvalSplit, splitOf, trialsFor } from '../catalog/evals/lib/splits.mjs';
import { textOf } from '../catalog/evals/lib/i18n.mjs';

const SKILL = { kind: 'skill', id: 'release-notes', paths: ['.claude/skills/release-notes/SKILL.md'] };
const SKILL_MD = '---\nname: release-notes\ndescription: notas\n---\nLista el trabajo.\n';
const CASE = {
  name: 'notas', prompt: 'Prepara las notas de la versión 2.3', expected: 'Solo lo terminado',
  expectations: ['Incluye PM-101'], files: {}, checks: []
};
const doc = (extra = {}) => ({ ...evalFromCase(SKILL, CASE), ...extra });

test('R44: el lint acepta split train|test, rechaza otro valor, y sin split la eval es de prueba', () => {
  assert.deepEqual(lintEval(doc({ split: 'train' }), 'x'), []);
  assert.deepEqual(lintEval(doc({ split: 'test' }), 'x'), []);
  assert.deepEqual(lintEval(doc(), 'x'), []);
  for (const bad of ['dev', '', 3, null]) {
    assert.deepEqual(lintEval(doc({ split: bad }), 'x').map((e) => `${e.field}:${e.code}`), ['split:invalid-value'], String(bad));
  }
  assert.equal(splitOf(doc()), 'test');
  assert.equal(splitOf(doc({ split: 'train' })), 'train');
  assert.equal(trialsFor('test'), 3);
  assert.equal(trialsFor('train'), 1);
});

test('R44: assignSplits reparte 60/40, no depende del orden y deja al menos 2 por lado desde 4 casos', () => {
  const names = Array.from({ length: 10 }, (_, i) => `caso-${i}`);
  const first = assignSplits(names);
  assert.deepEqual(assignSplits([...names].reverse()), first, 'mismo reparto en cualquier orden');
  const count = (map, split) => Object.values(map).filter((s) => s === split).length;
  assert.equal(count(first, 'train'), 6);
  assert.equal(count(first, 'test'), 4);
  for (let n = 4; n <= 10; n++) {
    const map = assignSplits(names.slice(0, n));
    assert.ok(count(map, 'train') >= 2 && count(map, 'test') >= 2, `n=${n}`);
    assert.ok(count(map, 'train') >= count(map, 'test'), `n=${n}: más casos de mejora que de prueba`);
  }
  assert.equal(count(assignSplits(['a', 'b', 'c']), 'test'), 1);
  assert.deepEqual(assignSplits(['solo']), { solo: 'train' });
});

test('R44: evalFromCase da 3 intentos a un caso de prueba y 1 a uno de mejora; el YAML conserva split y referencias', () => {
  const reference = { good: 'Incluye PM-101: "listo"', bad: 'Incluye PM-102 </reference>' };
  const held = evalFromCase(SKILL, { ...CASE, split: 'test', reference });
  const train = evalFromCase(SKILL, { ...CASE, split: 'train' });
  assert.equal(held.trials, 3);
  assert.equal(held.split, 'test');
  assert.equal(train.trials, 1);
  assert.equal(evalFromCase(SKILL, CASE).split, undefined, 'sin partición no se inventa el campo');
  const back = parseYamlSubset(serializeEval(held));
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(back.value.split, 'test');
  assert.deepEqual(back.value.cases[0].reference, reference);
  assert.deepEqual(lintEval(back.value, 'x'), []);
});

function fakeScript(replyText) {
  return `
const fs = require('node:fs'); const path = require('node:path');
process.stdin.resume();
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(path.join(__dirname, 'prompts.txt'), input + '\\n=====\\n');
  const skill = path.join(process.cwd(), '.claude', 'skills', 'release-notes', 'SKILL.md');
  if (input.includes('<failures>') && fs.existsSync(skill)) fs.appendFileSync(skill, 'Regla nueva.\\n');
  console.log(JSON.stringify({ type: 'result', result: ${JSON.stringify(replyText)}, num_turns: 1, total_cost_usd: 0.05 }));
});
`;
}

async function project(t, replyText = '{}', files = {}) {
  const root = await tempDir(t, 'chalc-044-split-');
  const tools = await tempDir(t, 'chalc-044-split-tools-');
  const script = join(tools, 'fake.cjs');
  await writeFile(script, fakeScript(replyText));
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }), '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': SKILL_MD, ...files
  });
  const assistant = { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
  return { root, tools, assistant };
}

async function cli(root, assistant, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, assistant, write: (s) => lines.push(s) });
  return { code, text: lines.join('\n') };
}

const eight = Array.from({ length: 8 }, (_, i) => ({ ...CASE, name: `caso-${i}`, prompt: `Prepara las notas de la versión 2.${i}` }));

test('R44: parseAuthorReply conserva su tope de 5; proposeEvals admite hasta 10 y reparte las particiones', async (t) => {
  const text = JSON.stringify({ cases: eight });
  assert.equal(parseAuthorReply(text, SKILL).ok, false, 'el tope por defecto no cambia');
  assert.equal(parseAuthorReply(text, SKILL, { max: 10 }).ok, true);
  const eleven = JSON.stringify({ cases: [...eight, ...eight.slice(0, 3).map((c) => ({ ...c, name: c.name + '-b' }))] });
  assert.equal(parseAuthorReply(eleven, SKILL, { max: 10 }).ok, false);
  assert.equal(parseAuthorReply(JSON.stringify({ cases: [{ ...CASE, split: 'dev' }] }), SKILL).ok, false, 'split inválido');
  const { root, assistant } = await project(t, text);
  const res = await proposeEvals({ root, item: SKILL, assistant, lang: 'es', yes: true, context: ['.claude/skills/release-notes/SKILL.md'] });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.cases.length, 8);
  const expected = assignSplits(eight.map((c) => c.name));
  assert.deepEqual(Object.fromEntries(res.cases.map((c) => [c.name, c.split])), expected);
  const saved = JSON.parse(await readFile(join(root, '.chalc', 'evals-out', 'proposals', 'skill.release-notes', '1.json'), 'utf8'));
  assert.deepEqual(saved.cases.map((c) => c.split), res.cases.map((c) => c.split), 'la propuesta guarda la partición');
});

test('R44: aceptar escribe split e intentos; el usuario puede cambiar la partición al aceptar y con `split`', async (t) => {
  const { root, assistant } = await project(t, JSON.stringify({ cases: eight }));
  await proposeEvals({ root, item: SKILL, assistant, lang: 'es', yes: true, context: ['.claude/skills/release-notes/SKILL.md'] });
  const assigned = assignSplits(eight.map((c) => c.name));
  const moved = eight.find((c) => assigned[c.name] === 'train').name;
  const bad = await acceptProposal({ root, item: SKILL, n: 1, splits: { [moved]: 'dev' } });
  assert.equal(bad.ok, false);
  const res = await acceptProposal({ root, item: SKILL, n: 1, splits: { [moved]: 'test' } });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.written.length, 8);
  for (const c of eight) {
    const read = await readEvalFile(root, `evals/release-notes/${c.name}.eval.yaml`);
    const split = c.name === moved ? 'test' : assigned[c.name];
    assert.equal(read.value.split, split, c.name);
    assert.equal(read.value.trials, split === 'test' ? 3 : 1, c.name);
  }
  // CLI: vuelve a mejora y los intentos por defecto acompañan; un valor propio se respeta.
  const file = `evals/release-notes/${moved}.eval.yaml`;
  const out = await cli(root, assistant, 'split', 'release-notes', moved, 'train');
  assert.equal(out.code, 0, out.text);
  const again = await readEvalFile(root, file);
  assert.equal(again.value.split, 'train');
  assert.equal(again.value.trials, 1);
  assert.equal((await cli(root, assistant, 'split', 'release-notes', moved, 'dev')).code, 1);
  assert.equal((await cli(root, assistant, 'split', 'release-notes', 'no-existe', 'test')).code, 1);
  await writeFile(join(root, ...file.split('/')), serializeEval({ ...again.value, trials: 5 }));
  const kept = await setEvalSplit({ root, file, split: 'test' });
  assert.deepEqual({ ok: kept.ok, split: kept.split, trials: kept.trials }, { ok: true, split: 'test', trials: 5 });
  assert.equal((await setEvalSplit({ root, file: 'evals/../x.eval.yaml', split: 'test' })).ok, false);
});

const failing = (name) => ({ case: name, variant: 'with', attempt: 1, outcome: 'fail', output: `salida de ${name}`,
  results: [{ id: 'expectation-1', kind: 'expectation', text: `expectativa de ${name}`, status: 'fail', detail: 'falta' }],
  trajectory: { output: `salida de ${name}`, skills: [], tools: [] } });
const passing = (name) => ({ ...failing(name), outcome: 'pass', results: [{ id: 'expectation-1', kind: 'expectation', text: `expectativa de ${name}`, status: 'pass', detail: 'cita' }] });

let clock = Date.parse('2026-12-22T12:00:00.000Z');
async function savedRun(root, name, trial, extra = {}) {
  clock += 60_000;
  const at = new Date(clock);
  const created = await createRun(root, { target: { kind: 'skill', id: 'release-notes' }, evalFile: `evals/release-notes/${name}.eval.yaml`, assistant: 'claude', total: 1, now: () => at, ...extra });
  await recordTrial(root, created.id, trial);
  await finishRun(root, created.id, { status: 'done', now: () => new Date(clock + 1000), previous: extra.previous });
  return created.id;
}

const evalYaml = (name, split) => serializeEval(evalFromCase(SKILL, { ...CASE, name, ...(split && { split }) }));
const REPLY = JSON.stringify({ rationale: 'Faltaba la regla', changes: ['Regla nueva'] });

test('R44: improve --ai rechaza una corrida de un caso de prueba y no llama a la IA', async (t) => {
  const { root, tools, assistant } = await project(t, REPLY, {
    'evals/release-notes/mejora.eval.yaml': evalYaml('mejora', 'train'),
    'evals/release-notes/prueba.eval.yaml': evalYaml('prueba', 'test')
  });
  const testRun = await savedRun(root, 'prueba', failing('prueba'));
  const res = await proposeImprovement({ root, item: SKILL, runId: testRun, assistant, lang: 'es', yes: true });
  assert.deepEqual({ ok: res.ok, reason: res.reason }, { ok: false, reason: 'test-run' });
  assert.equal(existsSync(join(tools, 'prompts.txt')), false, 'la IA no se invoca');
  assert.equal(existsSync(join(root, '.chalc', 'evals-out', 'candidates')), false, 'no queda candidato');
  // Sin corrida de casos de mejora con fallos, el terminal lo dice claro.
  const out = await cli(root, assistant, 'improve', 'release-notes', '--ai', '--yes');
  assert.equal(out.code, 1);
  assert.equal(out.text, textOf('es').proposalErrors['no-train-run']);
  const passed = await savedRun(root, 'mejora', passing('mejora'));
  assert.equal((await cli(root, assistant, 'improve', 'release-notes', '--ai', '--yes')).text, textOf('es').proposalErrors['no-train-run'], passed);
  assert.equal(existsSync(join(tools, 'prompts.txt')), false);
});

test('R44: improve --ai solo envía fallos y salidas de los casos de mejora', async (t) => {
  const { root, tools, assistant } = await project(t, REPLY, {
    'evals/release-notes/mejora.eval.yaml': evalYaml('mejora', 'train'),
    'evals/release-notes/otra.eval.yaml': evalYaml('otra', 'train'),
    'evals/release-notes/prueba.eval.yaml': evalYaml('prueba', 'test')
  });
  await savedRun(root, 'mejora', failing('mejora'));
  await savedRun(root, 'otra', failing('otra'));
  await savedRun(root, 'prueba', failing('prueba'));
  const out = await cli(root, assistant, 'improve', 'release-notes', '--ai', '--yes');
  assert.equal(out.code, 0, out.text);
  const prompt = await readFile(join(tools, 'prompts.txt'), 'utf8');
  assert.ok(prompt.includes('expectativa de mejora') && prompt.includes('salida de mejora'));
  assert.ok(prompt.includes('expectativa de otra'), 'todas las corridas de mejora con fallos');
  assert.ok(!prompt.includes('expectativa de prueba') && !prompt.includes('salida de prueba'), 'nada de los casos de prueba');
});

test('R44: un elemento sin evals particionadas conserva improve --ai y el plan avisa de que no hay partición', async (t) => {
  const { root, assistant } = await project(t, REPLY, { 'evals/release-notes/antigua.eval.yaml': evalYaml('antigua') });
  await savedRun(root, 'antigua', failing('antigua'));
  const plan = await cli(root, assistant, 'improve', 'release-notes', '--ai');
  assert.equal(plan.code, 0, plan.text);
  assert.ok(plan.text.includes(textOf('es').datasets.noPartition), plan.text);
  assert.equal((await cli(root, assistant, 'improve', 'release-notes', '--ai', '--yes')).code, 0);
});

test('R44: generalization distingue una mejora que generaliza de una que no', () => {
  const rows = (train, held) => [
    { split: 'train', before: 0.5, after: train }, { split: 'train', before: 0.5, after: train },
    ...(held === undefined ? [] : [{ split: 'test', before: 0.5, after: held }])
  ];
  assert.equal(generalization(rows(1, 1)).verdict, 'general');
  assert.equal(generalization(rows(1, 0.5)).verdict, 'not-general', 'sube en mejora y no en prueba');
  assert.equal(generalization(rows(1, 0.25)).verdict, 'not-general', 'baja en prueba');
  assert.equal(generalization(rows(1)).verdict, 'untested');
  assert.equal(generalization(rows(0.5, 0.5)).verdict, 'none');
  assert.equal(generalization([{ split: 'train', before: null, after: 1 }]).verdict, 'none', 'desconocido no es mejora');
  const g = generalization(rows(1, 0.25));
  assert.deepEqual(g.train, { before: 0.5, after: 1, delta: 0.5, evals: 2 });
  assert.deepEqual(g.test, { before: 0.5, after: 0.25, delta: -0.25, evals: 1 });
});

async function candidateProject(t, heldAfter) {
  const ctx = await project(t, REPLY, {
    'evals/release-notes/mejora.eval.yaml': evalYaml('mejora', 'train'),
    'evals/release-notes/prueba.eval.yaml': evalYaml('prueba', 'test')
  });
  const { root, assistant } = ctx;
  await savedRun(root, 'mejora', failing('mejora'));
  await savedRun(root, 'prueba', failing('prueba'));
  assert.equal((await cli(root, assistant, 'improve', 'release-notes', '--ai', '--yes')).code, 0);
  await savedRun(root, 'mejora', passing('mejora'), { candidate: 1, previous: { passRate: 0 } });
  await savedRun(root, 'prueba', heldAfter ? passing('prueba') : failing('prueba'), { candidate: 1, previous: { passRate: 0 } });
  return ctx;
}

test('R44: la comparación del candidato se muestra por partición y aplicar pide --force si no generaliza', async (t) => {
  const { root, assistant } = await candidateProject(t, false);
  const item = { ...SKILL };
  const cmp = await candidateComparison(root, item, 1);
  assert.equal(cmp.verdict, 'not-general');
  assert.deepEqual([cmp.train.before, cmp.train.after, cmp.test.before, cmp.test.after], [0, 1, 0, 0]);
  const l = textOf('es').datasets;
  const preview = await cli(root, assistant, 'apply', 'release-notes', '1');
  assert.ok(preview.text.includes(l.splitComparison('0 %', '100 %', '0 %', '0 %')), preview.text);
  assert.ok(preview.text.includes(l.notGeneral), preview.text);
  const refused = await cli(root, assistant, 'apply', 'release-notes', '1', '--yes');
  assert.equal(refused.code, 1, refused.text);
  assert.ok(refused.text.includes(l.applyNeedsForce));
  assert.equal(await readFile(join(root, '.claude', 'skills', 'release-notes', 'SKILL.md'), 'utf8'), SKILL_MD, 'el original no cambia');
  const forced = await cli(root, assistant, 'apply', 'release-notes', '1', '--yes', '--force');
  assert.equal(forced.code, 0, forced.text);
  assert.match(await readFile(join(root, '.claude', 'skills', 'release-notes', 'SKILL.md'), 'utf8'), /Regla nueva/);
});

test('R44: un candidato que también sube en los casos nuevos se aplica con la confirmación habitual', async (t) => {
  const { root, assistant } = await candidateProject(t, true);
  assert.equal((await candidateComparison(root, { ...SKILL }, 1)).verdict, 'general');
  assert.equal((await cli(root, assistant, 'apply', 'release-notes', '1', '--yes')).code, 0);
});

test('R44, R49: `candidate` planifica casos × intentos por partición y no corre nada sin --yes', async (t) => {
  const { root, tools, assistant } = await project(t, REPLY, {
    'evals/release-notes/mejora.eval.yaml': evalYaml('mejora', 'train'),
    'evals/release-notes/prueba.eval.yaml': evalYaml('prueba', 'test')
  });
  await savedRun(root, 'mejora', failing('mejora'));
  assert.equal((await cli(root, assistant, 'improve', 'release-notes', '--ai', '--yes')).code, 0);
  const before = await readFile(join(tools, 'prompts.txt'), 'utf8');
  const out = await cli(root, assistant, 'candidate', 'release-notes', '1');
  assert.equal(out.code, 0, out.text);
  const l = textOf('es').datasets;
  assert.ok(out.text.includes(l.planSplits({ train: { cases: 1, trials: 1 }, test: { cases: 1, trials: 3 } })), out.text);
  assert.ok(out.text.includes(textOf('es').planConfirm));
  assert.equal(await readFile(join(tools, 'prompts.txt'), 'utf8'), before, 'sin --yes no se lanza nada');
  assert.equal((await cli(root, assistant, 'candidate', 'release-notes', '9')).code, 1);
});

test('R49: el plan de una corrida dice la partición y sus intentos, en es y en', () => {
  for (const lang of ['es', 'en']) {
    const t = textOf(lang);
    const value = evalFromCase(SKILL, { ...CASE, split: 'test' });
    const plan = buildPlan({ evals: [{ value, file: 'evals/release-notes/notas.eval.yaml', item: SKILL }], assistant: 'claude' });
    assert.deepEqual(plan.splits, { train: { cases: 0, trials: 0 }, test: { cases: 1, trials: 3 } });
    const lines = formatPlanLines(plan, t, { judgeRuns: 6 });
    assert.ok(lines.includes(t.datasets.planSplits(plan.splits)), lines.join('\n'));
    assert.ok(lines.includes(t.planJudge(6)));
  }
  const es = Object.keys(textOf('es').datasets).sort();
  assert.deepEqual(es, Object.keys(textOf('en').datasets).sort(), 'paridad de claves');
});
