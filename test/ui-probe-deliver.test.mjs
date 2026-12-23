// Spec 049 (sondas de interfaz), A6 — la entrega de una spec con interfaz (R3): además de la medición, sus flujos
// sin fallos sobre ESE código. Una spec aprobada antes de que existieran las sondas ui no se bloquea (R20).
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { coherentSpec, coherentTexts } from './helpers/coherentspec.mjs';
import { commitAll, git, gitRepo, passGate, team, writeFiles } from './helpers/teamrepo.mjs';
import { missingFlows } from '../catalog/team/lib/uicheck.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';

const A = 'specs/027-checkout';
const P = TEXT.es.problems;
const ui = (name) => ({ name, req: 'R1', url: 'http://localhost/', expect: [{ visible: '#a' }] });
const FLOWS = JSON.stringify({ ui: [ui('pagar'), ui('cancelar')] });
const API = JSON.stringify({ api: [{ name: 'salud', url: 'http://localhost/x', expect: { status: 200 } }] });
const files = (probes, surface = 'ui') => coherentSpec(A, { red: false, texts: { ...coherentTexts(), 'plan.md': `# Plan\n\nCubre R1.\n\nSuperficie: ${surface}\nToca: src/checkout/**\n`, 'design.md': '# Diseño\n', ...(probes ? { 'probes.json': probes } : {}) } });
const IGNORE = '.chalc/probe-out/\n.chalc/design-out/\n.chalc/team/\n';
const RAN = [{ name: 'pagar', kind: 'ui', ok: true }, { name: 'cancelar', kind: 'ui', ok: true }];
const head = (dir) => git(dir, 'rev-parse', 'HEAD').out;
const probed = (dir, extra = {}) => writeFiles(dir, { '.chalc/probe-out/results.json': JSON.stringify({ commit: head(dir), spec: A, failures: 0, probes: RAN, ...extra }) });
const repo = async (t, probes, surface) => gitRepo(await tempDir(t, 'chalc-049-team-'), { '.gitignore': IGNORE, ...files(probes, surface) });

test('R3: faltan los flujos sin un resultado limpio, de esta spec y de este código, con todas sus sondas ui', async (t) => {
  const root = await repo(t, FLOWS);
  assert.equal(await missingFlows(root, A), true, 'sin resultado');
  const bad = [{ failures: 1 }, { spec: 'specs/999-otra' }, { commit: '' }, { commit: 'deadbeef' }, { probes: [] }, { probes: null }, { probes: [RAN[0]] }, { probes: [RAN[0], null] },
    { probes: [RAN[0], { ...RAN[1], kind: 'api' }] }, { probes: [RAN[0], { ...RAN[1], ok: false }] }];
  for (const extra of bad) { await probed(root, extra); assert.equal(await missingFlows(root, A), true, JSON.stringify(extra)); }
  await writeFiles(root, { '.chalc/probe-out/results.json': 'null' });
  assert.equal(await missingFlows(root, A), true);
  await probed(root);
  assert.equal(await missingFlows(root, A), false);
  await writeFiles(root, { 'src/checkout/pago.tsx': 'export const cambiado = 1;\n' });
  commitAll(root, 'código posterior');
  assert.equal(await missingFlows(root, A), true, 'código nuevo deja el resultado viejo');
});

test('R20: sin probes.json, o con uno sin sondas ui, no se pide nada; sin interfaz declarada, tampoco', async (t) => {
  assert.equal(await missingFlows(await repo(t, ''), A), false);
  assert.equal(await missingFlows(await repo(t, API), A), false);
  assert.equal(await missingFlows(await repo(t, FLOWS, 'ninguna'), A), false);
});

async function inDev(t, probes) {
  const base = await tempDir(t, 'chalc-049-team-');
  const root = await gitRepo(base, { '.chalc/gate.json': JSON.stringify({ language: 'es', spec: { dir: 'specs' } }), '.gitignore': IGNORE, ...files(probes) });
  await team(root, 'open', '--feature', 'pagos', A);
  await team(root, 'waves', '--feature', 'pagos');
  assert.equal((await team(root, 'start', '--spec', A)).code, 0);
  const wt = join(base, 'repo.chalc-wt', '027-checkout');
  await writeFiles(wt, { 'src/checkout/pago.tsx': 'export {};\n' });
  commitAll(wt, 'código');
  await writeFiles(wt, { '.chalc/design-out/measurements.json': JSON.stringify({ commit: head(wt), findings: 0, viewports: [] }) });
  return wt;
}
const deliver = (wt) => team(wt, 'deliver', '--spec', A);

test('R3: medida pero sin probar sus flujos, no se entrega y se dice cómo; con ellos limpios, sí', async (t) => {
  const wt = await inDev(t, FLOWS);
  await probed(wt);
  await passGate(wt, A);
  const ok = await deliver(wt);
  assert.equal(ok.code, 0, ok.text);
  const without = await inDev(t, FLOWS);
  await passGate(without, A);
  const refused = await deliver(without);
  assert.deepEqual([refused.code, refused.text.includes(P['ui-not-probed'](A))], [1, true]);
  for (const lang of ['es', 'en']) assert.ok(TEXT[lang].problems['ui-not-probed'](A).includes(`node .chalc/probe.mjs run --spec ${A}`));
});

test('R20: una spec con interfaz aprobada sin sondas ui se entrega como antes', async (t) => {
  const wt = await inDev(t, '');
  await passGate(wt, A);
  const out = await deliver(wt);
  assert.equal(out.code, 0, out.text);
});
