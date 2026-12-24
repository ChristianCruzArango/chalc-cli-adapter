// Spec 044, T19–T20. Pruebas del tablero sin servidores de red ni asistentes reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Server } from 'node:http';
import { createLiveServer } from '../catalog/live/server.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { client } from './helpers/evals-client.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { evalsStateOf, runDetail } from '../catalog/live/lib/evalsstate.mjs';
import { pageHtml, LABELS } from '../catalog/live/lib/page.mjs';
import { defaultSpawnRun, handleEvalsPost, isValidToken, readJsonBody } from '../catalog/live/lib/evalsactions.mjs';
import { judgeMetrics } from '../catalog/evals/lib/labels.mjs';

const file = 'evals/report/task.eval.json';
const original = '.claude/skills/report/SKILL.md';
const target = { kind: 'skill', id: 'report' };
const spec = {
  name: 'Test', type: 'capability', target: 'skill:report', trials: 2, baseline: true,
  cases: [{ name: 'A', prompt: 'Texto', checks: [{ id: 'ok', kind: 'diff-empty' }] }]
};
const runDir = '.chalc/evals-out/runs';
const runId = '20261218-000000-abc123';
const run = {
  id: runId, target, evalFile: file, assistant: 'codex', status: 'done',
  progress: { done: 2, total: 2 }, passRate: 0, startedAt: '2026-12-18T00:00:00Z', finishedAt: '2026-12-18T00:01:00Z'
};
async function project(t, extra = {}) {
  const root = await tempDir(t, 'chalc-live7-');
  await writeFiles(root, {
    '.chalc.json': '{"target":"codex"}',
    [original]: '---\nname: My report\n---\nTexto', [file]: JSON.stringify(spec), ...extra
  });
  return root;
}

test('R22: el resumen ordena por inicio y desempata por id, omite detalle y archivos con identidad falsa', async (t) => {
  const other = '20261218-000000-abc124';
  const newer = '20261218-000001-abc125';
  const next = { ...run, id: newer, status: 'running', passRate: null, finishedAt: null, candidate: 3,
    progress: { done: 0, total: 2 }, startedAt: '2026-12-18T00:00:01Z' };
  const root = await project(t, {
    [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, trials: [{ output: 'secret' }] }),
    [runDir + '/' + other + '.json']: JSON.stringify({ ...run, id: other }),
    [runDir + '/' + newer + '.json']: JSON.stringify(next),
    [runDir + '/20261219-000001-abc123.json']: JSON.stringify({ ...run, id: 'mismatch' }),
    [runDir + '/bad.json']: JSON.stringify(run),
    [runDir + '/20261219-000002-abc123.json']: '{',
    'CLAUDE.md': '<!-- chalc:start -->x<!-- chalc:end -->'
  });
  const state = await evalsStateOf(root);
  assert.deepEqual(state.runs, [next, { ...run, id: other }, run]);
  assert.deepEqual(state.relevant, [{ ...target, name: 'My report', evals: 1, evalFiles: [file],
    evalInfo: { [file]: { label: 'Test', cases: 1, trials: 2, baseline: true, checks: [{ kind: 'diff-empty' }] } },
    // R48: sin `split` la eval cuenta como de prueba; aún no hay etiquetas del juez.
    sets: { train: 0, test: 1, labels: 0, partitioned: false, files: { [file]: { split: 'test', references: 0 } },
      judge: judgeMetrics([]) },
    candidates: [], lastRun: next }]);
  assert.deepEqual(state.generic, [{ kind: 'instructions', id: 'CLAUDE.md', name: 'CLAUDE.md', reason: 'instructions-managed' }]);
});

test('R22: de 51 corridas solo viajan las últimas 50, en orden cronológico incluso con husos distintos', async (t) => {
  const rows = {};
  for (let i = 0; i < 51; i++) {
    const id = '20261218-0000' + String(i).padStart(2, '0') + '-00x0yz';
    const startedAt = i === 50 ? '2026-12-17T23:59:59-02:00' : new Date(Date.UTC(2026, 11, 18, 0, 0, i)).toISOString();
    rows[runDir + '/' + id + '.json'] = JSON.stringify({ ...run, id, startedAt });
  }
  const { runs } = await evalsStateOf(await project(t, rows));
  assert.equal(runs.length, 50);
  assert.equal(runs[0].id, '20261218-000050-00x0yz');
  assert.equal(runs.at(-1).id, '20261218-000001-00x0yz');
});

test('R22, R4d: evals y últimas corridas se atribuyen por tipo y se respetan las exclusiones', async (t) => {
  const root = await project(t, {
    '.claude/agents/report.md': 'A', 'evals/agent.report/a.eval.yaml': 'x',
    'evals/skill.report/s.eval.json': 'x', 'evals/relevance.json': '{"exclude":["agent:report"]}',
    [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, target: { id: 'report' } })
  });
  const state = await evalsStateOf(root);
  assert.deepEqual(state.generic, [{ id: 'report', name: 'report', kind: 'agent', reason: 'override-exclude' }]);
  assert.deepEqual(state.relevant, [{ ...target, name: 'My report', evals: 1, evalFiles: ['evals/skill.report/s.eval.json'], candidates: [], lastRun: null }]);
  const unique = await project(t, { [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, target: { id: 'report' } }) });
  assert.deepEqual((await evalsStateOf(unique)).relevant[0].lastRun, { ...run, target: { id: 'report', kind: '' } });
  assert.deepEqual(await evalsStateOf(await tempDir(t)), { runs: [], relevant: [], generic: [] });
});

test('R22: una carpeta intermedia enlazada no aporta corridas ni resultados al tablero', async (t) => {
  const root = await project(t, { ['store/runs/' + runId + '.json']: JSON.stringify(run), '.chalc/file': '' });
  await symlink(join(root, 'store'), join(root, '.chalc', 'evals-out'), 'junction');
  const state = await evalsStateOf(root);
  assert.deepEqual(state.runs, []);
  assert.equal(state.relevant[0].lastRun, null);
});

test('R22: último resultado antiguo, múltiples archivos, sin datos ni campos arbitrarios de una corrida dañada', async (t) => {
  const entry = { target, finishedAt: run.finishedAt, passRate: 1 };
  const root = await project(t, {
    'evals/report/z.eval.yaml': 'a', '.claude/agents/other.md': 'A',
    [runDir + '/a.json']: JSON.stringify(entry), [runDir + '/b.json']: JSON.stringify({ ...entry, passRate: 0 }),
    [runDir + '/' + runId + '.json']: JSON.stringify({ id: runId, evalFile: ['x'], assistant: 4, status: {}, candidate: '1' }),
    [runDir + '/20261218-000000-abc124.json']: JSON.stringify({ id: '20261218-000000-abc124', progress: { done: -1, total: 2.5 } })
  });
  const { relevant, runs } = await evalsStateOf(root);
  assert.deepEqual(relevant[0].evalFiles, []);
  assert.deepEqual(relevant[1].evalFiles, [file, 'evals/report/z.eval.yaml']);
  assert.deepEqual(relevant[1].lastRun, { finishedAt: run.finishedAt, passRate: 1 });
  assert.equal(runs.length, 2);
  for (const r of runs) assert.deepEqual(r, {
    id: r.id, target: { kind: '', id: '' }, progress: { done: 0, total: 0 },
    status: '', startedAt: '', evalFile: '', assistant: '', passRate: null, finishedAt: null
  });
});

const token = '0123456789abcdef'.repeat(4);
const headers = {
  host: '127.0.0.1:4321', origin: 'http://127.0.0.1:4321', 'x-chalc-token': token, 'content-type': 'application/json'
};

function post(root, options = {}) {
  return (action, body, extra = {}) => {
    const req = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
    req.headers = { ...headers, ...extra };
    return handleEvalsPost(req, action, { root, port: 4321, token, lang: () => 'es', spawnRun: assert.fail, ...options });
  };
}
const failure = (error, status = 400) => ({ status, body: { error } });

test('R24: longitud y alfabeto exactos, origen de la misma autoridad y puerto, sin acciones heredadas', async (t) => {
  assert.equal(isValidToken(token, token), true);
  for (const bad of [undefined, [token], token.slice(1), token + '0', '0'.repeat(64), 'z'.repeat(64), token.toUpperCase()]) {
    assert.equal(isValidToken(bad, token), false);
    assert.equal(isValidToken(token, bad), false);
  }
  for (const invalid of ['z'.repeat(64), token.slice(1), token + 'a', token.toUpperCase()]) {
    assert.equal(isValidToken(invalid, invalid), false);
  }
  const send = post(await tempDir(t));
  for (const extra of [
    { host: 'evil:4321', origin: 'http://evil:4321' }, { host: 'localhost:4321' },
    { host: '127.0.0.1:4322', origin: 'http://127.0.0.1:4322' }, { origin: undefined },
    { origin: 'https://127.0.0.1:4321' }, { origin: headers.origin + '/' },
    { 'x-chalc-token': undefined }, { 'x-chalc-token': token.slice(1) }, { 'x-chalc-token': 'a'.repeat(64) }
  ]) assert.deepEqual(await send('lint', {}, extra), failure('forbidden', 403));
  for (const action of ['constructor', '__proto__', 'toString', 'lint/', 'unknown']) {
    assert.deepEqual(await send(action, {}), failure('not-found', 404));
  }
  const local = { host: 'localhost:4321', origin: 'http://localhost:4321' };
  assert.deepEqual(await send('lint', {}, local), { status: 200, body: { ok: true, files: 0, errors: [] } });
  assert.deepEqual(await send('lint', {}, { 'content-type': 'text/plain' }), failure('invalid-json'));
});

test('R24: 64 KiB exactos en varios trozos, UTF-8 estricto, sin destruir la conexión antes del 413', async (t) => {
  const send = post(await tempDir(t));
  const valid = JSON.stringify({ pad: 'á'.repeat(32763) });
  assert.equal(Buffer.byteLength(valid), 65536);
  assert.equal((await send('lint', valid)).status, 200);
  assert.deepEqual(await send('lint', valid + ' '), failure('payload-too-large', 413));
  const stream = (...chunks) => Readable.from(chunks.map((c) => Buffer.from(c)));
  assert.deepEqual(await readJsonBody(stream('{"a":', '2}'), 7), { ok: true, body: { a: 2 } });
  assert.deepEqual(await readJsonBody(stream('{"a":', '2}'), 6), { ok: false, status: 413, error: 'payload-too-large' });
  const large = stream(Buffer.alloc(1024 * 1024 + 1));
  let destroyed = false;
  const destroy = large.destroy.bind(large);
  large.destroy = (...args) => { destroyed = true; return destroy(...args); };
  const reading = readJsonBody(large);
  large.on('data', () => assert.equal(destroyed, false));
  assert.equal((await reading).status, 413);
  for (const body of ['{', 'null', '42', 'false', '[]', '{"__proto__":0}', '{"nested":{"constructor":1}}',
    '{"a":' + '['.repeat(1000) + ']'.repeat(1000) + '}']) {
    assert.deepEqual(await send('lint', body), failure('invalid-json'));
  }
  const invalid = { ok: false, status: 400, error: 'invalid-json' };
  assert.deepEqual(await readJsonBody(stream('{"a":"', [0xff], '"}')), invalid);
  const failed = stream();
  const pending = readJsonBody(failed);
  failed.destroy(new Error('interrumpido'));
  assert.deepEqual(await pending, invalid);
});

test('R23: relevancia, alias, colisiones y borradores localizados sin sobrescribir', async (t) => {
  const root = await project(t, { 'evals/relevance.json': '{"include":["report"]}' });
  const send = post(root);
  for (const [id, action, code] of [['report', 'delete', 'invalid-action'], [3, 'include', 'invalid-id'],
    [' ', 'include', 'invalid-id'], ['missing', 'exclude', 'unknown-item']]) {
    assert.deepEqual(await send('relevance', { id, action }), failure(code));
  }
  const id = 'skill:report';
  const action = 'exclude';
  const overrides = { include: [], exclude: [id] };
  assert.deepEqual(await send('relevance', { id: 'report', action }), { status: 200, body: { ok: true, id, action, overrides } });
  assert.deepEqual(JSON.parse(await readFile(join(root, 'evals', 'relevance.json'))), overrides);
  assert.deepEqual(await send('draft', { id }), failure('not-relevant'));
  assert.deepEqual(await send('draft', { id: 'missing' }), failure('unknown-item'));
  const include = await send('relevance', { id, action: 'include' });
  assert.deepEqual(include.body.overrides, { include: [id], exclude: [] });
  const paths = ['evals/report/typical.eval.yaml', 'evals/report/trigger.eval.yaml'];
  assert.deepEqual(await send('draft', { id }), { status: 200, body: { ok: true, written: paths, kept: [] } });
  assert.deepEqual((await send('draft', { id })).body, { ok: true, written: [], kept: paths });
  assert.match(await readFile(join(root, paths[1]), 'utf8'), /Activación/);
  await writeFiles(root, { '.claude/agents/report.md': 'A', 'evals/relevance.json': '{"include":["report"]}' });
  assert.deepEqual(await send('draft', { id: 'report' }), failure('ambiguous-item'));
  assert.deepEqual((await send('relevance', { id: 'agent:report', action })).body.overrides, { include: ['report'], exclude: ['agent:report'] });
  const english = await post(root, { lang: () => 'en' })('draft', { id });
  assert.match(await readFile(join(root, 'evals', 'skill.report', 'trigger.eval.yaml'), 'utf8'), /Trigger/);
  assert.equal(english.status, 200);
  await writeFiles(root, { 'evals/relevance.json': '{' });
  assert.deepEqual(await send('relevance', { id, action }), failure('invalid'));
});

