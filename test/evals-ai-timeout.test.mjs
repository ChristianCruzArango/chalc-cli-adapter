// Spec 044, R16, R27, R29–R35a. Se mide el plazo que recibe el temporizador del proceso real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { client } from './helpers/evals-client.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { executeAI, progressOf } from '../catalog/evals/lib/aiplan.mjs';
import { proposeEvals } from '../catalog/evals/lib/author.mjs';
import { runGrade } from '../catalog/evals/lib/grader.mjs';
import { proposeImprovement } from '../catalog/evals/lib/improver.mjs';
import { runJudge } from '../catalog/evals/lib/judge.mjs';
import { runEval } from '../catalog/evals/lib/runner.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { optimizeDescription, proposeQueries } from '../catalog/evals/lib/triggeropt.mjs';
import { handleEvalsPost } from '../catalog/live/lib/evalsactions.mjs';
import { evalsStateOf, runDetail } from '../catalog/live/lib/evalsstate.mjs';

const item = { kind: 'skill', id: 'notas', paths: ['.claude/skills/notas/SKILL.md'] };
const runId = '20261222-120000-abcxyz';
const queries = Array.from({ length: 16 }, (_, i) => ({ query: 'pedido ' + i, should: i < 8 }));
const expectations = ['Incluye el total'];
const author = ['author', item.id, '--yes'];

async function project(t, language = 'es', script = 'process.exitCode = 1;') {
  const root = await tempDir(t);
  const file = join(await tempDir(t), 'asistente.cjs');
  await writeFile(file, script);
  await writeFiles(root, {
    [item.paths[0]]: '---\nname: notas\ndescription: antes\n---\nFin',
    '.chalc.json': '{"target":"claude"}',
    '.chalc/gate.json': JSON.stringify({ language }),
    '.chalc/evals-out/proposals/skill.notas/queries-1.json': JSON.stringify({ item, queries }),
    [`.chalc/evals-out/runs/${runId}.json`]: JSON.stringify({ id: runId, target: item, status: 'done', trials: [] })
  });
  const events = [];
  const assistant = {
    id: 'claude',
    command() {
      events.push('lanzado');
      return { file: process.execPath, args: [file], stdin: '' };
    },
    parse: () => ({ output: 'respuesta' })
  };
  const cli = args => main({ cwd: root, argv: ['node', 'evals.mjs', ...args], assistant, write: s => events.push(s) });
  return { root, item, assistant, yes: true, runId, queries, expectations, events, cli };
}

// El hijo sigue vivo hasta que el ejecutor lo detenga. La salida de respaldo acota una regresión.
const silent = 'setTimeout(() => process.exit(9), 10000);';
function timers(t, accelerate = false) {
  const original = globalThis.setTimeout;
  const delays = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    delays.push(ms);
    return original(fn, accelerate ? 50 : ms, ...args);
  });
  return delays;
}

for (const [action, run, ms] of [
  ['author', proposeEvals, 600000],
  ['improve-ai', proposeImprovement, 600000],
  ['queries', proposeQueries, 300000],
  ['grader', runGrade, 300000],
  ['activación', optimizeDescription, 180000],
  ['reescritura', opts => optimizeDescription({ ...opts, runQuery: async () => false }), 300000],
  ['judge', runJudge, 60000]
]) {
  test(`R16, R30–R35a: ${action} respeta su plazo y el explícito`, async t => {
    const opts = await project(t);
    const delays = timers(t);
    for (const options of [opts, { ...opts, timeoutMs: 17000 }]) {
      const result = await run(options);
      assert.deepEqual(delays.splice(0), [options.timeoutMs ?? ms]);
      assert.equal(action === 'judge' ? result.status : result.reason, 'env-error');
      assert.equal(result.detail, 'exit 1');
    }
  });
}

test('R16, R31, R35a: el plazo del caso no sustituye al del juez ni al de las expectativas', async t => {
  const opts = await project(t, 'es', 'process.exitCode = 0;');
  let calls = 0;
  opts.assistant.parse = () => ++calls === 1 ? { output: 'texto' } : { faults: ['not-logged-in'] };
  const checks = [{ id: 'j', kind: 'judge', scoring: 'binary' }];
  const value = { timeout: 27, cases: [{ name: 'uno', prompt: 'Resume', expectations, checks }] };
  const delays = timers(t);
  const { id } = await runEval({ ...opts, evalFile: 'caso', value });
  assert.deepEqual(delays, [27000, 60000, 300000]);
  const run = await readRun(opts.root, id);
  assert.deepEqual(run.trials[0].results.map(r => [r.status, r.detail]), Array(2).fill(['env-error', 'not-logged-in']));
});

