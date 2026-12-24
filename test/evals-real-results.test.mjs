// Spec 044, T34–T36. El porcentaje de expectativas es independiente del veredicto del intento.
import test from 'node:test';
import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { cli, fake, file, item, post, project, value } from './helpers/evals-real.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { client } from './helpers/evals-client.mjs';
import { readRun } from '../catalog/evals/lib/runstore.mjs';
import { evalsStateOf, runDetail } from '../catalog/live/lib/evalsstate.mjs';
import { LABELS } from '../catalog/live/lib/page.mjs';

const find = (ui, cls) => ui.nodes().find(n => n.className === cls);
const history = (id, patch) => ({
  [posix.join('.chalc', 'evals-out', 'runs', id + '.json')]: JSON.stringify({ id, target: item, assistant: 'claude',
    evalFile: file, status: 'done', passRate: 0, startedAt: '2026-12-22T19:00:00Z', finishedAt: '2026-12-22T19:01:00Z', ...patch })
});

for (const lang of ['es', 'en']) {
  test('R37, R38: CLI, tarjeta, fila y detalle explican el 0 % y el aporte, ' + lang, async t => {
    const root = await project(t, value, lang);
    const res = await cli(root, await fake(t), 'run', file, '--yes');
    assert.equal(res.code, 0, res.text);
    const evals = await evalsStateOf(root);
    const data = await runDetail(root, evals.runs[0].id);
    assert.equal(data.passRate, 0);
    const ui = client(lang, { evals }, () => ({ data }));
    await ui.click(LABELS[lang].evals.detail);
    assert.match(res.text, lang === 'es' ? /Expectativas cumplidas: con 2\/3 \(67 %\) · sin 1\/3 \(33 %\) · la personalización aporta \+33 puntos/
      : /Expectations met: with 2\/3 \(67%\) · without 1\/3 \(33%\).*\+33 points/);
    assert.match(res.text, /Pide veredicto/);
    assert.match(res.text, lang === 'es' ? /Coste de IA: \$3[.,]50/ : /AI cost: \$3\.50/);
    // R41: el tablero dice lo mismo con su diseño nuevo — estado en la tarjeta, métrica y coste en la fila,
    // barras comparadas en el detalle — y la expectativa fallida se lee en la tabla del detalle.
    const [card, row, detail] = ['eval-card', 'eval-run', 'eval-detail'].map(cls => ui.text(find(ui, cls)));
    assert.match(card, lang === 'es' ? /Aporta \+33 pts \(con 67 % · sin 33 %\)/ : /Adds \+33 pts \(with 67% · without 33%\)/);
    assert.match(row, lang === 'es' ? /con 67 % · sin 33 % · \+33/ : /with 67% · without 33% · \+33/);
    assert.match(row, /\$3[.,]50/);
    for (const part of lang === 'es' ? [/Con la skill +2\/3 \(67 %\)/, /Sin la skill +1\/3 \(33 %\)/, /La skill aporta \+33 pts/]
      : [/With the skill +2\/3 \(67%\)/, /Without the skill +1\/3 \(33%\)/, /The skill adds \+33 pts/]) assert.match(detail, part);
    assert.match(detail, /Pide veredicto/);
    assert.match(detail, lang === 'es' ? /Coste de IA: \$3[.,]50/ : /AI cost: \$3\.50/);
    for (const output of [card, row, detail]) assert.doesNotMatch(output, /\b0 ?%/, 'el 0 % de intentos ya no se presenta como resultado');
    assert.doesNotMatch(res.text, /Cita/);
  });
}

test('R37, R38: lectura de corridas anteriores, sin duplicar fallos ni contar lo no medible', async t => {
  const root = await project(t);
  const result = (status, text) => ({ kind: 'expectation', status, text });
  const tr = { variant: 'with', outcome: 'fail', trajectory: { costUsd: 1 },
    results: [result('fail', '<img>'), result('pass', 'pasa'), result('unsupported', 'no'), { kind: 'judge', status: 'pass' }] };
  await writeFiles(root, history('20261222-190000-abc123', { trials: [tr, tr, { ...tr, outcome: 'env-error' }] }));
  const evals = await evalsStateOf(root);
  const data = await runDetail(root, evals.runs[0].id);
  const ui = client('es', { evals }, assert.fail);
  // R41: sin línea base la tarjeta dice el cumplimiento sin comparar y el coste parcial va en la fila.
  const text = ui.text(find(ui, 'eval-card'));
  assert.match(text, /Cumple 50 % \(sin comparar\)/);
  assert.doesNotMatch(text, /[Aa]porta|sin \d+ ?%/);
  const row = find(ui, 'eval-run');
  assert.match(ui.text(row), /con 50 %/);
  const cost = ui.nodes(row).find(n => n.className === 'eval-cost-cell');
  assert.match(cost.textContent, /^≥ \$3[.,]00$/);
  assert.match(cost.title, /Coste de IA: al menos \$3[.,]00/);
  // El fallo repetido en dos intentos se lista una sola vez, como texto, en la tabla del detalle.
  const detail = client('es', { evals }, () => ({ data }));
  await detail.click(LABELS.es.evals.detail);
  const table = detail.nodes(find(detail, 'eval-detail')).find(n => n.tag === 'tbody');
  assert.equal(detail.text(table).split('<img>').length, 2);
  assert.match(detail.text(find(detail, 'eval-compare')), /2\/4 \(50 %\)/);
});

