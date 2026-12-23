// R5 — el advisor decide «.chalc/gate.json está incompleto» mirando los CAMPOS (`test.command`,
// `mutation.command`), no la lista `pending` que quedó guardada al equipar. Rellenar el campo a mano desbloquea
// sin re-equipar; y una lista guardada vacía no tapa un campo que sigue vacío.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { coherentSpec } from './helpers/coherentspec.mjs';
import { pendingKeys } from '../catalog/gate/lib/pending.mjs';
import { pendingKeys as equipPending } from '../lib/gatedetect.mjs';
import { snapshot } from '../catalog/next/lib/snapshot.mjs';
import { advise } from '../catalog/next/next.mjs';
import { FRAME } from '../catalog/next/lib/i18n.mjs';
import { recordTouched } from '../catalog/gate/lib/touched.mjs';

const DIR = 'specs/003-demo';
const TEST = { command: 'npm test' };
const STRYKER = { command: 'npx stryker run', format: 'elements' };

async function repo(t, config) {
  const root = await tempDir(t, 'chalc-pending-');
  const files = { ...coherentSpec(DIR), 'src/a.ts': 'export const a = 1;\n' };
  if (config !== undefined) files['.chalc/gate.json'] = typeof config === 'string' ? config : JSON.stringify({ spec: { dir: 'specs' }, language: 'es', ...config });
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, ...rel.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
  await recordTouched(root, ['src/a.ts']);
  return root;
}
const pendingOf = async (t, config) => (await snapshot(await repo(t, config))).gate.pending;

test('R5: pendingKeys sale de los campos: comando de tests y de mutación vacíos', () => {
  assert.deepEqual(pendingKeys({}), ['test.command', 'mutation.command']);
  assert.deepEqual(pendingKeys({ test: { command: '   ' }, mutation: { command: '' } }), ['test.command', 'mutation.command']);
  assert.deepEqual(pendingKeys({ test: TEST, mutation: { command: '' } }), ['mutation.command']);
  assert.deepEqual(pendingKeys({ test: { command: '' }, mutation: STRYKER }), ['test.command']);
  assert.deepEqual(pendingKeys({ test: TEST, mutation: STRYKER }), []);
  // Un valor que no es texto no es un comando.
  assert.deepEqual(pendingKeys({ test: { command: 7 }, mutation: STRYKER }), ['test.command']);
});

test('R5: un stack sin parser con mutation.required false no tiene la mutación pendiente, como en el portón', () => {
  // El portón da esa etapa por «no aplica» (mutation.mjs, precheck): el advisor no puede pedir lo que el portón no exige.
  assert.deepEqual(pendingKeys({ test: TEST, mutation: { command: '', format: '', required: false } }), []);
  assert.deepEqual(pendingKeys({ test: TEST, mutation: { command: '', format: 'desconocido', required: false } }), []);
  // Donde SÍ hay parser el interruptor no vale: el portón correría la etapa y bloquearía por falta de comando.
  assert.deepEqual(pendingKeys({ test: TEST, mutation: { command: '', format: 'elements', required: false } }), ['mutation.command']);
  // Y `required: true` (o sin declarar) sigue pendiente.
  assert.deepEqual(pendingKeys({ test: TEST, mutation: { command: '', format: '', required: true } }), ['mutation.command']);
  assert.deepEqual(pendingKeys({ test: TEST, mutation: { command: '', format: '' } }), ['mutation.command']);
});

test('R5: equipar y el advisor calculan lo pendiente con la misma función', () => {
  assert.equal(equipPending, pendingKeys);
});

test('R5: rellenar mutation.command a mano desbloquea aunque la lista guardada siga diciendo que falta', async (t) => {
  assert.deepEqual(await pendingOf(t, { test: TEST, mutation: STRYKER, pending: ['mutation.command'] }), []);
  const out = await advise({ root: await repo(t, { test: TEST, mutation: STRYKER, pending: ['mutation.command'] }) });
  assert.notEqual(out.action, 'blocked_config');
});

test('R5: un campo vacío bloquea aunque la lista guardada esté vacía o no exista', async (t) => {
  assert.deepEqual(await pendingOf(t, { test: TEST, mutation: { command: '' }, pending: [] }), ['mutation.command']);
  assert.deepEqual(await pendingOf(t, { test: TEST }), ['mutation.command']);
  const out = await advise({ root: await repo(t, { test: { command: '' }, mutation: STRYKER, pending: [] }) });
  assert.equal(out.action, 'blocked_config');
  assert.match(out.reason, /test\.command/);
});

test('R5: stack sin parser con required false: el advisor no bloquea por la mutación', async (t) => {
  assert.deepEqual(await pendingOf(t, { test: TEST, mutation: { command: '', required: false }, pending: ['mutation.command'] }), []);
});

test('R5: sin gate.json, o ilegible, no se inventa una lista de pendientes: no hay campos que mirar', async (t) => {
  assert.deepEqual(await pendingOf(t, undefined), []);
  assert.deepEqual(await pendingOf(t, '{ esto no es json'), []);
});

test('R5: el motivo dice que basta con rellenar el campo, sin volver a equipar, en es y en', () => {
  const facts = { pending: ['mutation.command'] };
  assert.match(FRAME.es.reason.blocked_config(facts), /mutation\.command/);
  assert.match(FRAME.es.reason.blocked_config(facts), /no hace falta volver a equipar/);
  assert.match(FRAME.en.reason.blocked_config(facts), /mutation\.command/);
  assert.match(FRAME.en.reason.blocked_config(facts), /no need to equip again/);
});
