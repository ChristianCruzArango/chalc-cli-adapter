// Spec 044, R44–R49 (brief 42, T61). Conjuntos de datos en el tablero: acciones POST protegidas, estado que
// recibe la página y cliente sobre el DOM simulado (particiones, referencias, etiquetas del juez, importación).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { client } from './helpers/evals-client.mjs';
import { evalFromCase } from '../catalog/evals/lib/author.mjs';
import { serializeEval } from '../catalog/evals/lib/draft.mjs';
import { readEvalFile } from '../catalog/evals/lib/evalfile.mjs';
import { readLabels } from '../catalog/evals/lib/labels.mjs';
import { saveBatch, saveImportStatus } from '../catalog/evals/lib/importstore.mjs';
import { candidateSides, setsSummary } from '../catalog/live/lib/datasetview.mjs';
import { handleEvalsPost } from '../catalog/live/lib/evalsactions.mjs';
import { evalsStateOf, runDetail } from '../catalog/live/lib/evalsstate.mjs';
import { LABELS } from '../catalog/live/lib/labels.mjs';

const SKILL = { kind: 'skill', id: 'notas' };
const ID = 'skill:notas';
const RUN = '20261223-120000-abcxyz';
const SKILL_FILE = '.claude/skills/notas/SKILL.md';
const file = (name) => `evals/notas/${name}.eval.yaml`;
const CASE = { name: 'mejora', prompt: 'Prepara', expected: 'Lista', expectations: ['Cita el número'], files: {} };
const yaml = (name, split, extra = {}) => serializeEval(evalFromCase(SKILL, { ...CASE, name, ...(split && { split }), ...extra }));
const expectation = (status) => ({ id: 'expectation-1', kind: 'expectation', text: 'Cita el número', status, detail: 'cita' });
const runOf = (name, status, extra = {}) => ({
  id: RUN, status: 'done', target: SKILL, assistant: 'claude', evalFile: file(name), passRate: status === 'pass' ? 1 : 0,
  startedAt: '2026-12-23T12:00:00.000Z', finishedAt: '2026-12-23T12:01:00.000Z', progress: { done: 1, total: 1 },
  trials: [{ case: name, variant: 'with', attempt: 1, outcome: status, output: 'Salida real', results: [expectation(status)], trajectory: {} }], ...extra
});
const EPISODES = ['A', 'B'].map((x, i) => ({
  at: `2026-11-0${i + 1}T10:00:00.000Z`, source: 'skill', prompt: `Encargo ${x}`, output: `Respuesta ${x} <img src=x onerror=1>`,
  reaction: i ? null : 'eso no', suggested: i ? null : 'fail', split: i ? 'test' : 'train', decided: null
}));

async function board(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-sets-');
  await writeFiles(root, {
    [SKILL_FILE]: '---\nname: notas\ndescription: antes\n---\n', '.chalc.json': '{"target":"claude"}', '.chalc/gate.json': '{"language":"es"}',
    [file('mejora')]: yaml('mejora', 'train', { reference: { good: 'cita el 1', bad: 'no cita' } }), [file('prueba')]: yaml('prueba', 'test'), ...files
  });
  const token = '0'.repeat(64);
  const spawned = [];
  const ctx = { root, port: 1024, token, lang: async () => 'es', spawnRun: (args) => { spawned.push(args); } };
  const post = (action, data = {}, headers) => {
    const req = Readable.from([Buffer.from(JSON.stringify(data))]);
    req.headers = { 'content-type': 'application/json', host: 'localhost:1024', origin: 'http://localhost:1024', 'x-chalc-token': token, ...headers };
    return handleEvalsPost(req, action, ctx);
  };
  const skill = async () => (await evalsStateOf(root)).relevant.find((row) => row.id === 'notas');
  return { root, post, spawned, skill };
}
const runFile = (run) => ({ [`.chalc/evals-out/runs/${run.id}.json`]: JSON.stringify(run) });

