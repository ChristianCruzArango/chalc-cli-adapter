// Spec 044, R33 y R35. Las entradas y la respuesta del editor no son de confianza.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { proposeImprovement } from '../catalog/evals/lib/improver.mjs';
import { candidateDiff } from '../catalog/evals/lib/candidates.mjs';

const path = '.claude/skills/carta/SKILL.md';
const item = { kind: 'skill', id: 'carta', paths: [path] };
const runId = '20261222-120000-abcxyz';
const run = { id: runId, status: 'done', trials: [
  { outcome: 'pass', output: 'ignorada' },
  { case: 'c1', variant: 'with', outcome: 'fail', output: 'intento', trajectory: { tools: ['Read'] },
    results: [{ id: 'x', status: 'fail', text: 'falta', detail: 'prueba' }, { status: 'pass', detail: 'ignorada' }] }
] };
const explanation = { rationale: 'por qué', changes: ['precisión'] };
const runPath = '.chalc/evals-out/runs/' + runId + '.json';

async function setup(t) {
  const root = await tempDir(t);
  await writeFiles(root, { [path]: 'antes', 'secret.txt': 'secreto', [runPath]: JSON.stringify(run) });
  const script = join(await tempDir(t), 'fake.cjs');
  await writeFile(script, `
    const fs = require('node:fs');
    if (fs.existsSync('secret.txt') || fs.existsSync('.chalc')) process.exit(1);
    const input = fs.readFileSync(0, 'utf8');
    fs.writeFileSync(${JSON.stringify(path)}, 'nuevo');
    fs.writeFileSync('.claude/skills/carta/nota', input);
  `);
  const assistant = { command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }),
    parse: () => ({ output: JSON.stringify(explanation), costUsd: 0.12 }) };
  return { root, item, runId, assistant, lang: 'es', yes: true };
}

test('R33: conserva la explicación fuera del árbol y envía solo fallos, con citas, herramientas y variante', async t => {
  const opts = await setup(t);
  const res = await proposeImprovement(opts);
  assert.deepEqual(res, { ok: true, n: 1, changed: 2, ...explanation });
  const dir = join(opts.root, '.chalc/evals-out/candidates/skill.carta/1');
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'rationale.json'))), { ...explanation, runId, costUsd: 0.12 });
  const input = await readFile(join(dir, '.claude/skills/carta/nota'), 'utf8');
  for (const s of ['<target>skill:carta</target>', 'Spanish', 'antes', '"case":"c1"', 'with', '"id":"x"', 'falta', 'prueba', 'intento', 'Read']) assert.ok(input.includes(s), s);
  assert.ok(!input.includes('ignorada'));
});

test('R33 y R35: sin aprobación estricta, corrida válida y explicación acotada no vuelve nada', async t => {
  const opts = await setup(t);
  const runWith = o => proposeImprovement({ ...opts, ...o });
  assert.equal((await runWith({ yes: 1 })).reason, 'needs-approval');
  for (const bad of [{ status: 'running' }, { trials: 1 }, { id: 'otro' }]) {
    await writeFile(join(opts.root, runPath), JSON.stringify({ ...run, ...bad }));
    assert.equal((await runWith({})).reason, 'no-run');
  }
  await writeFile(join(opts.root, runPath), JSON.stringify(run));
  assert.equal((await runWith({ assistant: null })).reason, 'env-error');
  for (const invalid of [{ rationale: ' ' }, { changes: 'x' }, { changes: [true] }, { changes: ['x'.repeat(4001)] }]) {
    opts.assistant.parse = () => ({ output: JSON.stringify({ ...explanation, ...invalid }) });
    const result = await runWith({});
    assert.equal(result.reason, 'unparseable');
    assert.deepEqual(await candidateDiff(opts.root, item, 2), []);
  }
  assert.equal((await runWith({})).reason, 'limit');
});
