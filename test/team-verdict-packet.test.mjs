// Spec 049 (bloque C), C1 y C2 — la revisión decide sobre el paquete de evidencia (R10–R13). Si el paquete de la
// entrega falta, está vencido o fue alterado, el veredicto no registra ninguna firma y la spec vuelve a su
// desarrollador (R11). Vale con cualquier asistente: lo hace cumplir `team.mjs`, no quien revisa (R21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, git, gitRepo, passGate, specFiles, team, writeFiles } from './helpers/teamrepo.mjs';
import { packetRel } from '../catalog/team/lib/packet.mjs';
import { orderText } from '../catalog/team/lib/order.mjs';
import { appendEvent, readLedger, readStatus } from '../catalog/team/lib/ledger.mjs';
import { reviewRoles } from '../catalog/team/lib/reviewers.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';

const A = 'specs/027-checkout';
const REL = '.chalc/evidence/027-checkout.json';
const ROLES = [{ id: 'seguridad', order: 5, cadence: 'task', required: true }, { id: 'revisor', order: 10, cadence: 'task', required: true }];
const GATE = JSON.stringify({ language: 'es', spec: { dir: 'specs' }, flow: { roles: ROLES } });
const entry = (role, head) => `## 2026-11-22T10:05:00Z · ${head.slice(0, 10)} · ${role} · OK\n\n- revisado\n\n`;

// Una spec entregada de verdad, con su paquete, y las dos firmas OK sobre el commit entregado.
async function deliveredSpec(t) {
  const base = await tempDir(t, 'chalc-049-veredicto-');
  const root = await gitRepo(base, { '.chalc/gate.json': GATE, '.gitignore': '.chalc/team/\n.chalc/evidence/\n', ...specFiles('027-checkout', { touches: ['src/checkout/**'] }) });
  await team(root, 'open', '--feature', 'pagos', A);
  await team(root, 'waves', '--feature', 'pagos');
  assert.equal((await team(root, 'start', '--spec', A)).code, 0);
  const wt = join(base, 'repo.chalc-wt', '027-checkout');
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 1;\n' });
  commitAll(wt, 'código');
  await passGate(wt, A);
  const out = await team(wt, 'deliver', '--spec', A);
  assert.equal(out.code, 0, out.text);
  const head = git(wt, 'rev-parse', 'HEAD').out;
  await writeFile(join(wt, '.chalc', 'review.md'), `# Bitácora\n\n${entry('seguridad', head)}${entry('revisor', head)}`);
  return { root, wt, head, packet: join(wt, ...REL.split('/')), verdict: () => team(root, 'verdict', '--spec', A) };
}
const stateOf = async (root) => (await readStatus(root)).features[0].specs[0].state;
const reviews = async (root) => (await readLedger(root)).filter((e) => e.type === 'reviewed').map((e) => [e.role, e.ok]);

test('R10, R12: con el paquete vigente, las firmas de los mismos roles de siempre dan la entrega por revisada', async (t) => {
  const { root, verdict } = await deliveredSpec(t);
  assert.deepEqual(await reviewRoles(root), ['seguridad', 'revisor']);
  const out = await verdict();
  assert.equal(out.code, 0, out.text);
  assert.deepEqual(await reviews(root), [['seguridad', true], ['revisor', true]]);
  assert.equal(await stateOf(root), 'reviewed_ok');
});

test('R11: sin el paquete de la entrega no se registra ninguna firma y la spec vuelve rechazada', async (t) => {
  const { root, packet, verdict } = await deliveredSpec(t);
  await rm(packet);
  const out = await verdict();
  assert.deepEqual([out.code, out.text], [1, TEXT.es.packetRefused(A, TEXT.es.packetProblems.missing)]);
  assert.deepEqual(await reviews(root), [['evidencia', false]]);
  assert.equal(await stateOf(root), 'rejected');
  // Repetir el veredicto no apila rechazos, y el desarrollador puede retomarla con el mecanismo de siempre.
  assert.equal((await verdict()).code, 1);
  assert.deepEqual(await reviews(root), [['evidencia', false]]);
  assert.equal((await team(root, 'rework', '--spec', A)).code, 0);
});