test('R24, R48: las acciones de conjuntos de datos exigen Origin y token, y no hacen nada sin ellos', async (t) => {
  const { root, post, spawned } = await board(t);
  const before = await readFile(join(root, ...file('mejora').split('/')), 'utf8');
  for (const action of ['split', 'check-refs', 'label', 'import-sessions', 'import-review', 'import-accept', 'candidate']) {
    const data = { id: ID, file: file('mejora'), split: 'test', confirm: true, n: 1, k: 1 };
    assert.equal((await post(action, data, { origin: 'http://example.com' })).status, 403, action);
    assert.equal((await post(action, data, { 'x-chalc-token': '1'.repeat(64) })).status, 403, action);
  }
  assert.equal(await readFile(join(root, ...file('mejora').split('/')), 'utf8'), before);
  assert.deepEqual(spawned, []);
});

test('R44: split cambia la partición de una eval del listado', async (t) => {
  const { root, post } = await board(t);
  assert.deepEqual(await post('split', { file: file('mejora'), split: 'test' }), { status: 200, body: { ok: true, file: file('mejora'), split: 'test', trials: 3 } });
  assert.equal((await readEvalFile(root, file('mejora'))).value.split, 'test');
  for (const data of [{ file: '../x', split: 'test' }, { file: file('mejora'), split: 'dev' }, {}]) assert.equal((await post('split', data)).status, 400);
});