test('R30, R35a: un plazo explícito agotado conserva el motivo y no publica casos', async t => {
  const opts = await project(t, 'es', silent);
  const keepAlive = setInterval(() => {}, 1000);
  try {
    const result = await proposeEvals({ ...opts, timeoutMs: 50 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'env-error');
    assert.equal(result.detail, 'judge-timeout');
    assert.equal(existsSync(join(opts.root, '.chalc', 'evals-out', 'proposals', 'skill.notas', '1.json')), false);
  } finally { clearInterval(keepAlive); }
});

for (const lang of ['es', 'en']) {
  const es = lang === 'es';
  const notice = es ? 'Pidiendo a la IA… puede tardar hasta 10 min.' : 'Asking the AI… this may take up to 10 min.';
  const timeout = es ? 'La IA no respondió en 10 min. No se guardó nada; vuelve a intentarlo.'
    : 'The AI did not respond within 10 min. Nothing was saved. Try again.';

  test(`R27, R29, R30, R35a: spawnRun usa el CLI y muestra el plazo real en ambos canales (${lang})`, async t => {
    const { root, events, cli } = await project(t, lang, silent);
    assert.equal(await cli(author.slice(0, 2)), 0);
    assert.ok(!events.includes(notice) && !events.includes('lanzado'));
    events.length = 0;
    const token = 'a'.repeat(64);
    const req = Readable.from([Buffer.from(JSON.stringify({ id: item.id, confirm: true }))]);
    req.headers = { host: 'localhost:1234', origin: 'http://localhost:1234', 'content-type': 'application/json', 'x-chalc-token': token };
    const delays = timers(t, true);
    const spawnRun = async args => { assert.equal(await cli(args), 1); };
    const response = await handleEvalsPost(req, 'author', { root, port: 1234, token, spawnRun });
    assert.equal(response.status, 202);
    assert.deepEqual(events, [notice, 'lanzado', timeout]);
    assert.deepEqual(delays, [600000]);
    const evals = await evalsStateOf(root);
    const { ai } = evals.relevant.find(row => row.id === item.id);
    assert.deepEqual([ai.status, ai.reason, ai.detail], ['failed', 'env-error', 'judge-timeout']);
    assert.ok(client(lang, { evals }).text().includes(timeout));
  });

  test(`R27, R30, R35a: cancelación y motivo saneado en terminal y tablero (${lang})`, async t => {
    const { root, cli, events, assistant } = await project(t, lang);
    const generic = es ? 'Falló el asistente. Comprueba la instalación y la sesión del asistente equipado.'
      : 'Assistant failed. Check the equipped assistant’s installation and sign-in.';
    for (const [detail, message] of [
      ['cancelled', es ? 'Solicitud a la IA cancelada.' : 'AI request cancelled.'],
      ['fallo\x1b[31m\n\u202e', generic + ' (fallo\\x1b[31m\\x0a\\u202e)']
    ]) {
      assistant.parse = () => ({ faults: [detail] });
      events.length = 0;
      assert.equal(await cli(author), 1);
      assert.deepEqual(events, [notice, 'lanzado', message]);
      assert.equal((await progressOf(root, item, 'author')).detail, detail);
      const ui = client(lang, { evals: await evalsStateOf(root) });
      assert.ok(ui.text().includes(message));
    }
  });
}

test('R34, R35a: al optimizar se informa del plazo de la llamada que falló', async t => {
  const opts = await project(t, 'es', silent);
  timers(t, true);
  assert.equal(await opts.cli(['optimize', item.id, '--queries', '1', '--yes']), 1);
  assert.match(opts.events[0], /3 min/);
  assert.match(opts.events.at(-1), /La IA no respondió en 3 min\./);
  const result = await executeAI('optimize', { ...opts, runQuery: async () => false });
  assert.equal(result.detail, 'judge-timeout');
  const ui = client('es', { evals: await evalsStateOf(opts.root) });
  assert.match(ui.text(), /La IA no respondió en 5 min\./);
  const cancelled = await optimizeDescription({ ...opts, signal: AbortSignal.abort() });
  assert.equal(cancelled.detail, 'cancelled');
});

test('R31, R35a: run --yes avisa antes de calificar y explica el fallo en la terminal y la corrida', async t => {
  const { root, assistant, events, cli } = await project(t, 'es', 'process.exitCode = 0;');
  const file = 'evals/notas/caso.eval.json';
  const cases = [{ name: 'uno', prompt: 'Resume', expectations, checks: [] }];
  await writeFiles(root, { [file]: JSON.stringify({ name: 'caso', type: 'capability', target: 'skill:notas', cases }) });
  let calls = 0;
  assistant.parse = () => ++calls === 1 ? { output: 'texto' } : { faults: ['judge-timeout'] };
  assert.equal(await cli(['run', file, '--yes']), 0);
  const message = 'La IA no respondió en 5 min.';
  assert.deepEqual(events.slice(0, 3), ['lanzado', 'Pidiendo a la IA… puede tardar hasta 5 min.', 'lanzado']);
  assert.ok(events[3].includes(message));
  const evals = await evalsStateOf(root);
  const summary = evals.runs.find(r => r.evalFile === file);
  const data = await runDetail(root, summary.id);
  assert.equal(data.trials[0].results[0].detail, 'judge-timeout');
  const ui = client('es', { evals }, () => ({ data }));
  assert.ok(ui.text().includes(message));
  await ui.click('Detalle');
  assert.ok(ui.text().includes(message));
  assert.ok(!ui.text().includes('judge-timeout'));
});