test('R23: ni borradores por un enlace intermedio ni lanzador en una carpeta enlazada', async (t) => {
  const root = await project(t, { '.claude/commands/ns/demo.md': 'A', 'store/demo/file': '', 'store/evals.mjs': '' });
  await symlink(join(root, 'store'), join(root, 'evals', 'ns'), 'junction');
  await symlink(join(root, 'store'), join(root, '.chalc'), 'junction');
  assert.deepEqual(await post(root)('draft', { id: 'command:ns/demo' }), failure('unsafe'));
  assert.deepEqual(await defaultSpawnRun(['run', file, '--yes'], root), { ok: false, error: 'missing-cli' });
});

test('R23: lint por archivo y global, validación de la ruta, sintaxis y objetivo antes de plan y ejecución', async (t) => {
  const broken = 'evals/report/broken.eval.json';
  const invalid = 'evals/report/invalid.eval.json';
  const missing = 'evals/report/missing.eval.json';
  const root = await project(t, { [broken]: '{', [invalid]: JSON.stringify({ ...spec, trials: 21 }),
    [missing]: JSON.stringify({ ...spec, target: 'skill:absent' }) });
  const send = post(root);
  const errors = [{ file: broken, code: 'invalid-json' }, { file: invalid, field: 'trials', code: 'invalid-value' }];
  assert.deepEqual(await send('lint', {}), { status: 200, body: { ok: false, files: 4, errors } });
  assert.deepEqual(await send('lint', { file }), { status: 200, body: { ok: true, files: 1, errors: [] } });
  for (const action of ['lint', 'plan', 'run']) {
    for (const path of [true, '', 'other', '../x', 'evals/report/../report/task.eval.json']) {
      const res = await send(action, { file: path, confirm: true });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'invalid-file');
    }
  }
  for (const action of ['plan', 'run']) {
    for (const error of errors) {
      assert.deepEqual(await send(action, { file: error.file, confirm: true }),
        { status: 400, body: { error: 'invalid-eval', errors: [error] } });
    }
    assert.deepEqual(await send(action, { file: missing, confirm: true }), failure('unknown-item'));
  }
});

test('R12, R23: resumen completo, confirmación estricta y un argv sin shell para la misma eval', async (t) => {
  const judged = { ...spec, cases: [{ ...spec.cases[0], checks: [{ id: 'j', kind: 'judge', scoring: 'binary' }] }] };
  const root = await project(t, {
    [file]: JSON.stringify(judged),
    [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, trials: [{ trajectory: { costUsd: 0.25 } }] })
  });
  const spawned = [];
  const send = post(root, { spawnRun: (...args) => { spawned.push(args); } });
  const model = 'a/B-2.0_x:y';
  const plan = await send('plan', { file, model });
  assert.equal(plan.status, 200);
  // R50–R52 (brief 43): el plan añade con qué se puede hacer; el resto del resumen no cambia.
  const { revision, tools, ...summary } = plan.body;
  assert.deepEqual([tools.runs, tools.assistant, tools.usesProvider], [true, 'codex', false]);
  assert.deepEqual(summary, { file, evals: 1, assistant: 'codex', model, cases: 1, trials: 2, runs: 4,
    withBaseline: true, judge: true, judgeRuns: 4, costEstimate: 1, hooksWarning: true });
  assert.match(revision, /^[a-f0-9]{64}$/);
  for (const confirm of [1, 'true', false, null, undefined]) {
    assert.deepEqual(await send('run', { file, confirm }), failure('needs-approval'));
  }
  for (const bad of ['--yes', 'a b', 'x;echo', 'a'.repeat(121), 3]) {
    assert.deepEqual(await send('run', { file, model: bad, confirm: true }), failure('invalid-model'));
  }
  assert.deepEqual(spawned, []);
  assert.deepEqual(await send('run', { file, model, revision, confirm: true }), { status: 202, body: { ok: true, file } });
  assert.equal((await send('run', { file, confirm: true })).status, 202);
  assert.deepEqual(spawned, [[['run', file, '--yes', '--model', model], root], [['run', file, '--yes'], root]]);
  await writeFiles(root, { [file]: JSON.stringify(spec) });
  assert.deepEqual(await send('run', { file, model, revision, confirm: true }), failure('stale-preview', 409));
  assert.equal(spawned.length, 2);
  assert.deepEqual(await post(root, { spawnRun: () => ({ ok: false, error: 'missing-cli' }) })('run', { file, confirm: true }), failure('missing-cli'));
  assert.deepEqual(await defaultSpawnRun([], root), { ok: false, error: 'missing-cli' });
});

test('R23, R13: cancel valida el id, el registro y la marca, sin tocar otro destino', async (t) => {
  const root = await project(t, { [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, status: 'running' }) });
  const send = post(root);
  for (const id of ['../x', runId + '/', runId.toUpperCase(), null]) {
    assert.deepEqual(await send('cancel', { runId: id }), failure('invalid-run-id'));
  }
  assert.deepEqual(await send('cancel', { runId: '20261218-000000-abc124' }), failure('not-found', 404));
  assert.deepEqual(await send('cancel', { runId }), { status: 200, body: { ok: true, runId } });
  assert.equal(await readFile(join(root, runDir, runId + '.cancel'), 'utf8'), '');
  const blocked = await project(t, { [runDir + '/' + runId + '.json']: JSON.stringify(run), [runDir + '/' + runId + '.cancel/x']: '' });
  assert.deepEqual(await post(blocked)('cancel', { runId }), failure('unsafe'));
});

test('R20, R21, R23: candidato de inventario, diff exacto antes de aplicar y rechazo de una vista obsoleta', async (t) => {
  const root = await project(t);
  const id = 'skill:report';
  const send = post(root);
  for (const action of ['improve', 'apply']) assert.deepEqual(await send(action, { id: 'unknown' }), failure('unknown-item'));
  for (const n of [0, 1.5, '1', 6]) assert.deepEqual(await send('apply', { id, n }), failure('invalid-candidate'));
  const dir = '.chalc/evals-out/candidates/skill.report/1';
  assert.deepEqual(await send('improve', { id }), { status: 200, body: { ok: true, n: 1, id, dir } });
  const path = join(root, original);
  const before = await readFile(path, 'utf8');
  const change = async (text) => writeFiles(root, { [dir + '/' + original]: before + text });
  await change(' 1');
  const apply = (confirm, revision) => send('apply', { id, n: 1, confirm, revision });
  const preview = await apply('true');
  assert.equal(preview.status, 400);
  assert.equal(preview.body.error, 'needs-approval');
  assert.deepEqual(preview.body.diff, [{ path: original, status: 'modified', diff: '-Texto\n+Texto 1' }]);
  assert.match(preview.body.revision, /^[a-f0-9]{64}$/);
  await change(' 2');
  assert.deepEqual(await apply(true, preview.body.revision), failure('stale-preview', 409));
  assert.equal(await readFile(path, 'utf8'), before);
  assert.deepEqual(await apply(true, (await apply(false)).body.revision), { status: 200, body: { ok: true, id, n: 1, applied: [original] } });
  assert.equal(await readFile(path, 'utf8'), before + ' 2');
  for (let n = 2; n <= 5; n++) assert.equal((await send('improve', { id })).body.n, n);
  assert.deepEqual(await send('improve', { id }), failure('limit'));
});

test('R23: plan y ejecución de candidato usan el mismo número y exigen un asistente equipado', async (t) => {
  const root = await project(t);
  const calls = [];
  const send = post(root, { spawnRun: (args) => { calls.push(args); } });
  for (const candidate of [0, 6, '1', true]) assert.deepEqual(await send('plan', { file, candidate }), failure('invalid-candidate'));
  const candidate = 1;
  assert.deepEqual(await send('plan', { file, candidate }), failure('unsafe'));
  await send('improve', { id: 'report' });
  const { body } = await send('plan', { file, candidate });
  assert.equal(body.candidate, 1);
  assert.equal(body.costEstimate, null);
  assert.equal(body.model, null);
  assert.equal((await send('run', { file, candidate, revision: body.revision, confirm: true })).status, 202);
  assert.deepEqual(calls, [['run', file, '--yes', '--candidate', '1']]);
  for (const config of ['{', '{"target":"__proto__"}', '{"target":false}']) {
    await writeFiles(root, { '.chalc.json': config });
    assert.deepEqual(await send('plan', { file }), failure('no-assistant'));
  }
});

const evil = '<img src=x onerror=alert(1)>';
// R41: la tarjeta y la tabla leen lo cumplido de `criteria` (expectativas o comprobaciones), no de `passRate`.
const met = (passed, total, basePassed = 0, baseTotal = 0) => ({ source: 'checks',
  with: { passed, total }, without: { passed: basePassed, total: baseTotal } });
// R41: las aprobaciones viven en una ventana modal; «Cancelar» la cierra sin efectos.
const dialog = (ui) => ui.nodes().find((n) => n.attributes?.role === 'dialog');
const dismiss = (ui, lang = 'es') => {
  const button = ui.nodes(dialog(ui)).find((n) => n.tag === 'button' && n.textContent === LABELS[lang].evals.dismiss);
  assert.ok(button, 'la ventana modal se puede cerrar');
  return button.click();
};
const view = { evals: {
  relevant: [{ ...target, name: evil, evalFiles: [file], evals: 1, candidates: [2], lastRun: { passRate: 0.5, criteria: met(1, 2) } }],
  generic: [{ id: 'g', kind: 'command', reason: 'override-exclude' }],
  runs: [{ ...run, status: 'running', progress: { done: 1, total: 2 } }]
} };

test('R22, R27: detalle sincronizado con respuesta, trayectoria, tokens, diferencias y textos bilingües', async () => {
  for (const lang of ['es', 'en']) {
    const labels = LABELS[lang].evals;
    const detail = { ...view.evals.runs[0], trials: [{
      case: 'A', variant: 'with', outcome: 'pass', attempt: 1, output: evil,
      results: [{ kind: 'diff-empty', id: 'clean', status: 'pass' }],
      trajectory: { tools: ['read'], skills: ['report'], turns: 3, usage: { input: 123, output: 456 }, costUsd: 0.01 }
    }] };
    let current = detail;
    const ui = client(lang, view, () => ({ data: current }));
    assert.ok(ui.text().includes(evil));
    assert.match(ui.text(), /1\/2/);
    assert.match(ui.text(), /50 ?%/);
    assert.ok(ui.button(labels.cancel));
    await ui.click(labels.detail);
    assert.deepEqual(ui.calls, [['/evals/run/' + runId + '.json', undefined]]);
    // R41: el id de una comprobación no se enseña, ni siquiera como título.
    assert.equal(matching(ui, 'eval-check')[0].title, undefined);
    assert.doesNotMatch(ui.text(), /clean/);
    for (const text of [labels.output, LABELS[lang].evalPass['diff-empty'], 'read', labels.trajectory, '123', '456', '0.0100']) assert.ok(ui.text().includes(text), text);
    assert.ok(!ui.text().includes('override-exclude'));
    current = { ...detail, ...run, comparison: { before: 0.25, after: 0.75, delta: 0.5 } };
    await ui.render({ evals: { ...view.evals, runs: [run] } });
    assert.equal(ui.calls.length, 2);
    assert.match(ui.text(), /25 ?%.*75 ?%.*50/);
    await ui.click(labels.close);
    assert.equal(ui.text().includes('456'), false);
    assert.equal(ui.button(labels.cancel), undefined);
  }
});

test('R12, R21, R23: el cliente presenta el plan o diff antes de enviar confirmación, y permite cerrar sin efectos', async () => {
  const l = LABELS.es.evals;
  const summary = { file, cases: 2, trials: 4, runs: 8, evals: 1, assistant: 'codex', model: 'model-x',
    judgeRuns: 4, costEstimate: null, withBaseline: true, revision: 'p' };
  const diff = [{ path: original, status: 'modified', diff: '+' + evil }];
  const ui = client('es', view, (url, body) => {
    if (url === '/evals/plan') return { data: summary };
    if (url === '/evals/apply' && !body.confirm) return { status: 400, data: { error: 'needs-approval', diff, revision: 'd' } };
    if (url === '/evals/improve') return { data: { dir: 'candidate-dir', n: 2 } };
    return { data: { ok: true } };
  });
  const button = l.run;
  assert.ok(ui.text().includes('task.eval.json'));
  await ui.click(button);
  const plan = dialog(ui);
  assert.equal(plan.attributes['aria-modal'], 'true');
  for (const text of ['Codex', 'model-x', l.hooksWarning, l.unknown, l.judge, l.trials, l.executions, l.baseline, file]) {
    assert.ok(ui.text(plan).includes(text), text);
  }
  await dismiss(ui);
  assert.equal(dialog(ui), undefined);
  assert.deepEqual(ui.calls, [['/evals/plan', { file }]]);
  await ui.click(button);
  await ui.click(l.confirmRun);
  assert.deepEqual(ui.calls.at(-1), ['/evals/run', { file, revision: 'p', confirm: true }]);
  assert.equal(ui.button(l.confirmRun), undefined);
  await ui.click(l.improve);
  assert.equal(ui.calls.length, 3);
  await ui.click(l.confirmImprove);
  assert.ok(ui.text().includes('candidate-dir'));
  await ui.click(l.apply);
  assert.deepEqual(ui.calls.at(-1), ['/evals/apply', { id: 'skill:report', n: 2 }]);
  assert.ok(ui.text(dialog(ui)).includes('+' + evil));
  assert.ok(ui.text(dialog(ui)).includes(original));
  await ui.click(l.confirmApply);
  assert.deepEqual(ui.calls.at(-1), ['/evals/apply', { id: 'skill:report', n: 2, confirm: true, revision: 'd' }]);
  await ui.click(l.cancel);
  assert.deepEqual(ui.calls.at(-1), ['/evals/cancel', { runId }]);
  await ui.click(l.exclude);
  assert.deepEqual(ui.calls.at(-1), ['/evals/relevance', { id: 'skill:report', action: 'exclude' }]);
  await ui.click(l.include);
  assert.deepEqual(ui.calls.at(-1), ['/evals/relevance', { id: 'command:g', action: 'include' }]);
});