test('R44: aceptar una propuesta de 10 casos admite nombres y particiones elegidas', async (t) => {
  const cases = Array.from({ length: 10 }, (_, i) => ({ ...CASE, name: `caso-${i}`, split: 'train' }));
  const { root, post, skill } = await board(t, { '.chalc/evals-out/proposals/skill.notas/1.json': JSON.stringify({ item: SKILL, cases }) });
  assert.equal((await skill()).proposals.length, 1);
  const names = cases.map((c) => c.name);
  const res = await post('accept', { id: ID, n: 1, names, splits: { 'caso-1': 'test' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await readEvalFile(root, file('caso-1'))).value.split, 'test');
  assert.equal((await readEvalFile(root, file('caso-0'))).value.split, 'train');
  assert.equal((await skill()).proposals, undefined, 'una propuesta con todos sus casos aceptados no queda pendiente');
  for (const splits of [{ 'caso-1': 'x' }, { otro: 'test' }, 'x', { 'caso-1': { a: 1 } }]) assert.equal((await post('accept', { id: ID, n: 1, splits })).status, 400);
});

test('R45: check-refs pide aprobación con sus llamadas y lanza la orden exacta', async (t) => {
  const { post, spawned } = await board(t);
  const ask = await post('check-refs', { file: file('mejora') });
  assert.equal(ask.status, 400);
  assert.deepEqual([ask.body.error, ask.body.plan.runs, ask.body.plan.assistant], ['needs-approval', 2, 'claude']);
  assert.equal((await post('check-refs', { file: file('mejora'), confirm: true, revision: 'x' })).status, 409);
  assert.deepEqual(spawned, []);
  assert.equal((await post('check-refs', { file: file('mejora'), confirm: true, revision: ask.body.revision })).status, 202);
  assert.deepEqual(spawned, [['check-refs', file('mejora'), '--yes']]);
  assert.equal((await post('check-refs', { file: file('prueba') })).body.error, 'no-reference');
  assert.equal((await post('check-refs', { file: '../x' })).body.error, 'invalid-file');
});

test('R46: label guarda la opinión del usuario y el detalle la recuerda', async (t) => {
  const { root, post, skill } = await board(t, runFile(runOf('mejora', 'pass')));
  const data = { runId: RUN, case: 'mejora', variant: 'with', attempt: 1, expectation: 'expectation-1' };
  assert.equal((await runDetail(root, RUN)).trials[0].results[0].agree, undefined);
  assert.equal((await runDetail(root, RUN)).split, 'train');
  const res = await post('label', { ...data, agree: false, note: 'no la cita' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await runDetail(root, RUN)).trials[0].results[0].agree, false);
  assert.equal((await post('label', { ...data, agree: true })).status, 200);
  assert.equal((await runDetail(root, RUN)).trials[0].results[0].agree, true, 'cuenta la última respuesta');
  assert.equal((await readLabels(root, SKILL)).length, 1, 'cambiar de opinión no cuenta dos veces');
  assert.equal((await readFile(join(root, 'evals', 'notas', 'labels.jsonl'), 'utf8')).trimEnd().split('\n').length, 2, 'pero no se borra nada');
  assert.equal((await skill()).sets.labels, 1);
  for (const bad of [{ agree: 'sí' }, { runId: '../x' }, { expectation: 'otra' }, { attempt: 9 }]) assert.equal((await post('label', { ...data, agree: true, ...bad })).status, 400);
});

test('R47: import-sessions valida y lanza la orden; el estado enseña el avance', async (t) => {
  const { root, post, spawned, skill } = await board(t);
  assert.equal((await post('import-sessions', { id: ID })).status, 202);
  assert.equal((await post('import-sessions', { id: ID, assistant: 'codex', since: '2026-11-01', limit: 20 })).status, 202);
  assert.deepEqual(spawned, [['import-sessions', ID], ['import-sessions', ID, '--assistant', 'codex', '--since', '2026-11-01', '--limit', '20']]);
  for (const bad of [{ id: 'skill:nadie' }, { assistant: 'cursor' }, { assistant: 5 }, { since: 'ayer' }, { limit: 0 }, { limit: '5' }]) {
    assert.equal((await post('import-sessions', { id: ID, ...bad })).status, 400, JSON.stringify(bad));
  }
  assert.equal(spawned.length, 2);
  await saveImportStatus(root, SKILL, { status: 'running', startedAt: new Date().toISOString(), file: 1, files: 3 });
  assert.equal((await skill()).imported.status, 'running');
  await saveImportStatus(root, SKILL, { status: 'running', startedAt: '2020-01-01T00:00:00.000Z' });
  assert.equal((await skill()).imported.status, 'failed', 'una importación cortada no queda en curso para siempre');
});

test('R47: revisar y aceptar episodios desde el tablero, sin IA ni procesos', async (t) => {
  const { root, post, spawned, skill } = await board(t);
  assert.equal((await saveBatch(root, SKILL, { assistant: 'claude', createdAt: '2026-12-23T00:00:00.000Z', stats: {}, episodes: EPISODES, activation: { used: ['a'], unused: [] } })).n, 1);
  await saveImportStatus(root, SKILL, { status: 'done', n: 1, total: 2, pending: 2 });
  const review = await post('import-review', { id: ID, n: 1 });
  assert.equal(review.status, 200);
  assert.deepEqual(review.body.episodes.map((e) => [e.k, e.prompt, e.suggested, e.split]), [[1, 'Encargo A', 'fail', 'train'], [2, 'Encargo B', null, 'test']]);
  const form = { split: 'train', name: 'real-a', prompt: 'Encargo A', expectations: ['Cita'] };
  const empty = await post('import-accept', { id: ID, n: 1, k: 1, verdict: 'bad', form: { ...form, expectations: [] } });
  assert.deepEqual([empty.status, empty.body], [400, { error: 'invalid-form', errors: [{ field: 'expectations', code: 'required' }] }]);
  const ok = await post('import-accept', { id: ID, n: 1, k: 1, verdict: 'bad', form });
  assert.deepEqual([ok.status, ok.body], [200, { ok: true, file: file('real-a') }]);
  assert.deepEqual((await post('import-review', { id: ID, n: 1 })).body.episodes.map((e) => e.k), [2], 'el decidido ya no se ofrece y el número se conserva');
  assert.equal((await skill()).imported.pending, 1);
  assert.equal((await post('import-accept', { id: ID, n: 1, k: 2, verdict: 'discard' })).status, 200);
  assert.equal((await post('import-review', { id: ID, n: 7 })).body.error, 'no-import');
  assert.equal((await post('import-accept', { id: ID, n: 1, k: 2, verdict: 'good', form: 'x' })).status, 400);
  assert.deepEqual(spawned, []);
});

async function withCandidate(t, runs = {}) {
  const ctx = await board(t, {
    [`.chalc/evals-out/candidates/skill.notas/1/${SKILL_FILE}`]: '---\nname: notas\ndescription: después\n---\n', ...runs
  });
  return ctx;
}
const compared = (name, id, before, after) => runFile({ ...runOf(name, after ? 'pass' : 'fail'), id, candidate: 1, comparison: { before, after, delta: after - before } });

test('R44, R49: candidate planifica por partición y corre todas las evals del elemento', async (t) => {
  const { post, spawned } = await withCandidate(t);
  const ask = await post('candidate', { id: ID, n: 1 });
  assert.equal(ask.body.error, 'needs-approval', JSON.stringify(ask.body));
  assert.deepEqual(ask.body.plan.splits, { train: { cases: 1, trials: 1 }, test: { cases: 1, trials: 3 } });
  assert.equal((await post('candidate', { id: ID, n: 1, confirm: true, revision: ask.body.revision })).status, 202);
  assert.deepEqual(spawned, [['candidate', ID, '1', '--yes']]);
  for (const bad of [{ n: 9 }, { n: 2 }, { id: 'skill:nadie' }]) assert.equal((await post('candidate', { id: ID, n: 1, ...bad, confirm: true })).status, 400);
});

test('R44: aplicar una mejora que no generaliza exige una confirmación adicional', async (t) => {
  const { root, post } = await withCandidate(t, {
    ...compared('mejora', '20261223-120001-aaaaaa', 0, 1), ...compared('prueba', '20261223-120002-bbbbbb', 1, 0)
  });
  const ask = await post('apply', { id: ID, n: 1 });
  assert.equal(ask.body.error, 'needs-approval');
  assert.deepEqual([ask.body.comparison.verdict, ask.body.comparison.train.after, ask.body.comparison.test.after], ['not-general', 1, 0]);
  const refused = await post('apply', { id: ID, n: 1, confirm: true, revision: ask.body.revision });
  assert.deepEqual([refused.status, refused.body.error], [400, 'not-general']);
  assert.match(await readFile(join(root, ...SKILL_FILE.split('/')), 'utf8'), /antes/);
  assert.equal((await post('apply', { id: ID, n: 1, confirm: true, revision: ask.body.revision, force: true })).status, 200);
  assert.match(await readFile(join(root, ...SKILL_FILE.split('/')), 'utf8'), /después/);
});

test('R44: «Mejorar con IA» rechaza una corrida de un caso de prueba y sin corrida elige la de mejora', async (t) => {
  const { post, spawned } = await board(t, { ...runFile(runOf('mejora', 'fail')), ...runFile({ ...runOf('prueba', 'fail'), id: '20261223-130000-abcxyz' }) });
  assert.equal((await post('improve-ai', { id: ID, runId: '20261223-130000-abcxyz' })).body.error, 'test-run');
  const ask = await post('improve-ai', { id: ID });
  assert.equal(ask.body.error, 'needs-approval');
  assert.equal((await post('improve-ai', { id: ID, confirm: true, revision: ask.body.revision })).status, 202);
  assert.deepEqual(spawned, [['improve', ID, '--ai', '--run', RUN, '--yes']]);
});

test('R48: el estado resume particiones, etiquetas, juez y referencias', async (t) => {
  const labels = Array.from({ length: 10 }, (_, i) => JSON.stringify({ expectation: `e${i}`, output: 'o', ai: 'pass', human: i < 5 ? 'pass' : 'fail', note: '', split: 'dev', at: '2026-12-01T00:00:00.000Z' })).join('\n');
  const { skill } = await board(t, { 'evals/notas/labels.jsonl': `${labels}\n`, [file('vieja')]: yaml('vieja') });
  const { sets } = await skill();
  assert.deepEqual([sets.train, sets.test, sets.labels, sets.partitioned], [1, 2, 10, true]);
  assert.deepEqual([sets.judge.agreement, sets.judge.unreliable], [0.5, true]);
  assert.deepEqual(sets.files[file('mejora')], { split: 'train', references: 2 });
  assert.deepEqual(sets.files[file('vieja')], { split: 'test', references: 0 });
});

test('R48: setsSummary y candidateSides deciden qué se enseña', () => {
  const sets = (extra) => ({ train: 1, test: 2, labels: 3, partitioned: true, judge: { count: 3, agreement: 1, unreliable: false }, files: {}, ...extra });
  assert.equal(setsSummary({}), null);
  assert.deepEqual(setsSummary({ sets: sets() }), { train: 1, test: 2, labels: 3, judge: 'few', refs: 'none' });
  assert.equal(setsSummary({ sets: sets({ judge: { count: 10, agreement: 0.9, unreliable: false } }) }).judge, 'ok');
  assert.equal(setsSummary({ sets: sets({ judge: { count: 10, agreement: 0.5, unreliable: true } }) }).judge, 'unreliable');
  assert.equal(setsSummary({ sets: sets({ judge: { count: 0, agreement: null, unreliable: false } }) }).judge, 'none');
  assert.equal(setsSummary({ sets: sets({ files: { a: { refs: 'ok' }, b: {} } }) }).refs, 'ok');
  assert.equal(setsSummary({ sets: sets({ files: { a: { refs: 'ok' }, b: { refs: 'eval-mal-planteada' } } }) }).refs, 'bad');
  const item = { ...SKILL, sets: sets({ files: { a: { split: 'train' }, b: { split: 'test' } } }) };
  const run = (evalFile, before, after, finishedAt = '2', extra = {}) => ({ status: 'done', candidate: 1, target: SKILL, evalFile, finishedAt, comparison: { before, after }, ...extra });
  const seen = candidateSides(item, 1, [run('a', 0, 1), run('a', 0, 0, '1'), run('b', 1, 0), run('b', 0, 1, '3', { candidate: 2 }), run('z', 0, 1)]);
  assert.deepEqual([seen.verdict, seen.train.after, seen.test.after], ['not-general', 1, 0], 'la última de cada eval, solo de ese candidato');
  assert.equal(candidateSides(item, 3, []), null);
});

// ── cliente ───────────────────────────────────────────────────────────────────────────────────────
const NOW = new Date().toISOString();
function view(extra = {}, runs = []) {
  const files = [file('mejora'), file('prueba')];
  const item = { ...SKILL, name: 'notas', evals: 2, evalFiles: files, lastRun: runs[0] ?? null, candidates: [],
    sets: { train: 1, test: 1, labels: 4, partitioned: true, judge: { count: 4, agreement: 0.75, tpr: 1, tnr: 0.5, unreliable: false },
      files: { [files[0]]: { split: 'train', references: 2, refs: 'ok' }, [files[1]]: { split: 'test', references: 0 } } }, ...extra };
  return { evals: { relevant: [item], generic: [], runs } };
}
const tagged = (ui, cls, root) => ui.nodes(root).filter((n) => n.className?.split(' ').includes(cls));
const dialog = (ui) => ui.nodes().find((n) => n.attributes?.role === 'dialog');
const S = (lang) => LABELS[lang].evalSets;
const summary = (over = {}) => ({ id: RUN, target: SKILL, evalFile: file('mejora'), assistant: 'claude', status: 'done', progress: { done: 1, total: 1 },
  passRate: 0, startedAt: NOW, finishedAt: NOW, criteria: { source: 'expectations', with: { passed: 0, total: 1 }, without: { passed: 0, total: 0 } }, ...over });

test('R48: la tarjeta dice cuántos casos hay de cada tipo, el estado del juez y el de las referencias', () => {
  for (const lang of ['es', 'en']) {
    const ui = client(lang, view(), () => ({ data: {} }));
    const chips = tagged(ui, 'eval-sets')[0];
    const words = ui.text(chips);
    const fill = (template, n) => template.replace('{n}', n);
    for (const text of [fill(S(lang).train, 1), fill(S(lang).test, 1), fill(S(lang).labels, 4), S(lang).judgeFew, S(lang).refsOk]) assert.ok(words.includes(text), `${lang}: ${text} en ${words}`);
    const bad = view();
    bad.evals.relevant[0].sets.judge = { count: 12, agreement: 0.5, unreliable: true };
    bad.evals.relevant[0].sets.files[file('mejora')].refs = 'eval-mal-planteada';
    ui.render(bad);
    const next = ui.text(tagged(ui, 'eval-sets')[0]);
    assert.ok(next.includes(S(lang).judgeBad) && next.includes(S(lang).refsBad), next);
  }
});

test('R44, R45: la lista de evals cambia la partición y comprueba las referencias con aprobación', async () => {
  const ui = client('es', view(), (url, body) => (url.endsWith('check-refs') && !body.confirm
    ? { status: 400, data: { error: 'needs-approval', plan: { assistant: 'claude', runs: 2, costEstimate: null }, revision: 'r' } } : { data: { ok: true } }));
  const [select] = tagged(ui, 'eval-split');
  assert.equal(select.value, 'train');
  select.value = 'test';
  await select.change();
  assert.deepEqual(ui.calls.at(-1), ['/evals/split', { file: file('mejora'), split: 'test' }]);
  assert.equal(ui.nodes().filter((n) => n.tag === 'button' && n.textContent === S('es').checkRefs).length, 1, 'solo la eval con referencias');
  await ui.click(S('es').checkRefs);
  assert.ok(dialog(ui));
  await ui.click(LABELS.es.evals.confirmAi);
  assert.deepEqual(ui.calls.at(-1), ['/evals/check-refs', { file: file('mejora'), confirm: true, revision: 'r' }]);
});

test('R44: la propuesta deja elegir la partición de cada caso', async () => {
  const rows = [{ ...CASE, name: 'uno', split: 'train' }, { ...CASE, name: 'dos', split: 'test' }];
  const ui = client('es', view({ proposals: [{ n: 1, cases: ['uno', 'dos'] }] }), (url) => (url.endsWith('review') ? { data: { cases: rows, revision: 'r' } } : { data: { ok: true } }));
  await ui.click(LABELS.es.evals.review);
  const selects = tagged(ui, 'eval-split', dialog(ui));
  assert.deepEqual(selects.map((s) => s.value), ['train', 'test']);
  selects[0].value = 'test';
  selects[0].change();
  await ui.click(LABELS.es.evals.acceptAll);
  assert.deepEqual(ui.calls.at(-1), ['/evals/accept', { id: ID, n: 1, revision: 'r', splits: { uno: 'test' } }]);
});

test('R44, R45: el formulario a mano ofrece partición y respuestas de referencia, y no los pierde al editar', async () => {
  const s = S('es');
  const form = { name: 'mejora', prompt: 'Prepara', expected: '', expectations: ['Cita'], files: [], checks: [], usesTarget: true, baseline: true, trials: 1, split: 'train', referenceGood: 'cita el 1' };
  const ui = client('es', view(), (url, body) => (url.endsWith('/form') ? { data: { id: ID, revision: 'r', form } } : { data: { file: body.file } }));
  await ui.nodes().find((n) => n.tag === 'button' && n.textContent === LABELS.es.evals.edit).click();
  const split = tagged(ui, 'eval-form-split', dialog(ui))[0];
  const [good, bad] = tagged(ui, 'eval-reference', dialog(ui));
  assert.deepEqual([split.value, good.value, bad.value], ['train', 'cita el 1', '']);
  bad.value = 'no cita';
  await ui.click(LABELS.es.evalForm.save);
  const [url, sent] = ui.calls.find(([path]) => path === '/evals/edit');
  assert.equal(url, '/evals/edit');
  assert.deepEqual([sent.form.split, sent.form.referenceGood, sent.form.referenceBad], ['train', 'cita el 1', 'no cita']);
  assert.ok(s.splitUnset && s.references);
});

test('R46: cada expectativa calificada pregunta «¿De acuerdo?» y recuerda la respuesta', async () => {
  const run = summary();
  let agree;
  const detail = () => ({ ...run, split: 'train', trials: [{ ...runOf('mejora', 'fail').trials[0], results: [{ ...expectation('fail'), ...(agree !== undefined && { agree }) }] }] });
  const ui = client('es', view({}, [run]), (url, body) => {
    if (url.endsWith('label')) { agree = body.agree; return { data: { ok: true, metrics: {} } }; }
    return { data: detail() };
  });
  await ui.click(LABELS.es.evals.detail);
  assert.ok(ui.text(tagged(ui, 'eval-agree')[0]).includes(S('es').agree));
  await ui.click(S('es').agreeNo);
  assert.deepEqual(ui.calls.find(([url]) => url.endsWith('label')), ['/evals/label', { runId: RUN, case: 'mejora', variant: 'with', attempt: 1, expectation: 'expectation-1', agree: false }]);
  const pressed = ui.nodes(tagged(ui, 'eval-agree')[0]).filter((n) => n.attributes?.['aria-pressed'] === 'true');
  assert.deepEqual(pressed.map((n) => n.textContent), [S('es').agreeNo]);
});

test('R44: el detalle de un caso de prueba no ofrece mejorar con sus fallos', async () => {
  const run = summary({ evalFile: file('prueba') });
  const ui = client('es', view({}, [run]), () => ({ data: { ...run, split: 'test', trials: runOf('prueba', 'fail').trials } }));
  await ui.click(LABELS.es.evals.detail);
  const box = tagged(ui, 'eval-detail')[0];
  assert.ok(!ui.nodes(box).some((n) => n.tag === 'button' && n.textContent === LABELS.es.evals.improveAi));
  assert.ok(ui.text(box).includes(S('es').heldOut));
});

test('R47: importar, ver el avance y decidir un episodio; el contenido se pinta como texto', async () => {
  const s = S('es');
  const ui = client('es', view(), (url) => {
    if (url.endsWith('import-review')) return { data: { assistant: 'claude', stats: {}, activation: { used: 1, unused: 2 }, episodes: EPISODES.map((e, i) => ({ ...e, k: i + 1 })) } };
    return { data: { ok: true, file: 'evals/notas/real.eval.yaml' } };
  });
  await ui.click(s.importOpen);
  assert.ok(ui.text(dialog(ui)).includes(s.importPrivacy));
  await ui.click(s.importStart);
  assert.deepEqual(ui.calls.at(-1), ['/evals/import-sessions', { id: ID }]);
  ui.render(view({ imported: { status: 'running', file: 1, files: 3 } }));
  assert.ok(ui.text().includes(s.importRunning.replace('{file}', 1).replace('{files}', 3)));
  ui.render(view({ imported: { status: 'done', n: 2, total: 2, pending: 2 } }));
  await ui.click(s.importReview);
  assert.deepEqual(ui.calls.at(-1), ['/evals/import-review', { id: ID, n: 2 }]);
  const box = () => dialog(ui);
  const words = ui.text(box());
  for (const text of ['Encargo A', '<img src=x onerror=1>', 'eso no', s.suggestedFail, s.versioned]) assert.ok(words.includes(text), text);
  const [first] = tagged(ui, 'eval-episode', box());
  const name = ui.nodes(first).find((n) => n.tag === 'input' && n.className.includes('mono'));
  name.value = 'real';
  const expect = ui.nodes(first).find((n) => n.tag === 'textarea' && n.className.includes('eval-expect'));
  expect.value = 'Cita el número\n\nNo inventa';
  await ui.nodes(first).find((n) => n.tag === 'button' && n.textContent === s.accept).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/import-accept', { id: ID, n: 2, k: 1, verdict: 'bad',
    form: { split: 'train', name: 'real', prompt: 'Encargo A', expectations: ['Cita el número', 'No inventa'] } }]);
  assert.equal(tagged(ui, 'eval-episode', box()).length, 1, 'el decidido desaparece de la lista');
  await ui.nodes(box()).find((n) => n.tag === 'button' && n.textContent === s.discard).click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/import-accept', { id: ID, n: 2, k: 2, verdict: 'discard' }]);
});