test('R11: un paquete editado después de entregar se rechaza aunque se le recalcule la huella', async (t) => {
  const { root, packet, verdict } = await deliveredSpec(t);
  const saved = JSON.parse(await readFile(packet, 'utf8'));
  await writeFile(packet, JSON.stringify({ ...saved, gate: { ...saved.gate, score: 100 } }, null, 2));
  const out = await verdict();
  assert.deepEqual([out.code, out.text], [1, TEXT.es.packetRefused(A, TEXT.es.packetProblems.altered)]);
  assert.equal(await stateOf(root), 'rejected');
});

test('R11: si el código cambió después de entregar, el paquete está vencido', async (t) => {
  const { root, wt, verdict } = await deliveredSpec(t);
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 2;\n' });
  commitAll(wt, 'cambio tras entregar');
  const out = await verdict();
  assert.deepEqual([out.code, out.text], [1, TEXT.es.packetRefused(A, TEXT.es.packetProblems.stale)]);
  assert.deepEqual(await reviews(root), [['evidencia', false]]);
});

test('R20: una entrega registrada antes de que existiera el paquete se revisa como siempre', async (t) => {
  const { root, head, packet, verdict } = await deliveredSpec(t);
  await rm(packet);
  await appendEvent(root, { type: 'delivered', spec: A, head });
  const out = await verdict();
  assert.equal(out.code, 0, out.text);
  assert.equal(await stateOf(root), 'reviewed_ok');
});

test('R11: los textos del rechazo existen en los dos idiomas, uno por motivo', () => {
  for (const lang of ['es', 'en']) {
    assert.deepEqual(Object.keys(TEXT[lang].packetProblems).sort(), ['altered', 'missing', 'stale']);
    for (const reason of Object.values(TEXT[lang].packetProblems)) assert.ok(TEXT[lang].packetRefused(A, reason).includes(reason) && TEXT[lang].packetRefused(A, reason).includes(A), lang);
  }
  assert.notDeepEqual(TEXT.es.packetProblems, TEXT.en.packetProblems);
});

test('R10: la orden de quien revisa nombra el paquete como primera lectura; la del desarrollador no', () => {
  const base = { role: 'revisor', spec: A, dir: '/x', launcher: 'nativo', tier: 'alto', attempt: 1, maxAttempts: 3, head: 'abc1234', rules: [], skills: [], lessons: [] };
  for (const lang of ['es', 'en']) {
    const line = `- ${TEXT[lang].order.packet}: \`${REL}\``;
    assert.ok(orderText({ ...base, lang, kind: 'reviewer', packet: packetRel(A) }).split('\n').includes(line), lang);
    assert.ok(!orderText({ ...base, lang, kind: 'developer', packet: '' }).includes(TEXT[lang].order.packet), lang);
    assert.ok(!orderText({ ...base, lang, kind: 'reviewer' }).includes(TEXT[lang].order.packet), `${lang}: sin paquete no hay línea`);
  }
  assert.notEqual(TEXT.es.order.packet, TEXT.en.order.packet);
});

test('R10: al despachar a quien revisa una entrega, su orden trae el paquete de esa spec', async (t) => {
  const { root } = await deliveredSpec(t);
  await writeFiles(root, { '.chalc/roles/revisor.md': 'Eres el revisor.\n' });
  const out = await team(root, 'dispatch', '--spec', A, '--role', 'revisor');
  assert.equal(out.code, 0, out.text);
  const order = await readFile(join(root, '.chalc', 'team', 'orders', '027-checkout.revisor.md'), 'utf8');
  assert.ok(order.includes(`- ${TEXT.es.order.packet}: \`${REL}\``), order);
});