test('R38: suma una vez asistente, rúbrica y expectativas, conserva el agregado anterior', async t => {
  const root = await project(t);
  const out = await cli(root, await fake(t), 'run', file, '--yes');
  assert.equal(out.code, 0);
  const run = await readRun(root, (await evalsStateOf(root)).runs[0].id);
  for (const trial of run.trials) {
    assert.deepEqual(trial.cost, { assistant: 1, grading: 0.75 });
    assert.equal(trial.trajectory.costUsd, 1.75);
  }
  assert.equal(run.costUsd, 3.5);
  assert.equal(run.costPartial, false);
});

test('R38: coste parcial aun con una de dos revisiones conocidas, cero real y desconocido', async t => {
  for (const [costs, total, grading, label] of [
    [[1, null, 0.5], 1.5, 0.5, 'al menos $1.50'], [[null, null, null], null, null, 'desconocido'],
    [[0, 0, 0], 0, 0, '$0.00'], [[null, 1, 2], 3, 3, 'al menos $3.00']
  ]) {
    const root = await project(t, { ...value, baseline: false });
    const res = await cli(root, await fake(t, costs), 'run', file, '--yes');
    assert.ok(res.text.includes('Coste de IA: ' + label), res.text);
    const run = await readRun(root, (await evalsStateOf(root)).runs[0].id);
    assert.equal(run.costUsd, total);
    assert.deepEqual(run.trials[0].cost, { assistant: costs[0], grading });
  }
});

test('R38: ambos planes priorizan la eval, luego el mismo tipo e id y asistente, sin volver a sumar el juez', async t => {
  const root = await project(t);
  const check = async expected => {
    const plan = await post(root);
    assert.equal(plan.body.costEstimate, expected);
    const res = await cli(root, null, 'run', file);
    assert.ok(res.text.includes('Coste estimado: ' + (expected == null ? 'desconocido' : '$' + expected.toFixed(4))), res.text);
  };
  const expensive = [{ trajectory: { costUsd: 101 } }];
  await writeFiles(root, {
    ...history('20261222-190000-abc111', { trials: expensive, target: { ...item, kind: 'agent' } }),
    ...history('20261222-190000-abc112', { trials: expensive, target: { ...item, id: 'otra' } }),
    ...history('20261222-190000-abc113', { trials: expensive, assistant: 'codex' }),
    ...history('20261222-190000-abc114', { trials: expensive, status: 'running' })
  });
  await check(null);
  await writeFiles(root, history('20261222-190000-abc115', { evalFile: 'otra', trials: [{ trajectory: { costUsd: 3 } }] }));
  await check(6);
  await writeFiles(root, history('20261222-190000-abc116', {
    trials: [{ cost: { assistant: 1, grading: 0.5 }, trajectory: { costUsd: 1.5 } }, { trajectory: { costUsd: 2 } }] }));
  await check(3.5);
});

test('R38: el plan advierte del mínimo histórico y la tarjeta identifica el importe desconocido', async t => {
  const root = await project(t);
  const unknown = { case: 'a', outcome: 'fail', variant: 'with', results: [], cost: { assistant: null, grading: 0 } };
  await writeFiles(root, history('20261222-190000-abc119', { trials: [unknown] }));
  const ui = client('es', { evals: await evalsStateOf(root) }, assert.fail);
  // R41: el importe va en la fila de la corrida; desconocido se dice, no se deja en blanco.
  const cost = ui.nodes(find(ui, 'eval-run')).find(n => n.className === 'eval-cost-cell mute');
  assert.equal(cost.textContent, 'desconocido');
  assert.equal(cost.title, 'Coste de IA: desconocido');
  await writeFiles(root, history('20261222-190000-abc120', {
    trials: [{ ...unknown, cost: { assistant: 1, grading: null } }] }));
  assert.match((await cli(root, null, 'run', file)).text, /Coste estimado: al menos \$2\.0000/);
  const plan = await post(root);
  const panel = client('en', { evals: await evalsStateOf(root) }, () => ({ data: plan.body }));
  await panel.click(LABELS.en.evals.run);
  // R41: el coste va destacado en la ventana de aprobación, con dos decimales.
  assert.match(panel.text(find(panel, 'eval-cost')), /Estimated cost +at least \$2\.00/);
});
