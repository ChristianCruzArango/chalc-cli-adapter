// Spec 049 (paquete de evidencia), B4 — la entrega deja su paquete (R5) y lo nombra en el registro del equipo. Vale
// con cualquier asistente (R21) y también en un proyecto equipado antes de que `.chalc/evidence/` se ignorara.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, git, gitRepo, passGate, specFiles, team, writeFiles } from './helpers/teamrepo.mjs';
import { packetProblem, readPacket } from '../catalog/team/lib/packet.mjs';
import { appendEvent, readLedger } from '../catalog/team/lib/ledger.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';
import { LOCAL_IGNORES } from '../lib/gitignore-local.mjs';

const A = 'specs/027-checkout';
const REL = '.chalc/evidence/027-checkout.json';
const IGNORED = '.chalc/team/\n.chalc/evidence/\n';
const OLD = '.chalc/team/\n';

async function inDev(t, { ignore = IGNORED, extra = {} } = {}) {
  const base = await tempDir(t, 'chalc-049-entrega-');
  const root = await gitRepo(base, { '.chalc/gate.json': JSON.stringify({ language: 'es', spec: { dir: 'specs' } }), '.gitignore': ignore, ...specFiles('027-checkout', { touches: ['src/checkout/**'] }), ...extra });
  await team(root, 'open', '--feature', 'pagos', A);
  await team(root, 'waves', '--feature', 'pagos');
  assert.equal((await team(root, 'start', '--spec', A)).code, 0);
  const wt = join(base, 'repo.chalc-wt', '027-checkout');
  await change(wt, 1);
  return { root, wt };
}
async function change(wt, n) {
  await writeFiles(wt, { 'src/checkout/pago.ts': `export const n = ${n};\n` });
  commitAll(wt, `código ${n}`);
  await passGate(wt, A);
}
const deliver = (wt) => team(wt, 'deliver', '--spec', A);
const deliveries = async (root) => (await readLedger(root)).filter((e) => e.type === 'delivered');

test('R5: al entregar queda el paquete, su huella en el registro y su archivo en el mensaje', async (t) => {
  const { root, wt } = await inDev(t);
  const head = git(wt, 'rev-parse', 'HEAD').out;
  const measured = git(wt, 'rev-parse', 'HEAD~1').out;
  assert.deepEqual(await deliver(wt), { code: 0, text: TEXT.es.delivered(A, head, REL) });
  const packet = await readPacket(wt, A);
  assert.deepEqual([packet.commit, packet.gate], [head, { verdict: 'pass', score: 92, head: measured }]);
  assert.deepEqual(packet.files, ['.chalc/gate.md', '.chalc/gate.state.json', `${A}/tasks.md`, 'src/checkout/pago.ts']);
  assert.deepEqual((await deliveries(root)).map((e) => [e.head, e.packet]), [[head, packet.digest]]);
  assert.equal(await packetProblem(wt, A, { delivered: packet.digest }), '');
  assert.equal(git(wt, 'status', '--porcelain').out, '');
  for (const lang of ['es', 'en']) assert.ok(TEXT[lang].delivered(A, head, REL).includes(REL), lang);
});

for (const [name, ignore] of [['ignorado', IGNORED], ['sin ignorar (equipado con una versión anterior)', OLD]]) {
  test(`R5, R7: con el paquete ${name}, un rechazo y una segunda entrega dejan uno nuevo`, async (t) => {
    const { root, wt } = await inDev(t, { ignore });
    assert.equal((await deliver(wt)).code, 0);
    const first = await readPacket(wt, A);
    await appendEvent(root, { type: 'reviewed', spec: A, role: 'revisor', ok: false, findings: 1, summary: 'x' });
    assert.equal((await team(root, 'rework', '--spec', A)).code, 0);
    // El paquete que ya está en disco no es trabajo sin commitear: no impide entregar otra vez.
    assert.equal((await deliver(wt)).code, 0);
    await appendEvent(root, { type: 'reviewed', spec: A, role: 'revisor', ok: false, findings: 1, summary: 'x' });
    assert.equal((await team(root, 'rework', '--spec', A)).code, 0);
    // Aquí `commitAll` commitea también el paquete si no está ignorado: sigue siendo evidencia, no alcance.
    await change(wt, 2);
    assert.equal(await packetProblem(wt, A), 'stale');
    const again = await deliver(wt);
    assert.equal(again.code, 0, again.text);
    assert.equal(await packetProblem(wt, A), '');
    assert.notEqual((await readPacket(wt, A)).digest, first.digest);
    assert.equal((await deliveries(root)).at(-1).packet, (await readPacket(wt, A)).digest);
  });
}

test('R5: en la carpeta del paquete, lo que no es un paquete sigue contando como cambio sin commitear o fuera de alcance', async (t) => {
  const { wt } = await inDev(t, { ignore: OLD });
  await writeFiles(wt, { '.chalc/evidence/x.js': 'x' });
  assert.equal((await deliver(wt)).text, TEXT.es.problems['dirty-tree'](A));
  commitAll(wt, 'colado');
  assert.equal((await deliver(wt)).text, `${TEXT.es.problems['out-of-scope'](A)}\n  - .chalc/evidence/x.js`);
  await rm(join(wt, '.chalc', 'evidence', 'x.js'));
  await writeFiles(wt, { 'src/checkout/pago.ts': 'sin commitear' });
  assert.equal((await deliver(wt)).text, TEXT.es.problems['dirty-tree'](A));
});

test('R5: una entrega que se niega no deja paquete; una que no puede escribirlo no se registra', async (t) => {
  const { root, wt } = await inDev(t);
  await writeFiles(wt, { 'src/otro.ts': '' });
  commitAll(wt, 'fuera');
  assert.equal((await deliver(wt)).code, 1);
  assert.equal(existsSync(join(wt, '.chalc', 'evidence')), false);
  const blocked = await inDev(t);
  await writeFiles(blocked.wt, { [`${REL}/x`]: '' });
  assert.deepEqual(await deliver(blocked.wt), { code: 1, text: TEXT.es.problems['packet-not-written'](REL) });
  assert.deepEqual([(await deliveries(root)).length, (await deliveries(blocked.root)).length], [0, 0]);
  assert.equal((await readLedger(blocked.root)).some((e) => e.type === 'gate'), false);
});

test('R21: el paquete es el mismo con la configuración de un asistente o sin ninguna', async (t) => {
  const facts = async (extra) => {
    const { wt } = await inDev(t, { extra });
    assert.equal((await deliver(wt)).code, 0);
    // Los commits llevan fecha: lo que cambia entre dos repos es eso y las huellas de lo que los nombra.
    const { commit, digest, sources, gate, ...rest } = await readPacket(wt, A);
    assert.equal(await packetProblem(wt, A), '');
    return { ...rest, verdict: gate.verdict, score: gate.score, sources: Object.keys(sources) };
  };
  const none = await facts({});
  assert.deepEqual(await facts({ '.claude/settings.json': '{}', '.claude/agents/desarrollador.md': 'x' }), none);
  assert.deepEqual(await facts({ 'AGENTS.md': 'x', '.codex/config.toml': '' }), none);
});

test('R5: chalc ignora en local la carpeta de los paquetes', () => {
  assert.ok(LOCAL_IGNORES.includes('.chalc/evidence/'));
});