test('R23: el lanzador espera el evento de creación, conserva cwd y argv y no abre shell ni consola', async (t) => {
  const root = await project(t, { '.chalc/evals.mjs': '' });
  const args = ['run', file, '--yes'];
  let call;
  let released = false;
  const launch = (...params) => {
    call = params;
    const child = new EventEmitter();
    child.unref = () => { released = true; };
    queueMicrotask(() => child.emit('spawn'));
    return child;
  };
  assert.deepEqual(await defaultSpawnRun(args, root, launch), { ok: true });
  assert.deepEqual(call, [process.execPath, [join(root, '.chalc', 'evals.mjs'), ...args],
    { cwd: root, detached: true, shell: false, stdio: 'ignore', windowsHide: true }]);
  assert.equal(released, true);
  const fail = () => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('error', new Error('fallo de creación')));
    return child;
  };
  assert.deepEqual(await defaultSpawnRun(args, root, fail), { ok: false, error: 'spawn-failed' });
});

test('R23–R24: tipos JSON y cabeceras duplicadas, truncado de errores y candidatos en ambos extremos', async (t) => {
  const invalid = Object.fromEntries(Array.from({ length: 2001 }, (_, k) => ['x' + k, k]));
  const root = await project(t, { [file]: JSON.stringify(invalid), '.claude/agents/other.md': 'x', 'evals/relevance.json': '{"include":["report"]}' });
  const send = post(root);
  const id = 'report';
  const rel = await send('relevance', { id, action: 'exclude' });
  assert.deepEqual(rel.body.overrides, { include: [], exclude: ['skill:report'] });
  assert.deepEqual(await send('lint', {}, { 'content-type': undefined }), failure('invalid-json'));
  const { body } = await send('lint', {}, { 'content-type': 'Application/JSON ; charset=utf-8' });
  assert.equal(body.errors.length, 2000);
  assert.equal(body.truncated, true);
  assert.equal(body.ok, false);
  assert.equal(body.files, 1);
  const req = Readable.from([Buffer.from('{}')]);
  req.headers = headers;
  req.headersDistinct = { host: [headers.host, 'other'] };
  assert.deepEqual(await handleEvalsPost(req, 'lint', { root, port: 4321, token }), failure('forbidden', 403));
  for (const confirm of [false, true]) assert.deepEqual(await send('apply', { id, n: 5, confirm }), failure('unsafe'));
  await send('improve', { id });
  assert.equal((await send('apply', { id, n: 1, confirm: true })).status, 200);
});

// Se verifica el enrutamiento completo con el servidor de Node, sin ocupar puertos.
test('R22–R24: rutas, token por arranque, Host, CSP y detalle de línea base en el servidor', async (t) => {
  const trials = [{ variant: 'with', outcome: 'pass' }, { variant: 'without', outcome: 'fail' },
    { variant: 'without', outcome: 'env-error' }];
  const root = await project(t, { [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, trials }) });
  let server;
  t.mock.method(Server.prototype, 'listen', function (port, address, ready) {
    assert.equal(address, '127.0.0.1');
    assert.equal(port, 0);
    this.address = () => ({ address, port: 4321 });
    server = this;
    ready();
    return this;
  });
  const start = async () => {
    const live = await createLiveServer({ root, state: evalsStateOf, lang: () => 'es', spawnRun: assert.fail });
    t.after(() => live.close());
  };
  const ask = (url, method = 'GET', extra = {}) => new Promise((resolve) => {
    const req = Readable.from([Buffer.from('{}')]);
    req.method = method;
    req.url = url;
    req.headers = { ...headers, ...extra };
    req.headersDistinct = { host: [req.headers.host] };
    server.emit('request', req, {
      writeHead(status, meta) { this.status = status; this.meta = meta; },
      end(body) { resolve({ ...this, body }); }
    });
  });
  await start();
  const page = await ask('/');
  assert.match(page.meta['content-security-policy'], /connect-src 'self'/);
  assert.equal(page.meta['x-frame-options'], 'DENY');
  const secret = /<meta name="chalc-token" content="([a-f0-9]{64})">/.exec(page.body)[1];
  assert.ok(!(await ask('/state.json')).body.includes(secret));
  assert.equal((await ask('/', 'POST')).status, 405);
  assert.equal((await ask('/evals/lint', 'POST', { 'x-chalc-token': secret })).status, 200);
  await start();
  assert.equal((await ask('/evals/lint', 'POST', { 'x-chalc-token': secret })).status, 403);
  const path = '/evals/run/' + runId + '.json';
  assert.equal((await ask(path, 'GET', { host: 'external:4321' })).status, 403);
  assert.equal((await ask('/evals/run/../file.json')).status, 404);
  const detail = await ask(path);
  assert.equal(detail.status, 200);
  assert.deepEqual(JSON.parse(detail.body), { ...run, trials, baseline: { before: 0, after: 1, delta: 1 } });
  await writeFiles(root, { [runDir + '/' + runId + '.json']: JSON.stringify({ ...run, id: 'other' }) });
  assert.equal((await ask(path)).status, 404);
});

test('R13, R23: después de cancelar no arranca otra comprobación ni otro juez', async (t) => {
  const dir = await tempDir(t);
  const controller = new AbortController();
  const checks = [{ id: 'a', kind: 'judge' }, { id: 'b', kind: 'command', run: 'node --version' }, { id: 'c', kind: 'judge' }];
  const judge = () => { controller.abort(); return { status: 'pass' }; };
  const result = await runCaseChecks({ dir, checks, judge, signal: controller.signal });
  assert.deepEqual(result.map((r) => r.id), ['a']);
});

test('R22, R24: sin comparación ficticia y sin serializar un detalle de profundidad arbitraria', async (t) => {
  const path = runDir + '/' + runId + '.json';
  const single = { ...run, trials: [{ variant: 'with', outcome: 'fail' }] };
  const root = await project(t, { [path]: JSON.stringify(single) });
  assert.deepEqual(await runDetail(root, runId), single);
  const baseline = { ...run, trials: [null, { variant: 'without', outcome: 'unsupported' }] };
  await writeFiles(root, { [path]: JSON.stringify(baseline) });
  assert.deepEqual((await runDetail(root, runId)).baseline, { before: null, after: null, delta: null });
  await writeFiles(root, { [path]: '{"id":"' + runId + '","trials":' + '['.repeat(20000) + ']'.repeat(20000) + '}' });
  assert.equal(await runDetail(root, runId), null);
  assert.equal(await runDetail(root, 'invalid'), null);
});

test('R23: validación, rechazo sin vista previa y reintento de una confirmación obsoleta', async () => {
  const l = LABELS.en.evals;
  const ui = client('en', view, (url) => {
    if (url === '/evals/lint') return { data: { errors: [{ file, line: 3, code: 'bad-indent' }], truncated: true } };
    if (url === '/evals/apply') return { status: 400, data: { error: 'unsafe' } };
    if (url === '/evals/plan') return { data: { candidate: 2, revision: 'once', costEstimate: 1.25 } };
    if (url === '/evals/run') return { status: 409, data: { error: 'stale-preview' } };
    return { data: { ok: true } };
  });
  await ui.click(l.lint);
  assert.ok(ui.text().includes(LABELS.en.evalLint['bad-indent']));
  assert.ok(ui.text().includes(l.truncated));
  await ui.click(l.apply);
  assert.equal(ui.button(l.confirmApply), undefined);
  assert.ok(ui.text().includes(l.actionError));
  await ui.click(l.draft);
  assert.deepEqual(ui.calls.at(-1), ['/evals/draft', { id: 'skill:report' }]);
  await ui.click(l.runCandidate);
  assert.deepEqual(ui.calls.at(-1), ['/evals/plan', { file, candidate: 2 }]);
  assert.equal(matching(ui, 'eval-cost-value', dialog(ui))[0].textContent, '≈ $1.25');
  const approve = ui.button(l.confirmRun);
  await approve.click();
  await approve.click();
  assert.ok(ui.text().includes(l.stale));
  assert.equal(ui.calls.filter(([url]) => url === '/evals/run').length, 1);
  assert.deepEqual(ui.calls.at(-1), ['/evals/run', { file, candidate: 2, revision: 'once', confirm: true }]);
});

test('R23, R24: los nombres con separador alternativo no designan otra eval del proyecto', { skip: process.platform === 'win32' }, async (t) => {
  const fake = 'evals/..\\hidden.eval.json';
  const root = await project(t, { [fake]: '', 'hidden.eval.json': JSON.stringify(spec) });
  assert.deepEqual(await post(root)('plan', { file: fake }), failure('invalid-file'));
});

const runPath = (id) => runDir + '/' + id + '.json';
const withError = { variant: 'with', outcome: 'env-error', results: [
  { status: 'unsupported', detail: 'tools' }, { status: 'env-error', detail: 'assistant-error: Not logged in' },
  { status: 'env-error', detail: 'exit 1' }
] };

test('R22a, R17a: el error más reciente sustituye la tasa anterior, respeta el tipo y no expone respuestas', async (t) => {
  const badId = '20261218-000002-failed';
  const bad = { ...run, id: badId, passRate: null, finishedAt: '2026-12-18T00:02:00Z',
    trials: [null, { results: {} }, withError, { ...withError, output: 'secret', results: [{ status: 'env-error', detail: 'other' }] }] };
  const root = await project(t, {
    '.claude/agents/report.md': 'A',
    [runPath(runId)]: JSON.stringify(run), [runPath(badId)]: JSON.stringify(bad)
  });
  const state = await evalsStateOf(root);
  assert.equal(state.relevant[0].lastRun, null);
  const last = state.relevant[1].lastRun;
  assert.equal(last.id, badId);
  assert.equal(last.passRate, null);
  assert.equal(last.envError, 'assistant-error: Not logged in');
  assert.equal(state.runs[0].envError, last.envError);
  assert.doesNotMatch(JSON.stringify(state), /secret|exit 1|"trials"|other/);
  const active = { ...run, status: 'running', finishedAt: null, passRate: null, progress: { done: 1, total: 2 } };
  await writeFiles(root, { [runPath(runId)]: JSON.stringify(active) });
  assert.deepEqual((await evalsStateOf(root)).relevant[1].lastRun, active);
  await writeFiles(root, { [runPath(badId)]: JSON.stringify({ ...bad, status: 'running', startedAt: '2026-12-18T00:02:00Z', finishedAt: null }) });
  assert.equal((await evalsStateOf(root)).relevant[1].lastRun.id, badId);
});

test('R22a: el resumen y el detalle comparten comparación y excluyen errores de ambas variantes', async (t) => {
  const trials = [withError, { variant: 'without', outcome: 'env-error' }, { variant: 'with', outcome: 'pass' },
    { variant: 'without', outcome: 'fail' }];
  const root = await project(t, { [runPath(runId)]: JSON.stringify({ ...run, passRate: 1, trials }) });
  const item = (await evalsStateOf(root)).relevant[0];
  assert.deepEqual(item.lastRun.baseline, { before: 0, after: 1, delta: 1 });
  assert.deepEqual(item.lastRun.baseline, (await runDetail(root, runId)).baseline);
  assert.equal(item.lastRun.envError, undefined);
  const error = { status: 'env-error', detail: 'x'.repeat(10000) };
  await writeFiles(root, { [runPath(runId)]: JSON.stringify({ ...run, passRate: null, trials: [{ results: [error] }] }) });
  assert.equal((await evalsStateOf(root)).relevant[0].lastRun.envError, 'x'.repeat(300));
});

test('R23a, R4d: números disponibles por tipo, también en subcarpetas, sin seguir enlaces ni aceptar alias', async (t) => {
  const dir = '.chalc/evals-out/candidates/';
  const agent = '.claude/agents/team/review.md';
  const root = await project(t, {
    [agent]: 'A', '.claude/agents/report.md': 'B',
    [dir + 'agent.team/review/3/' + agent]: 'C',
    [dir + 'skill.report/1/' + original]: 'one', [dir + 'skill.report/5/' + original]: 'five',
    [dir + 'skill.report/0/' + original]: 'zero', [dir + 'skill.report/6/' + original]: 'six',
    [dir + 'skill.report/02/' + original]: 'two', [dir + 'skill.report/4']: 'file',
    ['outside/1/.claude/agents/report.md']: 'no'
  });
  await symlink(join(root, dir, 'skill.report', '1'), join(root, dir, 'skill.report', '2'), 'junction');
  await symlink(join(root, 'outside'), join(root, dir, 'agent.report'), 'junction');
  const { relevant } = await evalsStateOf(root);
  assert.deepEqual(relevant.map((i) => [i.kind, i.id, i.candidates]), [
    ['agent', 'report', []], ['agent', 'team/review', [3]], ['skill', 'report', [1, 5]]
  ]);
});

const typical = 'evals/report/typical.eval.yaml';
const trigger = 'evals/report/trigger.eval.json';
const personal = { ...target, name: 'Notes', evalFiles: [typical, trigger, file], evals: 3, candidates: [], lastRun: null };
const boardView = (item, runs = []) => ({ evals: { relevant: [item], generic: [], runs } });
const matching = (ui, cls, root) => ui.nodes(root).filter((n) => n.className?.split(' ').includes(cls));
const cards = (ui) => matching(ui, 'eval-card');
const buttonsOf = (ui, root) => ui.nodes(root).filter((n) => n.tag === 'button');