test('R44: probar un candidato en todos los casos y la confirmación adicional si no generaliza', async () => {
  const s = S('es');
  const sides = { train: { before: 0, after: 1 }, test: { before: 1, after: 0.5 }, verdict: 'not-general' };
  const plan = { assistant: 'claude', runs: 8, cases: 2, trials: 4, judgeRuns: 8, costEstimate: null, splits: { train: { cases: 1, trials: 1 }, test: { cases: 1, trials: 3 } } };
  const ui = client('es', view({ candidates: [1], candidateChanges: { 1: 1 } }), (url, body) => {
    if (body.confirm) return { data: { ok: true } };
    return { status: 400, data: url.endsWith('apply') ? { error: 'needs-approval', diff: [{ path: 'x', status: 'modified', diff: '+a' }], revision: 'd', comparison: sides } : { error: 'needs-approval', plan, revision: 'p' } };
  });
  await ui.click(LABELS.es.evals.viewImprovement);
  await ui.click(s.runAll);
  assert.ok(ui.text(dialog(ui)).includes('1 de mejora × 1 intento · 1 de prueba × 3 intentos'), ui.text(dialog(ui)));
  await ui.click(LABELS.es.evals.confirmRun);
  assert.deepEqual(ui.calls.at(-1), ['/evals/candidate', { id: ID, n: 1, confirm: true, revision: 'p' }]);
  await ui.click(LABELS.es.evals.viewImprovement);
  await ui.click(LABELS.es.evals.apply);
  const words = ui.text(dialog(ui));
  assert.ok(words.includes('En casos de mejora: antes 0 % → después 100 %') && words.includes('En casos nuevos: antes 100 % → después 50 %'), words);
  assert.ok(words.includes(s.notGeneral));
  const confirm = ui.button(LABELS.es.evals.confirmApply);
  assert.equal(confirm.disabled, true);
  const box = ui.nodes(dialog(ui)).find((n) => n.type === 'checkbox');
  box.checked = true;
  box.change();
  assert.equal(confirm.disabled, false);
  await confirm.click();
  assert.deepEqual(ui.calls.at(-1), ['/evals/apply', { id: ID, n: 1, revision: 'd', force: true, confirm: true }]);
});

test('R48: los textos de los conjuntos de datos tienen las mismas claves en es y en', () => {
  assert.deepEqual(Object.keys(S('es')).sort(), Object.keys(S('en')).sort());
  for (const key of Object.keys(S('es'))) assert.ok(typeof S('es')[key] === 'string' && S('es')[key] && S('en')[key], key);
  assert.equal(existsSync(new URL('../catalog/live/lib/eval-dataset-labels.mjs', import.meta.url)), true);
});
