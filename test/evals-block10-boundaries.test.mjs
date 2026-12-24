// Spec 044, R12, R20, R26, R27 y R35. Bordes de CLI que comparten las acciones con IA y las manuales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, writeFile, symlink } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { readPastRuns } from '../catalog/evals/lib/plan.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const skill = '.claude/skills/report/SKILL.md';
const t = MESSAGES.en;
const file = 'evals/report/task.eval.json';
const value = { type: 'capability', name: 'T', target: 'skill:report', trials: 1,
  cases: [{ name: 'a', prompt: 'Explain', checks: [{ id: 'x', kind: 'diff-empty' }] }] };
const report = 'skill:report';
const base = { [skill]: '---\nname: report\ndescription: describe\n---\nTask' };
async function setup(tc, files, assistant) {
  const root = await tempDir(tc);
  await writeFiles(root, { ...base, ...files });
  const cli = async (...args) => {
    const lines = [];
    const code = await main({ cwd: root, argv: ['node','evals.mjs',...args], assistant, env: {}, write: s => lines.push(s), launch: async () => null });
    return [code, ...lines];
  };
  return { root, cli };
}

test('R20, R33: candidato fallido, sin cambios, aprobado con comparación y tasa real', async tc => {
  const record = { status: 'done', finishedAt: '2026-01-01', target: { kind: 'skill', id: 'report' }, evalFile: file, assistant: 'fake', passRate: 0.25 };
  const assistant = { id: 'fake', command: () => ({ file: process.execPath, args: ['--version'] }), parse: lines => ({ output: lines[0] }) };
  const { cli, root } = await setup(tc, { [file]: JSON.stringify(value), '.chalc/evals-out/runs/old.json': JSON.stringify(record) }, assistant);
  assert.deepEqual(await cli('run','--candidate','1',file,'--yes'), [1, t.candidateUnsafe]);
  assert.deepEqual(await cli('apply',report,'1'), [1,t.candidateUnsafe]);
  assert.deepEqual(await cli('apply',report,'1','--yes'), [1,t.candidateUnsafe]);
  for (const cmd of [['apply','x','1'], ['improve','x'], ['accept','x','1']]) assert.deepEqual(await cli(...cmd), [1,t.unknownItem('x')]);
  assert.deepEqual(await cli('accept',report,'20'), [1,t.proposalErrors['no-proposal']]);
  assert.deepEqual(await cli('improve',report,'--ai'), [1,t.proposalErrors['no-run']]);
  for (let i = 1; i <= 5; i++) assert.equal((await cli('improve',report))[0], 0);
  assert.deepEqual(await cli('improve',report), [1,t.candidateLimit]);
  const result = await cli('run','--candidate','5',file,'--yes');
  const saved = (await readPastRuns(root)).find(run => run.candidate);
  assert.equal(saved.candidate, 5);
  assert.deepEqual(result, [0, t.runDone(saved.id,'done',1), t.candidateComparison('25%','100%','+75 percentage points')]);
  assert.deepEqual(await cli('run','--model','--yes',file), [0,t.planHeader('fake','--yes'),t.planCounts(1,1,1,1,false),t.planCost(t.costUnknown),t.planHooksWarning,t.planConfirm]);
  await writeFiles(root, { [file]: JSON.stringify({ ...value, target: 'skill:bad' }) });
  assert.deepEqual(await cli('run',file,'--yes'), [1,t.unknownItem('skill:bad')]);
});

test('R26, R35: coincidencia exacta de opciones, identificación y archivo de proyecto', async tc => {
  const { cli, root } = await setup(tc, { [file]: JSON.stringify(value), '.chalc.json': '{}', '.chalc/gate.json': '{' });
  for (const target of ['{', '{"target":true}', '{"target":"unknown"}']) {
    await writeFile(join(root, '.chalc.json'), target);
    assert.deepEqual(await cli('queries','report'), [1, t.proposalErrors['env-error']]);
  }
  await writeFile(join(root, '.chalc.json'), '{"target":"claude"}');
  assert.deepEqual(await cli('queries','report'), [0,t.planHeader('claude'),t.queriesPlan(report),t.planCost(t.costUnknown),t.planConfirm]);
  const usage = [1,t.usage];
  for (const flag of ['--ai','--run','--iterations','--queries']) assert.deepEqual(await cli('queries',report,flag,'1'),usage);
  for (const cmd of [['author','--yes'], ['optimize',report,'--yes'], ['relevance','--include'], ['accept', report,'1','--x','a'],
    ['apply',report,'1','--yes','--yes'], ['improve',report,'--ai','--run','1'], ['run',file,'--candidate','51']]) {
    assert.deepEqual(await cli(...cmd),usage);
  }
  for (const bad of ['0','01','-2','1x','x2','2.5','21']) {
    assert.deepEqual(await cli('optimize',report,'--queries',bad),usage);
    assert.deepEqual(await cli('optimize',report,'--queries','1','--iterations',bad),usage);
  }
});

test('R11, R12: la sesión conserva el tipo del objetivo, con o sin prefijo', async tc => {
  const { root, cli } = await setup(tc, {});
  for (const target of [report,'report','otra']) {
    await writeFiles(root, { [file]: JSON.stringify({ ...value, target }) });
    const dir = await tempDir(tc);
    assert.deepEqual(await cli('session','prepare','--out',dir,file), [0,t.sessionPrepared(1,dir)]);
    const result = await cli('session','score','--dir',dir,file);
    const saved = (await readPastRuns(root)).find(r => result[1].includes(r.id));
    assert.deepEqual(saved.target, target === 'otra' ? { kind: '', id: target } : { kind: 'skill', id: 'report' });
    assert.deepEqual(result,[0,t.sessionScored(saved.id,1)]);
  }
});

test('R27, R35: colisiones, selección persistente, rutas enlazadas y directorio de resultados inválido', async tc => {
  const { root, cli } = await setup(tc, { '.claude/agents/report.md': 'A', 'evals/skill.report/task.eval.json': JSON.stringify(value) });
  const listing = JSON.parse((await cli('inventory','--json'))[1]);
  assert.equal(listing.overrides.status,'none');
  assert.deepEqual(listing.items.find(i => i.kind === 'skill').evals,['evals/skill.report/task.eval.json']);
  assert.deepEqual(await cli('relevance','--exclude','report'),[1,t.ambiguousItem('report',['agent:report', report])]);
  assert.equal((await cli('new',report))[1], t.draftWritten('evals/skill.report/typical.eval.yaml'));
  await writeFile(join(root,'evals/relevance.json'),'{');
  assert.equal((await cli('inventory'))[1],t.relevanceIgnored);
  assert.deepEqual(await cli('relevance','--include',report),[1,t.relevanceInvalid]);
  const unsafe = await setup(tc, { '.chalc/evals-out': 'x' });
  await symlink(await tempDir(tc), join(unsafe.root,'evals'),'junction');
  assert.deepEqual(await unsafe.cli('new',report),[1,t.draftUnsafe]);
  assert.deepEqual(await unsafe.cli('relevance','--exclude',report),[1,t.relevanceUnsafe]);
  assert.equal((await unsafe.cli('inventory'))[1], t.relevanceUnsafe);
  assert.deepEqual(await unsafe.cli('improve',report),[1,t.candidateUnsafe]);
  const result = await unsafe.cli('score','dato-inventado','--dir','.');
  assert.equal(result[0],1);
  assert.equal(result.at(-1),t.resultsUnsafe);
  assert.equal(await readFile(join(unsafe.root,'.chalc/evals-out'),'utf8'),'x');
});