test('R22a, R23a, R27: tarjetas, ayuda, acciones secundarias y nombres de eval en ambos idiomas', async () => {
  for (const [lang, runText, typicalText, triggerText, never] of [
    ['es', 'Probar', 'Petición típica', '¿Se activa sola?', '3 evals, sin probar'],
    ['en', 'Test', 'Typical request', 'Does it activate on its own?', '3 evals, not tested']
  ]) {
    const l = LABELS[lang].evals;
    const second = { kind: 'agent', id: 'review', name: 'review', evalFiles: [], candidates: [] };
    const ui = client(lang, { evals: { relevant: [personal, second], generic: [], runs: [] } }, () => ({ data: { revision: 'p', runs: 2 } }));
    const [card, agent] = cards(ui);
    assert.equal(cards(ui).length, 2);
    assert.equal(ui.panel.children[0].tag, 'h2');
    // R41: la sección abre con una línea de propósito; el coste y la confirmación se explican en la ventana modal.
    const help = matching(ui, 'eval-help', matching(ui, 'eval-head')[0])[0];
    assert.equal(help.textContent, l.intro);
    // R41: las tarjetas van agrupadas por tipo, cada grupo con su cuadrícula.
    assert.deepEqual(matching(ui, 'eval-grid').map((grid) => grid.children), [[card], [agent]]);
    assert.equal(card.tag, 'article');
    const header = matching(ui, 'eval-info', card)[0];
    assert.equal(matching(ui, 'pill', header)[0].textContent, 'skill');
    assert.equal(header.children[1].textContent, 'Notes');
    assert.equal(header.children.length, 2, 'nombre y tipo, sin el id interno');
    assert.equal(matching(ui, 'eval-info', agent)[0].children.length, 2);
    assert.equal(matching(ui, 'eval-state', agent)[0].children[1].textContent, LABELS[lang].evalStates.none);
    assert.equal(matching(ui, 'eval-state', card)[0].children[1].textContent, never);
    assert.ok(matching(ui, 'mute').some((n) => n.textContent === l.noRuns));
    assert.ok(ui.text(agent).includes(LABELS[lang].evalKinds.agent));
    assert.ok(ui.text(agent).includes('review'));
    assert.ok(ui.text(card).includes(never));
    assert.doesNotMatch(ui.text(card), /typical\.eval|trigger\.eval|evals\//);
    // R41: las acciones secundarias van en el menú «⋯», cada una con su explicación.
    const more = matching(ui, 'eval-menu', card)[0];
    assert.equal(more.tag, 'details');
    assert.equal(more.open, false);
    assert.equal(more.children[0].tag, 'summary');
    assert.equal(ui.text(more.children[0]).trim(), '⋯');
    assert.equal(more.children[0].title, l.menu);
    assert.deepEqual(buttonsOf(ui, more).map((b) => b.textContent), [l.manualNew, l.authorAi, l.draft, LABELS[lang].evalSets.importOpen, l.improve, l.activate, l.exclude]);
    for (const row of matching(ui, 'eval-menu-item', more)) assert.ok(row.children[1].textContent.trim(), row.children[0].textContent);
    assert.ok(matching(ui, 'eval-menu-help', more).some((n) => n.textContent.includes('tokens')), 'el menú avisa de lo que gasta tokens');
    assert.equal(ui.button(l.apply), undefined);
    assert.equal(ui.button(l.runCandidate), undefined);
    // Una sola acción principal por tarjeta; cada eval conserva su propio «Probar».
    assert.deepEqual(matching(ui, 'primary', card).map((b) => b.textContent), [runText]);
    assert.deepEqual(matching(ui, 'primary', agent).map((b) => b.textContent), [l.authorAi]);
    const rows = matching(ui, 'eval-test', card);
    assert.equal(rows.length, 3);
    assert.equal(matching(ui, 'eval-tests', card)[0].tag, 'ul');
    for (const [idx, label] of [typicalText, triggerText, 'task.eval.json'].entries()) {
      assert.ok(ui.text(rows[idx]).includes(label));
      assert.deepEqual(buttonsOf(ui, rows[idx]).map((b) => b.textContent), [l.edit, runText]);
      await buttonsOf(ui, rows[idx])[1].click();
      assert.deepEqual(ui.calls.at(-1), ['/evals/plan', { file: personal.evalFiles[idx] }]);
      // La ventana dice qué pasará y pide confirmación antes de gastar tokens.
      assert.equal(matching(ui, 'eval-steps', dialog(ui))[0].children[1].children.length, 3);
      assert.ok(buttonsOf(ui, dialog(ui)).some((b) => b.textContent === l.confirmRun));
      await dismiss(ui, lang);
    }
    assert.equal(ui.calls.length, 3);
  }
});

test('R22a, R23a, R12: al confirmar aparece el avance en la tarjeta correcta hasta que llega la tasa', async () => {
  const l = LABELS.es.evals;
  const other = { ...personal, kind: 'agent', id: 'review', evalFiles: [], name: 'B' };
  const show = (lastRun) => ({ evals: { relevant: [{ ...personal, lastRun }, other], generic: [], runs: [] } });
  const plan = { revision: 'p', cases: 1, trials: 1, runs: 2, evals: 1, assistant: 'claude', withBaseline: true, costEstimate: 0.05 };
  const ui = client('es', show(run), () => ({ data: plan }));
  await buttonsOf(ui, matching(ui, 'eval-test', cards(ui)[0])[0]).find((b) => b.textContent === 'Probar').click();
  assert.deepEqual(ui.calls, [['/evals/plan', { file: typical }]]);
  const confirm = dialog(ui);
  assert.equal(matching(ui, 'eval-modal-title', confirm)[0].textContent, 'Probar «Petición típica» de Notes');
  assert.equal(matching(ui, 'mono', confirm)[0].textContent, typical);
  for (const fragment of ['Casos: 1', 'Ejecuciones: 2']) assert.ok(ui.text(confirm).includes(fragment));
  assert.equal(matching(ui, 'eval-cost-label', confirm)[0].textContent, l.cost);
  assert.equal(matching(ui, 'eval-cost-value', confirm)[0].textContent, '≈ $0,05');
  assert.equal(matching(ui, 'bar').length, 0);
  await ui.click(l.confirmRun);
  assert.deepEqual(ui.calls[1], ['/evals/run', { file: typical, revision: 'p', confirm: true }]);
  assert.equal(dialog(ui), undefined);
  const message = 'Probando… verás el avance en esta tarjeta';
  assert.ok(ui.text(cards(ui)[0]).includes(message));
  assert.ok(!ui.text(cards(ui)[1]).includes(message));
  assert.equal(matching(ui, 'bar', cards(ui)[0])[0].children[0].style.width, '0%');
  const next = { ...run, id: 'new', evalFile: typical, status: 'running', progress: { done: 1, total: 2 } };
  ui.render(show(next));
  assert.ok(ui.text(cards(ui)[0]).includes('Probando… 1 de 2'));
  assert.equal(matching(ui, 'bar', cards(ui)[0])[0].children[0].style.width, '50%');
  ui.render(show({ ...next, status: 'done', passRate: 1, baseline: { before: 0, after: 1, delta: 1 }, criteria: met(1, 1, 0, 1) }));
  assert.ok(ui.text(cards(ui)[0]).includes('Aporta +100 pts (con 100 % · sin 0 %)'));
  assert.doesNotMatch(ui.text(), /Probando/);
  assert.equal(matching(ui, 'bar').length, 0);
});

test('R22a, R22b: fechas locales, estados y tasas sin confundir una tasa cero con desconocida', () => {
  const failed = { ...run, evalFile: typical, passRate: null, envError: 'assistant-error: Not logged in' };
  const runs = [failed, { ...run, id: 'cancel', evalFile: trigger, status: 'cancelled', passRate: null },
    { ...run, id: 'test', status: 'running', passRate: null }, { ...run, id: 'result', criteria: met(0, 2) }, { ...run, id: 'old' }];
  const ui = client('es', boardView({ ...personal, lastRun: failed }, runs), assert.fail);
  const state = matching(ui, 'eval-state', cards(ui)[0])[0];
  assert.equal(state.children[1].textContent, 'No se pudo ejecutar');
  assert.ok(ui.text(cards(ui)[0]).includes('Not logged in'));
  assert.doesNotMatch(ui.text(cards(ui)[0]), /0 %|assistant-error/);
  const rows = matching(ui, 'eval-run');
  assert.equal(rows.length, 5);
  // R41: fecha relativa con la absoluta de título; estado en pastilla; «—» si no hay medida, nunca «0 %».
  for (const [idx, label, status, rate] of [
    [0, 'Petición típica', 'Error de entorno', 'Not logged in'], [1, '¿Se activa sola?', 'Cancelada', '—'],
    [2, 'task.eval.json', 'En curso', '2/2'], [3, 'task.eval.json', 'No cumple', 'con 0 %'], [4, 'task.eval.json', 'No cumple', '—']
  ]) {
    const line = ui.text(rows[idx]);
    for (const value of [label, status, rate, 'Notes']) assert.ok(line.includes(value), value);
    assert.equal(ui.nodes(rows[idx]).find((n) => n.tag === 'time').title, new Date(run.startedAt).toLocaleString('es'));
    assert.equal(matching(ui, 'pill', rows[idx].children[3])[0].textContent, status);
    assert.doesNotMatch(line, /20261218-|typical\.eval|trigger\.eval|running|cancelled|assistant-error/);
  }
  assert.doesNotMatch(ui.text(rows[4]), /0 %/);
  for (const [lastRun, expected] of [
    [{ ...run, criteria: met(0, 2) }, 'Cumple 0 % (sin comparar)'], [{ ...run, passRate: 1, criteria: met(2, 2) }, 'Cumple 100 % (sin comparar)'],
    [{ ...failed, envError: 'exit 2' }, 'No se pudo ejecutar'], [{ ...failed, envError: 'exit 2' }, 'exit 2'],
    [{ ...run, passRate: null, status: 'cancelled' }, 'Cancelada'],
    [{ ...run, passRate: null, status: 'failed' }, 'No se pudo ejecutar'],
    [{ ...run, passRate: null }, 'Sin resultado medible'], [run, 'No cumple']
  ]) {
    ui.render(boardView({ ...personal, lastRun }));
    assert.ok(ui.text(cards(ui)[0]).includes(expected), expected);
  }
  assert.doesNotMatch(ui.text(cards(ui)[0]), /0 %/, 'una corrida antigua sin medida no es un 0 %');
  const lastRun = { ...run, baseline: { before: null, after: 0 }, criteria: met(0, 1) };
  ui.render(boardView({ ...personal, kind: 'agent', lastRun }));
  assert.ok(ui.text().includes('Cumple 0 % (sin comparar)'));
  assert.ok(client('en', boardView({ ...personal, lastRun }), assert.fail).text().includes('Meets 0% (not compared)'));
});

test('R22b: el detalle abre bajo su propia corrida con casos, marcas, agentes y respuesta acotada', async () => {
  const detail = { ...run, trials: [
    { case: 'A', attempt: 1, variant: 'with', outcome: 'pass', output: evil + 'x'.repeat(2000) + 'TAIL',
      results: [{ id: 'delegó', status: 'pass' }, { id: 'respuesta', status: 'fail' }], trajectory: { agents: ['reviewer'] } },
    { case: 'B', attempt: 1, variant: 'without', outcome: 'unsupported', output: null,
      results: [null, { id: 'acción', status: 'unsupported' }, { id: 'error', status: 'env-error', detail: 'Not logged in' }] }
  ] };
  const ui = client('es', boardView(personal, [run, { ...run, id: 'other' }]), () => ({ data: detail }));
  await ui.click('Detalle');
  // R41: la corrida abierta despliega su detalle en la fila siguiente de la tabla.
  const body = ui.nodes(matching(ui, 'eval-table')[0]).find((n) => n.tag === 'tbody');
  assert.deepEqual(body.children.map((row) => row.className), ['eval-run open', 'eval-detail-row', 'eval-run']);
  assert.equal(matching(ui, 'eval-detail').length, 1);
  const box = body.children[1].children[0].children[0];
  assert.equal(box.className, 'eval-detail');
  assert.equal(body.children[1].children[0].colSpan, 8);
  assert.match(matching(ui, 'eval-meta', box)[0].textContent, /skill Notes · Codex · /);
  const [a, b] = matching(ui, 'eval-trial', box);
  for (const value of ['A · Con personalización', '✔ cumple', '✖ no cumple', 'Agentes: reviewer', evil]) assert.ok(ui.text(a).includes(value), value);
  for (const value of ['B · Sin personalización', '◌ no medible', 'Not logged in']) assert.ok(ui.text(b).includes(value), value);
  const checks = ui.nodes(b).find((node) => node.tag === 'ul');
  assert.deepEqual(checks.children.map((node) => node.textContent), ['◌ no medible', '⚠ error del entorno · Not logged in']);
  // R41: los ids de las comprobaciones ya no se enseñan, ni como título.
  for (const node of [...matching(ui, 'eval-check', a), ...checks.children]) assert.equal(node.title, undefined);
  assert.equal(matching(ui, 'eval-check', a).length, 2);
  assert.doesNotMatch(ui.text(box), /delegó|acción/);
  assert.equal(checks.children[0].className, 'eval-check warn');
  // «Ver respuesta con / sin»: cada intento va plegado bajo su etiqueta.
  assert.deepEqual(matching(ui, 'eval-answer', box).map((n) => ui.text(n.children[0]).trim()),
    ['Ver respuesta con la skill', 'Ver respuesta sin la skill']);
  const trajectory = matching(ui, 'mono', a)[0].textContent;
  assert.ok(trajectory.startsWith('Trayectoria: Skills: desconocido · Agentes: reviewer · Herramientas: desconocido'));
  const extra = ui.nodes(a).find((node) => node.tag === 'details');
  assert.equal(extra.open, false);
  assert.equal(ui.text(extra.children[0]).trim(), 'Ver más');
  assert.equal(ui.text(extra.children[1]).trim(), detail.trials[0].output.slice(600));
  const response = ui.nodes(a).find((n) => n.tag === 'pre').textContent;
  assert.equal(response, 'Respuesta: ' + detail.trials[0].output.slice(0, 600) + '…');
  assert.equal(ui.nodes(b).find((n) => n.tag === 'pre').textContent, 'Respuesta: desconocido');
  await ui.click('Cerrar');
  assert.equal(matching(ui, 'eval-detail').length, 0);
});

test('R23a: las acciones de candidato se limitan a los números existentes y usan el archivo correcto', async () => {
  const l = LABELS.es.evals;
  const show = (candidates) => boardView({ ...personal, candidates });
  // Como el servidor, el plan repite el candidato pedido.
  const ui = client('es', show([3, 5]), (url, body) => ({ data: { revision: 'p', candidate: body.candidate } }));
  await ui.click(l.apply);
  assert.deepEqual(ui.calls, [], 'el prompt simulado devuelve 2, que no existe');
  assert.ok(ui.text().includes(l.actionError));
  ui.render(show([5]));
  // R41: las acciones de candidato viven en el menú «⋯», una por eval y con el nombre de la eval en su ayuda.
  const more = matching(ui, 'eval-menu', cards(ui)[0])[0];
  const items = matching(ui, 'eval-menu-item', more).filter((row) => row.children[0].textContent === l.runCandidate);
  assert.equal(items.length, 3);
  assert.ok(items[1].children[1].textContent.includes('¿Se activa sola?'));
  await items[1].children[0].click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/plan', { file: trigger, candidate: 5 }]);
  assert.equal(matching(ui, 'eval-modal-title', dialog(ui))[0].textContent, 'Probar el candidato #5 de Notes');
  await dismiss(ui);
  await ui.click(l.apply);
  assert.deepEqual(ui.calls.at(-1), ['/evals/apply', { id: 'skill:report', n: 5 }]);
  ui.render(show([]));
  assert.equal(ui.button(l.apply), undefined);
  assert.equal(ui.button(l.runCandidate), undefined);
});

test('R27: cada tipo tiene su comparación y todos los textos de Evals tienen contenido en ambos idiomas', () => {
  for (const { evals, evalWith, evalWithout, evalKinds } of [LABELS.es, LABELS.en]) {
    for (const group of [evalWith, evalWithout]) assert.deepEqual(Object.keys(group).sort(), Object.keys(evalKinds).sort());
    for (const group of [evals, evalWith, evalWithout]) {
      for (const [key, value] of Object.entries(group)) assert.ok(value.trim(), key);
    }
  }
});

test('R22a: fecha de fin antes que orden del archivo, prioridad de una activa aunque sea sin tipo', async (t) => {
  const root = await project(t);
  const id = '20261218-000001-abc125';
  const other = { ...run, id, startedAt: '2026-12-18T00:00:20Z', passRate: 1 };
  async function selected(a, b) {
    await writeFiles(root, { [runPath(runId)]: JSON.stringify(a), [runPath(id)]: JSON.stringify(b) });
    return (await evalsStateOf(root)).relevant[0].lastRun.id;
  }
  const later = '2026-12-18T00:04:00Z';
  assert.equal(await selected({ ...run, finishedAt: later }, other), runId);
  assert.equal(await selected(run, other), id);
  assert.equal(await selected(run, { ...other, finishedAt: later }), id);
  assert.equal(await selected(run, { ...other, finishedAt: null }), runId);
  assert.equal(await selected({ ...run, finishedAt: null }, other), id);
  const active = { ...run, status: 'running', finishedAt: null, passRate: null };
  const both = { ...other, status: 'running', finishedAt: null, passRate: null };
  assert.equal(await selected(run, both), id);
  assert.equal(await selected(active, both), id);
  assert.equal(await selected(active, { ...both, target: { id: 'report' } }), id);
  assert.equal(await selected({ ...active, target: { id: 'report' } }, other), runId);
});

test('R22a: una entrada nula en los resultados no oculta el primer error', async (t) => {
  const tr = { results: [null, { status: 'env-error', detail: 'exit 7' }] };
  const root = await project(t, { [runPath(runId)]: JSON.stringify({ ...run, passRate: null, trials: [tr] }) });
  assert.equal((await evalsStateOf(root)).relevant[0].lastRun.envError, 'exit 7');
});

test('R22a: las tarjetas conservan su cuadrícula adaptable, la barra y el foco de teclado en la página emitida', () => {
  const html = pageHtml('es');
  // R41: `auto-fill` mantiene el ancho de las tarjetas aunque un grupo tenga una sola.
  assert.match(html, /\.eval-grid\{display:grid;grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,/);
  assert.match(html, /\.eval-btn:focus-visible\{outline:/);
  assert.match(html, /\.bar>i\{display:block/);
});

test('R22b: distingue candidatos, corridas activas y resultados parciales sin confundir avisos con fallos', () => {
  const running = { ...run, id: 'running', candidate: 4, status: 'running', startedAt: '', passRate: null, envError: 'exit 2' };
  const records = [running, { ...run, envError: 'exit 2' }, { ...run, id: 'cancel', status: 'cancelled', envError: 'exit 2', passRate: null }];
  const ui = client('es', boardView(personal, records), assert.fail);
  const [active, done, cancelled] = matching(ui, 'eval-run');
  // R41: una fila de tabla por corrida: fecha, eval, elemento, estado, resultado, coste, candidato y acciones.
  assert.deepEqual(active.children.map((cell) => cell.tag), Array(8).fill('td'));
  assert.deepEqual(active.children.map((cell) => ui.text(cell).replace(/\s+/g, ' ').trim()),
    ['—', 'task.eval.json', 'skill Notes', 'En curso', '2/2', '—', '#4', 'Cancelar Detalle']);
  const time = active.children[0].children[0];
  assert.equal(time.tag, 'time');
  assert.equal(time.title, undefined, 'sin fecha legible no se inventa una');
  assert.deepEqual(matching(ui, 'pill', active).map((n) => n.textContent), ['skill', 'En curso', '#4']);
  assert.equal(matching(ui, 'current', active)[0].textContent, 'En curso');
  assert.equal(matching(ui, 'bar', active)[0].children[0].style.width, '100%');
  assert.equal(matching(ui, 'eval-actions', active)[0].children[0].textContent, 'Cancelar');
  // Un aviso de entorno no convierte en error una corrida que sí midió, ni reabre una cancelada.
  assert.equal(matching(ui, 'failed', done)[0].textContent, 'No cumple');
  assert.equal(matching(ui, 'pill', cancelled.children[3])[0].textContent, 'Cancelada');
  for (const row of [done, cancelled]) {
    assert.doesNotMatch(ui.text(row), /exit 2|Error de entorno|Cancelar/);
    assert.equal(matching(ui, 'bar', row).length, 0);
  }
});

test('R23a: elegir un candidato entre varios, cancelar la elección y probar el original por primera vez', async () => {
  const item = { ...personal, candidates: [1, 2, 4] };
  const prompts = [];
  const ui = client('es', boardView(item), (url, body) => ({ data: { revision: 'v', runs: 1, candidate: body.candidate } }), (...args) => {
    prompts.push(args);
    return prompts.length === 1 ? null : '2';
  });
  await ui.click('Probar candidato');
  assert.deepEqual(prompts, [['Elige un candidato (1, 2, 4)', '4']]);
  assert.deepEqual(ui.calls, []);
  assert.doesNotMatch(ui.text(), /No se pudo/);
  await ui.click('Probar candidato');
  assert.deepEqual(ui.calls, [['/evals/plan', { file: typical, candidate: 2 }]]);
  assert.equal(matching(ui, 'eval-modal-title', dialog(ui))[0].textContent, 'Probar el candidato #2 de Notes');
  await dismiss(ui);
  await ui.click('Probar');
  assert.equal(matching(ui, 'eval-modal-title', dialog(ui))[0].textContent, 'Probar «Petición típica» de Notes');
  await ui.click(LABELS.es.evals.confirmRun);
  const state = matching(ui, 'eval-state', cards(ui)[0])[0];
  assert.equal(state.children[1].textContent, LABELS.es.evals.runStarted);
  assert.equal(matching(ui, 'bar').length, 1);
  ui.render(boardView({ ...item, lastRun: { ...run, passRate: null, envError: 'remote assistant-error: hello' } }));
  const card = cards(ui)[0];
  assert.equal(matching(ui, 'eval-state', card)[0].children[1].textContent, 'No se pudo ejecutar');
  assert.match(matching(ui, 'eval-state', card)[0].className, /\bt-warn\b/);
  // Solo se quita el prefijo técnico del principio: el resto del motivo se conserva tal cual.
  assert.ok(matching(ui, 'mute', card).some((n) => n.textContent === 'remote assistant-error: hello'));
});

test('R22a, R22b: se conserva el nombre de otros archivos y una respuesta justo en el límite no se recorta', async () => {
  const unknown = ['mytypical.eval.json', 'pretrigger.eval.yaml', 'typical.eval.yaml.eval.json', 'trigger.eval.json.eval.yaml'];
  const item = { ...personal, name: '', evalFiles: unknown };
  const response = 'x'.repeat(600);
  const ui = client('en', boardView(item, [run]), () => ({ data: { ...run, trials: [{ output: response }] } }));
  assert.deepEqual(matching(ui, 'eval-test').map((node) => node.children[0].children[0].textContent), unknown);
  assert.equal(matching(ui, 'eval-info', cards(ui)[0])[0].children.length, 2);
  assert.equal(matching(ui, 'eval-info', cards(ui)[0])[0].children[1].textContent, item.id);
  await ui.click('Detail');
  assert.equal(ui.nodes().find((n) => n.tag === 'pre').textContent, 'Output: ' + response);
  // El único pliegue es «Ver respuesta…»; dentro del intento no hay «Ver más».
  assert.equal(ui.nodes(matching(ui, 'eval-trial')[0]).some((n) => n.tag === 'details'), false);
  assert.deepEqual(ui.nodes(matching(ui, 'eval-detail')[0]).filter((n) => n.tag === 'details').map((n) => n.className), ['eval-answer']);
  ui.render({ evals: { relevant: [], generic: [], runs: [] } });
  assert.equal(matching(ui, 'mute')[0].textContent, LABELS.en.evals.noItems);
  assert.equal(matching(ui, 'eval-grid').length, 0);
});

// T26. La información del sondeo es breve incluso si hay respuestas y rúbricas grandes.
const allChecks = [
  { kind: 'skill-used', skill: 'report' }, { kind: 'skill-used', skill: 'report', used: false },
  { kind: 'agent-used', agent: 'review' }, { kind: 'agent-used', agent: 'other', used: false },
  { kind: 'output-matches', pattern: '\\S' }, { kind: 'output-contains', text: 'éxito' },
  { kind: 'output-matches', pattern: 'v[0-9]' }, { kind: 'file-exists', path: 'a' },
  { kind: 'file-contains', path: 'b', text: 'ready' }, { kind: 'file-matches', path: 'c', pattern: '^abc' },
  { kind: 'file-unchanged', path: 'd' }, { kind: 'command', run: 'node --version' },
  { kind: 'judge' }, { kind: 'tool-called', tool: 'read' }, { kind: 'tool-called', tool: 'edit', called: false },
  { kind: 'max-time', seconds: 10 }, { kind: 'max-turns', max: 3 }, { kind: 'diff-empty' }
];
const info = { label: 'Publicar notas', cases: 2, trials: 3, baseline: true, checks: allChecks };
const checkSpec = { ...spec, name: info.label, trials: 3, cases: ['A', 'B'].map((name) => ({
  name, prompt: 'secreto', rubric: ['privada'], checks: allChecks.map((c, i) => c.kind === 'judge'
    ? { ...c, id: 'j', scoring: 'binary' } : { ...c, id: 'c' + i })
})) };

test('R7, R22c: solo se describen archivos listados, válidos y acotados, sin repetir checks ni sacar prompts', async (t) => {
  const root = await project(t, {
    [file]: JSON.stringify(checkSpec), [trigger]: '{', [typical]: 'name: Ejemplo\ntype: regression\ntarget: report\ncases:\n  - name: A\n    prompt: P\n    checks:\n      - id: y\n        kind: diff-empty\n',
    'evals/report/bad.eval.json': JSON.stringify({ ...checkSpec, trials: 21 }),
    'evals/report/big.eval.json': JSON.stringify({ ...checkSpec, name: 'x'.repeat(1024 * 1024) }),
    'not-evals/report/out.eval.json': JSON.stringify({ ...checkSpec, name: 'fuera' })
  });
  await symlink(join(root, 'not-evals'), join(root, 'evals', 'linked'), 'junction');
  const state = await evalsStateOf(root);
  assert.deepEqual(state.relevant[0].evalInfo, { [file]: info,
    [typical]: { label: 'Ejemplo', cases: 1, trials: 1, baseline: false, checks: [{ kind: 'diff-empty' }] } });
  assert.doesNotMatch(JSON.stringify(state), /secreto|privada|fuera|scoring|linked/);
});

test('R22c, R27: la tarjeta describe cada comprobación en la eval correcta en ambos idiomas', () => {
  for (const [lang, words] of [
    ['es', ['que se active la skill report', 'que NO se active report', 'que delegue en el agente review', 'que NO delegue en el agente other',
      'que responda algo', 'que la respuesta contenga «éxito»', 'que la respuesta contenga «v[0-9]»',
      'que exista el archivo a', 'que el archivo b contenga «ready»', 'que el archivo c coincida con «^abc»', 'que el archivo d no cambie',
      'que el comando «node --version» termine bien', 'un juez IA califica la respuesta (gasta tokens)', 'que use la herramienta read',
      'que NO use la herramienta edit', 'como máximo 10 s', 'como máximo 3 turnos', 'que no cambie ningún archivo', 'con y sin la personalización']],
    ['en', ['activate the report skill', 'do NOT activate report', 'delegate to the review agent', 'do NOT delegate to the other agent',
      'give a response', 'the response contains “éxito”', 'the response contains “v[0-9]”', 'file a exists', 'file b contains “ready”',
      'file c matches “^abc”', 'file d stays unchanged', 'the command “node --version” succeeds', 'an AI judge grades the response (uses tokens)',
      'use the read tool', 'do NOT use the edit tool', 'at most 10 s', 'at most 3 turns', 'no files change', 'with and without the customization']]
  ]) {
    const ui = client(lang, boardView({ ...personal, evalInfo: { [file]: info, [trigger]: { ...info, label: 'Mini',
      checks: [{ kind: 'output-contains', text: evil + '$&' }], baseline: false } } }), assert.fail);
    const [, short, full] = matching(ui, 'eval-test');
    assert.ok(ui.text(full).includes(info.label));
    assert.equal(matching(ui, 'eval-description', full)[0].textContent, words.join(' · '));
    assert.ok(ui.text(short).includes(evil + '$&'));
    assert.ok(!ui.text(short).includes(words.at(-1)));
    assert.doesNotMatch(ui.text(full), /undefined|skill-used|\\S/);
  }
});

const activeRun = { ...run, target: { kind: 'agent', id: 'review' }, evalFile: typical, status: 'running', finishedAt: null,
  passRate: null, progress: { done: 1, total: 2 }, current: { case: 'Notas', attempt: 1, variant: 'without', startedAt: '2026-12-18T00:00:12Z' } };
const firstTrial = { case: 'Notas', variant: 'with', attempt: 1, outcome: 'pass',
  results: [{ kind: 'agent-used', status: 'pass' }, { kind: 'output-matches', status: 'pass' }] };
const firstFull = { ...firstTrial, output: 'privada', trajectory: { costUsd: 0.01, tools: ['read'] },
  results: firstTrial.results.map((r) => ({ ...r, id: 'private', detail: 'privado' })) };

test('R19, R22c: current y resultados recientes llegan saneados a tarjeta y fila, incluso al completar una copia', async (t) => {
  const active = { ...activeRun, target, current: { ...activeRun.current, extra: 'secret' }, trials: [firstFull] };
  const root = await project(t, { [runPath(runId)]: JSON.stringify(active) });
  const state = await evalsStateOf(root);
  assert.deepEqual(state.runs[0].current, activeRun.current);
  assert.deepEqual(state.relevant[0].lastRun, state.runs[0]);
  assert.deepEqual(state.runs[0].recentTrials, [firstTrial]);
  assert.doesNotMatch(JSON.stringify(state), /privad|private|secret|trajectory/);
  const comparison = { before: 0.5, after: 0.8, delta: 0.3 };
  const done = { ...run, current: active.current, candidate: 1, comparison: { ...comparison, extra: 'secret' },
    trials: [firstFull, firstFull, { ...firstTrial, variant: 'without', outcome: 'fail', results: [
      { kind: 'skill-used', status: 'fail', used: false }, { kind: 'tool-called', status: 'pass', called: false }
    ] }] };
  await writeFiles(root, { [runPath(runId)]: JSON.stringify(done) });
  const updated = await evalsStateOf(root);
  const last = updated.relevant[0].lastRun;
  assert.ok(!Object.hasOwn(last, 'current'));
  assert.deepEqual(last.recentTrials, [firstTrial, done.trials.at(-1)]);
  assert.deepEqual(last.comparison, comparison);
  const ui = client('es', { evals: updated }, assert.fail);
  assert.match(ui.text(cards(ui)[0]), /Original 50 % → copia #1 80 %/);
  // R41: en vez de una línea por intento («✖ sin: …»), la tarjeta resume lo cumplido con y sin la skill.
  assert.deepEqual(last.criteria, { source: 'checks', with: { passed: 4, total: 4 }, without: { passed: 1, total: 2 } });
  assert.equal(matching(ui, 'eval-state', cards(ui)[0])[0].children[1].textContent, 'Aporta +50 pts (con 100 % · sin 50 %)');
  assert.doesNotMatch(ui.text(), /✖ sin:|se activó la skill/);
  assert.match(client('en', { evals: updated }, assert.fail).text(), /Original 50% → copy #1 80%/);
});

test('R22c: el reloj corre aun si no cambia el JSON y el detalle sigue al siguiente intento sin cerrarse', async (t) => {
  let now = Date.parse(activeRun.current.startedAt) + 43001;
  t.mock.method(Date, 'now', () => now);
  let summary = { ...activeRun, recentTrials: [firstTrial] };
  const viewOfRun = () => ({ ...boardView({ ...personal, ...summary.target, lastRun: summary }, [summary]),
    agent: { inside: [] }, harness: { live: true } });
  const ui = client('es', viewOfRun(), () => ({ data: { ...summary, trials: [firstFull] } }));
  await ui.click('Detalle');
  // R41: tarjeta y fila dicen el paso en curso; el detalle, además, el caso que se ejecuta.
  const step = 'sin el agente (línea base), intento 2 de 2 · 0:43';
  assert.equal(matching(ui, 'eval-state', cards(ui)[0])[0].children[1].textContent, 'En curso: ' + step);
  assert.equal(matching(ui, 'eval-metric', matching(ui, 'eval-run')[0])[0].children[0].textContent, step);
  assert.ok(ui.text(matching(ui, 'eval-detail')[0]).includes('Ejecutando «Notas» sin el agente (línea base) (intento 1) · 2 de 2 · 0:43'));
  for (const node of [cards(ui)[0], matching(ui, 'eval-run')[0]]) {
    assert.equal(matching(ui, 'bar', node)[0].children[0].style.width, '50%');
    assert.doesNotMatch(ui.text(node), /✔ con:/, 'las líneas por intento ya no se repiten fuera del detalle');
  }
  now += 20000;
  await ui.refresh();
  assert.match(ui.text(cards(ui)[0]), /1:03/);
  assert.match(matching(ui, 'eval-metric', matching(ui, 'eval-run')[0])[0].children[0].textContent, /1:03/);
  assert.match(ui.text(matching(ui, 'eval-detail')[0]), /1:03/);
  assert.equal(ui.calls.length, 1);
  summary = { ...summary, target, current: { ...summary.current, attempt: 2, variant: 'with', case: 'Otra', startedAt: new Date(now).toISOString() } };
  await ui.render(viewOfRun());
  assert.equal(ui.calls.length, 2);
  assert.match(ui.text(matching(ui, 'eval-detail')[0]), /Ejecutando «Otra» con la skill \(intento 2\) · 2 de 2 · 0:00/);
  assert.doesNotMatch(ui.text(), /sin el agente/);
  const english = client('en', viewOfRun(), assert.fail);
  assert.match(english.text(), /Running: with the skill, trial 2 of 2 · 0:00/);
  assert.doesNotMatch(english.text(), /✔ with:/);
});

test('R22c: arranque, cabecera, duración, coste conocido y no medible, salida desplegable de 601 caracteres', async () => {
  const initial = { ...activeRun, current: undefined, progress: { done: 0, total: 2 }, trials: [] };
  let data = initial;
  const ui = client('es', boardView(personal, [initial]), () => ({ data }));
  await ui.click('Detalle');
  const detail = () => matching(ui, 'eval-detail')[0];
  const date = new Date(initial.startedAt);
  const day = date.toLocaleDateString('es', { day: '2-digit', month: '2-digit' });
  const hour = date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (const part of ['Petición típica · agente review · Codex · ' + day + ' ' + hour + ' · en curso · desconocido',
    'Arrancando el asistente…']) assert.ok(ui.text(detail()).includes(part), part);
  data = { ...activeRun, trials: [firstFull] };
  await ui.render(boardView(personal, [data]));
  assert.match(ui.text(detail()), /en curso · \$0,01/);
  assert.doesNotMatch(ui.text(detail()), /Arrancando/);
  data = { ...run, evalLabel: 'Validar notas', trials: [firstFull, { case: 'Notas', variant: 'without', attempt: 1, outcome: 'fail',
    output: 'A'.repeat(600) + 'Z', trajectory: { costUsd: 0.02 },
    results: [{ status: 'fail', kind: 'agent-used' }, { status: 'unsupported', kind: 'tool-called' },
      { status: 'pass', kind: 'skill-used', used: false }] }] };
  await ui.render(boardView(personal, [data]));
  for (const part of ['Validar notas', 'skill Notes', '1 min · $0,03', '✔ delegó en el agente',
    '✔ respondió', '✖ no delegó', 'no medible', '✔ no se activó la skill']) assert.ok(ui.text(detail()).includes(part), part);
  assert.doesNotMatch(ui.text(detail()), /en curso|Arrancando|Ejecutando/);
  // El pliegue «Ver más» es el único sin clase propia: los demás son «Ver respuesta…» y la evidencia.
  const longOutput = () => ui.nodes(detail()).find((x) => x.tag === 'details' && !x.className);
  const more = longOutput();
  assert.equal(more.open, false);
  assert.equal(ui.text(more.children[0]).trim(), 'Ver más');
  assert.equal(ui.text(more.children[1]).trim(), 'Z');
  more.open = true;
  more.toggle();
  await ui.render(boardView(personal, [data]));
  assert.equal(longOutput().open, true);
});

test('R20, R21, R23b: mejorar pide permiso, anuncia la carpeta real, cuenta cambios y solo ofrece copias editadas', async (t) => {
  const root = await project(t);
  const postAction = post(root);
  const read = async () => ({ evals: await evalsStateOf(root) });
  const id = 'skill:report';
  const dir = '.chalc/evals-out/candidates/skill.report/';
  const ui = client('es', await read(), (url) => url.endsWith('improve') ? { data: { dir: dir + '2', n: 2 } } : { data: { revision: 'p' } });
  await ui.click('Mejorar');
  const checkGuide = (n) => {
    for (const term of ['#' + n, 'My report', 'El original no cambia', 'Edita la copia en ' + dir + n,
      '/chalc-evals improve skill:report', 'Probar candidato', 'Aplicar', 'solo si mejora']) assert.ok(ui.text().includes(term), term);
  };
  checkGuide(1);
  // R41: el permiso se pide en una ventana modal con título llano, pasos y la guía de la copia.
  const preview = dialog(ui);
  assert.equal(matching(ui, 'eval-modal-title', preview)[0].textContent, 'Crear una copia de My report');
  assert.equal(matching(ui, 'eval-steps', preview)[0].children[1].children.length, 3);
  const guide = ui.nodes(preview).find((n) => n.tag === 'p');
  assert.match(guide.textContent, /^Crea una copia \(#1\) de My report para probar cambios\. El original/);
  const actions = matching(ui, 'eval-modal-actions', preview)[0].children;
  assert.deepEqual(actions.map((b) => b.textContent), ['Cancelar', 'Crear copia']);
  assert.match(actions[1].className, /\bprimary\b/);
  await dismiss(ui);
  assert.deepEqual(ui.calls, []);
  await ui.click('Mejorar');
  assert.deepEqual(ui.calls, []);
  const create = ui.button('Crear copia');
  await create.click();
  await create.click();
  assert.deepEqual(ui.calls, [['/evals/improve', { id, confirm: true }]]);
  checkGuide(2);
  const notice = matching(ui, 'eval-msg')[0];
  assert.match(notice.textContent, /Se creó la copia #2/);
  assert.doesNotMatch(notice.className, /fail/);
  assert.equal(ui.button('Crear copia'), undefined);
  await postAction('improve', { id });
  const same = await read();
  assert.deepEqual(same.evals.relevant[0].candidateChanges, { 1: 0 });
  await ui.render(same);
  assert.match(ui.text(cards(ui)[0]), /La copia aún no tiene cambios/);
  assert.match(ui.text(cards(ui)[0]), /Copias en prueba: #1 \(sin cambios respecto al original\)/);
  for (const name of ['Probar candidato', 'Aplicar candidato']) {
    assert.equal(ui.button(name).disabled, true);
    assert.equal(ui.button(name).title, 'La copia aún no tiene cambios');
  }
  await postAction('improve', { id });
  await writeFiles(root, { [dir + '2/' + original]: 'edición', [dir + '2/.claude/skills/report/data']: 'extra' });
  const edited = await read();
  assert.deepEqual(edited.evals.relevant[0].candidateChanges, { 1: 0, 2: 2 });
  await ui.render(edited);
  assert.match(ui.text(cards(ui)[0]), /original\) · #2 \(2 archivos cambiados\)/);
  assert.ok(!ui.button('Probar candidato').disabled);
  await ui.click('Probar candidato');
  assert.deepEqual(ui.calls.at(-1), ['/evals/plan', { file, candidate: 2 }]);
  await dismiss(ui);
  await ui.click('Aplicar candidato');
  assert.deepEqual(ui.calls.at(-1), ['/evals/apply', { id, n: 2 }]);
  const english = client('en', edited, assert.fail);
  assert.match(english.text(), /Copies under test: #1 \(unchanged from the original\).*#2 \(2 files changed\)/);
  await english.click('Improve');
  assert.ok(english.button('Create copy'));
  assert.match(english.text(), /#3.*The original stays unchanged.*\/chalc-evals improve skill:report/);
});

test('R22c, R27: cada resultado y todo texto de las comprobaciones tiene traducción en los dos idiomas', () => {
  for (const lang of ['es', 'en']) {
    for (const group of ['evalSubject', 'evalCheck', 'evalPass', 'evalFail']) {
      const table = LABELS[lang][group];
      assert.deepEqual(Object.keys(table).sort(), Object.keys(LABELS.es[group]).sort());
      for (const [key, text] of Object.entries(table)) assert.ok(text.trim(), key);
    }
    assert.deepEqual(Object.keys(LABELS[lang].evalSubject).sort(), Object.keys(LABELS[lang].evalKinds).sort());
    for (const { kind } of allChecks) {
      assert.ok(LABELS[lang].evalPass[kind]);
      assert.ok(LABELS[lang].evalFail[kind]);
    }
  }
});

test('R22c: los resúmenes acotan la cantidad de comprobaciones y el tamaño de sus textos', async (t) => {
  const checks = Array.from({ length: 65 }, (_, exit) => ({ kind: 'command', run: 'x'.repeat(241), id: 'cmd' + exit, exit }));
  const doc = { ...spec, cases: [{ name: 'A', prompt: 'P', checks }] };
  const root = await project(t, { [file]: JSON.stringify(doc) });
  const state = await evalsStateOf(root);
  const entry = state.relevant[0].evalInfo[file];
  assert.equal(entry.checks.length, 64);
  assert.equal(entry.truncated, true);
  assert.deepEqual(entry.checks[63], { kind: 'command', run: 'x'.repeat(240) + '…', exit: 63 });
  assert.match(client('es', { evals: state }, assert.fail).text(), /termine con código 63 · … · con y sin/);
});

test('R22c, R24: límites en corridas externas, sin comparaciones prematuras ni rutas sugeridas por ellas', async (t) => {
  const x = 'x'.repeat(240);
  const match = { kind: 'output-matches', status: 'fail', pattern: x };
  const results = [null, match, ...Array(10).fill(firstTrial.results[0]), { kind: 'judge', status: 'pass' }];
  const comparison = { before: '0', after: null, delta: false };
  const root = await project(t, { 'elsewhere.eval.json': JSON.stringify({ ...spec, name: 'intruso' }) });
  const save = async (record) => {
    await writeFiles(root, { [runPath(runId)]: JSON.stringify({ ...record, comparison, evalFile: 'elsewhere.eval.json' }) });
    const current = await evalsStateOf(root);
    assert.doesNotMatch(JSON.stringify(current), /intruso/);
    return current.runs[0];
  };
  const active = await save({ ...activeRun, candidate: 1, trials: [null, { ...firstTrial, results }] });
  assert.equal(active.comparison, undefined);
  assert.deepEqual(active.recentTrials, [{ ...firstTrial, results: results.slice(1, 12) }]);
  const normal = await save({ ...run, trials: [{ case: x }, { outcome: 'pass' }] });
  assert.equal(normal.comparison, undefined);
  assert.equal(normal.recentTrials, undefined);
  const candidate = await save({ ...run, candidate: 1 });
  assert.deepEqual(candidate.comparison, { before: null, after: null, delta: null });
});

test('R23b: distingue copia ilegible, archivo único, huecos y tope de copias sin ejecutar acciones', async (t) => {
  const root = await project(t, { '.chalc/evals-out/candidates/skill.report/1/otro': 'incompleta' });
  const state = await evalsStateOf(root);
  assert.deepEqual(state.relevant[0].candidateChanges, { 1: null });
  const ui = client('es', { evals: state }, assert.fail);
  assert.ok(ui.button('Aplicar candidato').disabled);
  assert.equal(ui.button('Probar candidato').title, 'No se pudo comparar la copia');
  assert.match(ui.text(), /#1 \(No se pudo comparar la copia\)/);
  await ui.render(boardView({ ...personal, name: '', candidates: [1, 3], candidateChanges: { 1: 0, 3: 1 } }));
  assert.match(ui.text(), /#3 \(1 archivo cambiado\)/);
  await ui.click('Mejorar');
  assert.match(ui.text(), /Crea una copia \(#2\) de report para probar cambios/);
  assert.match(ui.text(), /skill\.report\/2/);
  await dismiss(ui);
  await ui.render(boardView({ ...personal, candidates: [1, 2, 3, 4, 5] }));
  await ui.click('Mejorar');
  assert.ok(ui.text().includes(LABELS.es.evals.limit));
  assert.equal(ui.button('Crear copia'), undefined);
  assert.deepEqual(ui.calls, []);
});

test('R22c: el detalle traduce fallos y ausencia de medición, presenta las expectativas y el coste parcial', async () => {
  const results = [
    { kind: 'agent-used', agent: 'editor', status: 'unsupported', id: 'opaque', detail: 'agents' },
    { kind: 'skill-used', skill: 'report', status: 'fail', detail: 'report' },
    { kind: 'output-matches', pattern: '^ABC', status: 'fail' },
    { kind: 'file-contains', path: 'log', text: 'done', status: 'pass' },
    { kind: 'command', run: 'node --version', status: 'pass' },
    { kind: 'tool-called', tool: 'read', status: 'pass' },
    { kind: 'output-contains', text: 'a', status: 'fail' },
    { kind: 'max-turns', max: 3, status: 'fail', detail: '4' },
    { kind: 'max-time', seconds: 5, status: 'pass' },
    { kind: 'judge', status: 'pass', detail: 'correcta' }
  ];
  const data = { ...run, trials: [firstFull, { ...firstTrial, results }] };
  const ui = client('es', boardView(personal, [run]), () => ({ data }));
  await ui.click('Detalle');
  const checks = ui.nodes(matching(ui, 'eval-trial')[1]).find((n) => n.tag === 'ul');
  assert.deepEqual(checks.children.map((n) => n.textContent), [
    '◌ no medible · que delegue en el agente editor', '✖ no se activó la skill · report',
    '✖ la respuesta no coincide · ^ABC', '✔ el archivo contiene el texto · log · done',
    '✔ el comando cumplió lo esperado · node --version', '✔ usó la herramienta · read', '✖ falta el texto en la respuesta · a',
    '✖ superó el límite de turnos · 4', '✔ terminó a tiempo', '✔ el juez aprobó la respuesta · correcta'
  ]);
  assert.match(ui.text(), /1 min · \$0,01 \(parcial\)/);
});

test('R22c: el detalle tolera un historial incompleto y no inventa fecha, duración, coste ni actividad', async () => {
  const data = { id: run.id, status: 'cancelled', trials: [] };
  const ui = client('en', boardView(personal, [run]), () => ({ data }));
  await ui.click('Detail');
  const box = matching(ui, 'eval-detail')[0];
  assert.ok(box);
  assert.match(ui.text(box), /unknown · unknown · unknown · — · — · unknown/);
  assert.match(ui.text(box), /No attempts recorded/);
  assert.doesNotMatch(ui.text(box), /undefined|null|NaN|Starting/);
});

test('R20, R22c, R23b: la tarjeta identifica qué copia se está probando y cuál es su eval', async (t) => {
  const root = await project(t, { [runPath(runId)]: JSON.stringify({ ...activeRun, evalFile: file, evalLabel: 'Informe mensual', target, candidate: 3 }) });
  const state = await evalsStateOf(root);
  const ui = client('es', { evals: state }, assert.fail);
  const row = matching(ui, 'eval-run')[0];
  for (const node of [cards(ui)[0], row]) {
    assert.match(ui.text(node), /Informe mensual/);
    assert.doesNotMatch(ui.text(node), /Original .* →/);
  }
  assert.match(ui.text(cards(ui)[0]), /Informe mensual · Candidato #3/);
  // R41: en la tabla el candidato tiene su propia columna.
  const column = ui.nodes(matching(ui, 'eval-table')[0]).filter((n) => n.tag === 'th').findIndex((n) => n.textContent === LABELS.es.evals.colCandidate);
  assert.deepEqual(matching(ui, 'pill', row.children[column]).map((n) => n.textContent), ['#3']);
});

test('R22c, R23b: una copia sin cambios tampoco acepta eventos de activación y explica el motivo en inglés', async () => {
  const ui = client('en', boardView({ ...personal, candidates: [1], candidateChanges: { 1: 0 } }), assert.fail);
  for (const name of ['Test candidate', 'Apply candidate']) {
    await ui.click(name);
    assert.equal(ui.button(name).title, 'The copy has no changes yet');
    assert.equal(ui.button(name).disabled, true);
  }
  assert.deepEqual(ui.calls, []);
});

test('R22c: el sondeo completo pinta estados nuevos y conserva la selección mientras avanzan ambos relojes', async (t) => {
  let now = Date.parse(activeRun.current.startedAt) + 15000;
  t.mock.method(Date, 'now', () => now);
  const ui = client('es', boardView(personal), assert.fail);
  const full = { ...boardView({ ...personal, lastRun: activeRun }, [activeRun]),
    agent: { state: 'working', since: activeRun.current.startedAt, inside: [] }, harness: { live: true },
    specs: [], kpis: { tasks: {}, roles: {} }, headline: { verdict: 'none' }, next: {}, totals: { outside: {} }, flow: [], gate: { stages: [] },
    tasks: [], roles: [], notes: [], activity: [], missing: { tasks: [], roles: [] } };
  await ui.poll(full);
  const stateText = () => matching(ui, 'eval-state', cards(ui)[0])[0].children[1];
  const status = stateText();
  assert.match(status.textContent, /^En curso: .* · 0:15$/);
  assert.match(ui.text(ui.chip), /hace 15 s/);
  now += 2000;
  await ui.refresh();
  assert.equal(stateText(), status);
  assert.match(status.textContent, /0:17/);
  assert.match(ui.text(ui.chip), /hace 17 s/);
  await ui.poll({ ...full, ...boardView(personal) });
  now += 2000;
  await ui.refresh();
  assert.match(status.textContent, /0:17/);
  assert.equal(matching(ui, 'eval-run').length, 0);
});

test('R19, R22c: el detalle solo se vuelve a pedir al cambiar el estado, intento o avance, y no por otras corridas', async () => {
  let summary = { ...activeRun, current: undefined, progress: { done: 0, total: 2 } };
  const viewFor = () => boardView(personal, [summary]);
  const ui = client('es', viewFor(), () => ({ data: summary }));
  await ui.click('Detalle');
  await ui.render(viewFor());
  assert.equal(ui.calls.length, 1);
  summary = { ...summary, progress: { done: 1, total: 2 }, trials: [firstFull] };
  await ui.render(viewFor());
  assert.equal(ui.calls.length, 2);
  assert.match(ui.text(), /privada/);
  summary = { ...summary, status: 'cancelled' };
  await ui.render(viewFor());
  assert.equal(ui.calls.length, 3);
  await ui.render(viewFor());
  await ui.render(boardView(personal, [{ ...run, id: 'otra' }]));
  assert.equal(ui.calls.length, 3);
});

test('R22c: el resumen y el detalle distinguen la trayectoria vacía, los límites y una comparación parcial', async () => {
  const lastRun = { ...run, candidate: 2, evalLabel: 'Informe', comparison: { before: null, after: 0, delta: null },
    recentTrials: [{ ...firstTrial, results: [{ kind: 'agent-used', status: 'unsupported' }], outcome: 'unsupported' }] };
  const trial = { ...firstFull, trajectory: { skills: [], agents: ['one', 'two'], tools: [], turns: 1, durationMs: 3100,
    usage: { input: 13, output: 24 }, costUsd: 0 } };
  const ui = client('es', boardView({ ...personal, lastRun }, [lastRun]), () => ({ data: { ...lastRun, trials: [null, trial] } }));
  const card = cards(ui)[0];
  // R41: la tarjeta ya no repite los intentos; conserva la comparación de la copia y no inventa una medida.
  assert.doesNotMatch(ui.text(card), /no medible con:|Notas #1|\d ?% \(/);
  assert.deepEqual(matching(ui, 'eval-status', card).map((n) => n.textContent), ['Original — → copia #2 0 %']);
  assert.equal(matching(ui, 'eval-metric', matching(ui, 'eval-run')[0]).length, 0);
  await ui.click('Detalle');
  const box = matching(ui, 'eval-detail')[0];
  assert.ok(matching(ui, 'eval-meta', box)[0].textContent.startsWith('Informe · skill Notes · Codex · '));
  // El detalle cuenta lo cumplido en sus intentos: aquí solo se midió el lado «con».
  assert.deepEqual(matching(ui, 'eval-compare-row', box).map((r) => [r.children[0].textContent, r.children[2].textContent]),
    [['Con la skill', '2/2 (100 %)']]);
  assert.equal(matching(ui, 'eval-contrib', box).length, 0, 'sin línea base no se afirma un aporte');
  assert.match(ui.text(box), /Antes — · Después 0 % · Diferencia desconocido/);
  const attempt = matching(ui, 'eval-trial', box)[0];
  assert.equal(matching(ui, 'small', attempt)[0].textContent, 'Notas · Con personalización · #1');
  assert.equal(matching(ui, 'eval-verdict', attempt)[0].textContent, '✔ Cumple');
  assert.equal(matching(ui, 'label', attempt)[0].textContent, 'Comprobaciones');
  assert.equal(matching(ui, 'mono', attempt)[0].textContent,
    'Trayectoria: Skills: — · Agentes: one, two · Herramientas: — · Turnos: 1 · Tiempo: 3 s · Tokens de entrada: 13 · Tokens de salida: 24 · Coste: $0.0000');
  for (const patch of [{ candidate: undefined }, { status: 'failed' }, { comparison: null }]) {
    await ui.render(boardView({ ...personal, lastRun: { ...lastRun, ...patch } }));
    assert.doesNotMatch(ui.text(cards(ui)[0]), /Original —/);
  }
});

// T26b — variantes del historial y de la línea base en el cliente emitido.
const oldAttempt = { case: 'Notas', variant: 'with', attempt: 1, outcome: 'fail' };
async function diagnosis(trials, patch = {}, item = personal) {
  const detail = { ...run, ...patch, trials };
  const ui = client('es', boardView({ ...item, lastRun: detail }, [detail]), () => ({ data: detail }));
  await ui.click('Detalle');
  const box = matching(ui, 'eval-detail')[0];
  assert.ok(box);
  const why = matching(ui, 'eval-why', box)[0];
  const hints = matching(ui, 'eval-hints', box)[0];
  const lines = (node) => node ? ui.nodes(node).filter((n) => n.tag === 'li').map((n) => n.textContent) : [];
  return { ui, box, why, hints, causes: lines(why), tips: lines(hints), text: ui.text(box) };
}

test('R22d: fallos antiguos sin campos extra, comandos con salida y texto literal, encabezado alternativo y tiempo parcial', async () => {
  const failures = [
    { kind: 'skill-used', detail: 'report' }, { kind: 'file-contains', detail: 'NOTES.md' },
    { kind: 'output-contains', detail: 'dato' }, { kind: 'output-matches', detail: '^ab' },
    { kind: 'command', detail: 'exit 127', run: 'npm' }, { kind: 'command', detail: 'output', run: 'test' },
    { kind: 'command', detail: 'timeout', run: 'check' }, { kind: 'command', detail: 'exit 1 retry', run: 'one' },
    { kind: 'command', detail: 'other exit 3', run: 'two' }, { kind: 'judge', detail: 'falta un dato' },
    { kind: 'timeout', detail: 'timeout' }, { kind: 'agent-used' }
  ].map((r) => ({ ...r, status: 'fail' }));
  const { ui, box, why, causes, tips } = await diagnosis([{ ...oldAttempt, results: [null, ...failures] }],
    { assistant: 'session', evalLabel: 'Histórica', startedAt: null });
  assert.equal(matching(ui, 'eval-meta', box)[0].textContent, 'Histórica · skill Notes · Modo sesión · — · — · desconocido');
  assert.deepEqual(why.children.map((n) => n.tag), ['b', 'ul']);
  assert.deepEqual(causes, ['La skill report no se activó', 'No se encontró el texto en el archivo · NOTES.md',
    'La respuesta no contiene “dato”', 'La respuesta no coincide con “^ab”', 'El comando `npm` terminó con código 127',
    'La salida del comando `test` no coincide con lo esperado', 'El comando `check` agotó el tiempo',
    'Falló el comando `one`', 'Falló el comando `two`', 'El juez rechazó la respuesta · falta un dato',
    'Se agotó el tiempo', 'No delegó']);
  assert.equal(tips.length, 2);
  const checks = matching(ui, 'eval-check', box);
  assert.equal(checks.length, failures.length);
  assert.equal(checks.at(-2).textContent, '✖ se agotó el tiempo');
  assert.equal(checks[0].title, undefined);
});

test('R14, R18, R22d: al comparar, respetar expectativas negativas, la identidad del check y el intento', async () => {
  const results = [{ kind: 'agent-used', agent: 'otro' }, { kind: 'skill-used', skill: 'report' },
    { kind: 'agent-used', agent: 'editor', used: false }, { kind: 'skill-used', skill: 'report', used: false },
    { kind: 'file-exists', path: 'A' }, { kind: 'file-exists', path: 'B' }, { kind: 'file-exists', path: 'C' }]
    .map((r, id) => ({ ...r, id: 'check-' + id, status: 'fail' }));
  const withTrial = { ...oldAttempt, results };
  const without = { ...withTrial, variant: 'without', results: results.map((r, i) => {
    if (i === 4) return { ...r, status: 'unsupported' };
    if (i === 5) return { ...r, kind: 'file-matches' };
    if (i === 6) return { ...r, id: 'other' };
    return { ...r, status: i % 2 === 0 ? 'pass' : 'fail' };
  }) };
  const { causes } = await diagnosis([without, withTrial, { ...withTrial, case: 'Otra', attempt: 2, results: [results[1]] }]);
  assert.deepEqual(causes, [
    'Notas #1 · No delegó en el agente otro. Sin la skill sí delegó',
    'Notas #1 · La skill report no se activó. Sin la skill tampoco se activó',
    'Notas #1 · Delegó en el agente editor cuando no debía. Sin la skill sí pasó la comprobación',
    'Notas #1 · La skill report se activó cuando no debía. Sin la skill también falló la comprobación',
    'Notas #1 · No se encontró el archivo A', 'Notas #1 · No se encontró el archivo B', 'Notas #1 · No se encontró el archivo C',
    'Otra #2 · La skill report no se activó'
  ]);
  const badBase = { ...without, outcome: 'env-error' };
  assert.ok((await diagnosis([withTrial, badBase])).causes.every((s) => !s.includes('Sin la skill')));
});

test('R23c, R17: un comando ausente, un error sin detalle o un fallo al ejecutar no son una skill omitida', async () => {
  const cmd = { kind: 'command', run: 'abc', status: 'env-error', detail: 'command not found' };
  const skip = { kind: 'skill-used', skill: 'report', status: 'fail' };
  const bad = { ...oldAttempt, outcome: 'env-error', results: [skip, cmd] };
  // Como el estado real del tablero, el resumen de la corrida trae el motivo saneado en `envError`.
  const { ui, box, causes, tips } = await diagnosis([null, bad], { passRate: null, assistant: 'local', envError: 'command not found' });
  assert.deepEqual(causes, []);
  assert.deepEqual(tips, ['Revisa el error del entorno y vuelve a probar.']);
  assert.equal(matching(ui, 'eval-check', box)[1].textContent, '⚠ error del entorno · abc · command not found');
  // R41: el veredicto encabeza el detalle, junto a los datos de la corrida.
  const headline = (root, board = ui) => matching(board, 'eval-verdict', matching(board, 'eval-detail-head', root)[0])[0].textContent;
  assert.equal(headline(box), '⚠ No se pudo ejecutar: command not found');
  assert.match(ui.text(box), /skill Notes · local ·/);
  const none = await diagnosis([{ ...bad, results: [null, { kind: 'env', status: 'env-error' }] }], { passRate: null });
  assert.equal(headline(none.box, none.ui), '⚠ No se pudo ejecutar');
  assert.equal(matching(none.ui, 'eval-check')[0].textContent, '⚠ error del entorno');
  const failed = await diagnosis([], { status: 'failed', passRate: 0.5 });
  assert.equal(headline(failed.box, failed.ui), '⚠ No se pudo ejecutar');
  // Una corrida fallida no presume de su tasa parcial: ni en la tarjeta ni en la fila.
  const failedCard = cards(failed.ui)[0];
  assert.equal(matching(failed.ui, 'eval-state', failedCard)[0].children[1].textContent, 'No se pudo ejecutar');
  assert.doesNotMatch(failed.ui.text(failedCard) + failed.ui.text(matching(failed.ui, 'eval-run')[0].children[4]), /\d ?%/);
  // El motivo se dice una sola vez en la fila.
  const line = ui.text(matching(ui, 'eval-run')[0]);
  assert.equal(line.split('Error de entorno').length, 2);
  assert.equal(line.split('command not found').length, 2);
});

test('R18, R23c: si la respuesta cambia no afirmar que es idéntica, ni atribuir la base de otro caso', async () => {
  const a = { ...oldAttempt, outcome: 'pass', results: [{ kind: 'output-matches', pattern: '\\S', id: 'x', status: 'pass' }] };
  const no = { ...a, variant: 'without' };
  const first = { ...a, case: 'A', output: 'distinta' };
  const same = await diagnosis([first, { ...a, output: 'igual' }, { ...no, output: 'igual' }], { passRate: 1 });
  assert.match(same.tips[0], /^que responda algo · Sin la skill sí respondió igual\. Esta comprobación no distingue/);
  for (const other of [no, { ...no, output: 'otro' }, { ...no, attempt: 2 }]) {
    const { tips } = await diagnosis([a, other], { passRate: 1 });
    assert.match(tips[0], /Sin la skill también respondió/);
  }
  const check = { id: 'f', kind: 'file-exists', path: 'README', status: 'pass' };
  const { tips } = await diagnosis([{ ...no, case: 'extra' }, { ...a, results: [check] }, { ...no, results: [check] }], { passRate: 1 });
  assert.match(tips[0], /^que exista el archivo README\. Esta comprobación no distingue/);
  assert.deepEqual((await diagnosis([first, no], { passRate: 1 })).tips, []);
});

test('R22d, R23c: las pistas se acotan, no mezclan elementos ni sugieren cambiar el agente por delegar de más', async () => {
  const result = { kind: 'skill-used', skill: 'report', status: 'fail' };
  const has = { kind: 'file-exists', id: 'exists', path: 'P', status: 'pass' };
  const tr = { ...oldAttempt, autoDraft: true, results: [result, has] };
  const extra = { ...tr, case: 'negativa', results: [{ ...result, used: false }] };
  const trials = [tr, extra, { ...tr, variant: 'without' }];
  for (const item of [{ ...personal, id: 'other' }, { ...personal, kind: 'agent' }]) {
    const { ui, hints, tips } = await diagnosis(trials, {}, item);
    assert.equal(tips.length, 4);
    assert.deepEqual(hints.children.map((n) => n.tag), ['b', 'ul']);
    assert.match(tips[0], /borrador/);
    assert.match(tips[1], /acota/);
    assert.match(tips[2], /Codex no eligió/);
    assert.match(tips[3], /no distingue/);
    assert.equal(buttonsOf(ui, hints).length, 0);
  }
  const disallowed = { kind: 'agent-used', agent: 'review', used: false, status: 'fail' };
  const agent = await diagnosis([{ ...tr, autoDraft: false, results: [disallowed] }], { target: { kind: 'agent', id: 'review' } });
  assert.equal(agent.tips.length, 1);
  assert.match(agent.tips[0], /0 %/);
  const other = await diagnosis([{ ...oldAttempt, results: [{ ...result, status: 'pass' }, { kind: 'diff-empty', status: 'fail' }] }]);
  assert.doesNotMatch(other.text, /no eligió/);
  const missing = await diagnosis([{ ...oldAttempt, results: [result] }], { target: {} });
  assert.match(missing.tips[0], /cambiar la personalización/);
});

test('R22d: no mostrar veredicto al cancelar o ejecutar, y conservar los colores de los resultados recientes', async () => {
  for (const status of ['running', 'cancelled']) {
    const { ui, box } = await diagnosis([], { status, recentTrials: [firstTrial] });
    assert.equal(matching(ui, 'eval-verdict').length, 0);
    assert.equal(box.children[0].className, 'eval-detail-head');
    assert.deepEqual(box.children[0].children[0].children.map((n) => n.className), ['eval-meta']);
    // R41: las líneas «✔ con: …» de los intentos recientes se quitaron; el estado va en una pastilla con su color.
    assert.equal(matching(ui, 'eval-recent').length, 0);
    assert.doesNotMatch(ui.text(), /✔ con:|Notas #1/);
    const pill = matching(ui, 'pill', matching(ui, 'eval-run')[0].children[3])[0];
    assert.equal(pill.className, status === 'running' ? 'pill current' : 'pill mute');
    assert.equal(pill.textContent, LABELS.es.evalRunStates[status]);
  }
});

test('R17, R22d: el historial sin motivo conserva el aviso de entorno en la fila y en la tarjeta', async (t) => {
  const tr = { ...oldAttempt, outcome: 'env-error', results: [{ kind: 'env', status: 'env-error' }] };
  const root = await project(t, { [runPath(runId)]: JSON.stringify({ ...run, passRate: null, trials: [tr] }) });
  const state = await evalsStateOf(root);
  const ui = client('es', { evals: state }, () => ({ data: { ...run, passRate: null, trials: [tr] } }));
  await ui.click('Detalle');
  // R41: el veredicto encabeza el detalle y cada intento; tarjeta y fila lo dicen con su estado.
  assert.deepEqual(matching(ui, 'eval-verdict').map((n) => n.textContent), Array(2).fill('⚠ No se pudo ejecutar'));
  const card = cards(ui)[0];
  assert.equal(matching(ui, 'eval-state', card)[0].children[1].textContent, 'No se pudo ejecutar');
  assert.match(matching(ui, 'eval-state', card)[0].className, /\bt-warn\b/);
  const row = matching(ui, 'eval-run')[0];
  assert.deepEqual(matching(ui, 'pill', row.children[3]).map((n) => [n.className, n.textContent]), [['pill warn', 'Error de entorno']]);
  assert.equal(ui.text(row.children[4]).trim(), 'No se pudo ejecutar');
  assert.doesNotMatch(ui.text(row), /ejecutar.*ejecutar/i);
});

test('R19, R23c: un intento sin prompt y los prefijos citados no cuentan como borradores', async () => {
  const { isTypicalPrompt } = await import(new URL('../catalog/evals/lib/draft.mjs', import.meta.url).href);
  for (const v of [undefined, null, 5, '']) assert.equal(isTypicalPrompt(v), false);
  for (const v of ['Resuelve esta petición habitual del proyecto:', 'Handle this typical project request:']) {
    assert.equal(isTypicalPrompt(v), true);
    assert.equal(isTypicalPrompt(v.slice(0, -1)), false);
    assert.equal(isTypicalPrompt('Cita ' + v), false);
  }
});
