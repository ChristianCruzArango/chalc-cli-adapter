// Spec 050 (bloque B) — modelo por nivel con cualquier asistente (R6, R8–R12): `models` de `.chalc/team.json` admite
// un bloque por asistente, el lanzador `comando` recibe el modelo con `{modelo}`, y la orden lo nombra. El nombre
// del modelo viene de un archivo del repo: es un dato no confiable y se valida antes de usarlo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, gitRepo, specFiles, team, writeFiles } from './helpers/teamrepo.mjs';
import { ASSISTANTS, DEFAULT_MODELS, TIERS, commandProblem, missingModels, modelFor, modelsFor, resolveCommand, validModel } from '../catalog/team/lib/config.mjs';
import { orderText } from '../catalog/team/lib/order.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';

const A = 'specs/027-checkout';

test('R6: los asistentes con modelo propio son los cinco que se equipan y el lanzador por comando', () => {
  assert.deepEqual([...ASSISTANTS], ['claude', 'codex', 'copilot', 'cursor', 'antigravity', 'comando']);
  assert.ok(Object.isFrozen(ASSISTANTS));
});

test('R6: cada asistente lee su propio bloque de models; las claves planas de siempre son Claude Code', () => {
  const raw = { models: { alto: 'opus-mio', codex: { alto: 'gpt-x', medio: ' gpt-y ' }, comando: { alto: 'prov/modelo:1' }, claude: { medio: 'sonnet-mio' } } };
  assert.equal(modelFor(raw, 'revisor'), 'opus-mio');
  assert.equal(modelFor(raw, 'revisor', 'alto', 'claude'), 'opus-mio');
  assert.equal(modelFor(raw, 'revisor', 'medio', 'claude'), 'sonnet-mio', 'el bloque propio gana a la clave plana');
  assert.equal(modelFor({ models: { medio: 'plano', claude: { medio: 'propio' } } }, 'desarrollador'), 'propio');
  assert.equal(modelFor(raw, 'revisor', 'alto', 'codex'), 'gpt-x');
  assert.equal(modelFor(raw, 'desarrollador', undefined, 'codex'), 'gpt-y', 'sin nivel, el del rol');
  assert.equal(modelFor(raw, 'revisor', 'alto', 'comando'), 'prov/modelo:1');
  assert.equal(modelFor(raw, 'revisor', 'alto', 'copilot'), '', 'la clave plana no vale para otro asistente');
});

test('R8: por defecto, Claude Code como siempre, Antigravity con sus dos niveles y el resto sin modelo', () => {
  assert.deepEqual(TIERS.map((tier) => modelFor({}, 'x', tier, 'claude')), ['haiku', 'sonnet', 'opus']);
  assert.deepEqual(TIERS.map((tier) => modelFor({}, 'x', tier, 'antigravity')), ['flash', 'pro', 'pro']);
  for (const assistant of ['codex', 'copilot', 'cursor', 'comando']) assert.deepEqual(TIERS.map((tier) => modelFor({}, 'x', tier, assistant)), ['', '', ''], assistant);
  assert.deepEqual(DEFAULT_MODELS, { economico: 'haiku', medio: 'sonnet', alto: 'opus' });
});

test('R8: vacío o inherit apagan el modelo en cualquier asistente; un asistente que no existe no tiene ninguno', () => {
  for (const off of ['', '  ', 'inherit', ' inherit ']) assert.equal(modelFor({ models: { antigravity: { alto: off } } }, 'revisor', 'alto', 'antigravity'), '', JSON.stringify(off));
  for (const assistant of ['otro', '__proto__', 'constructor', 'toString', '', null, 7]) assert.equal(modelFor({ models: { alto: 'x' } }, 'revisor', 'alto', assistant), '', String(assistant));
  assert.equal(modelFor({ models: { codex: 'gpt' } }, 'revisor', 'alto', 'codex'), '', 'un bloque que no es un objeto no vale');
  assert.equal(modelFor({ models: { codex: ['a'] } }, 'revisor', 'alto', 'codex'), '');
  assert.equal(modelFor({ models: { codex: { alto: 'x' } } }, 'revisor', 'nivel-raro', 'codex'), '');
});

test('R11: un nombre de modelo es un identificador simple, de hasta 80 caracteres', () => {
  for (const good of ['opus', 'claude-opus-5-6', 'gpt-6.2-sol', 'proveedor/modelo:gratis', 'claude-opus-5[effort=high]', 'a', 'A_b', '7b', 'x'.repeat(80)]) assert.equal(validModel(good), true, good);
  const bad = ['', ' ', 'a b', 'a"b', "a'b", 'a\nb', 'a\rb', 'a\tb', 'a;b', 'a$b', 'a`b', 'a&b', 'a|b', 'a<b', 'a>b', 'a(b', 'a)b', 'a^b', 'a%b', 'a!b', 'a\\b', 'a,b', 'a{b', 'a}b', 'a*b', 'a?b', 'a#b', 'a~b', 'a@b', 'a+b',
    '-m', '--model=x', '.oculto', '/abs', '[x]', '=x', ':x', '_x', 'ñandú', 'x'.repeat(81), 'x: y\ntools: Edit', null, undefined, 7, {}, ['opus']];
  for (const one of bad) assert.equal(validModel(one), false, JSON.stringify(one));
});

test('R11: un modelo que no es un identificador cuenta como no declarado y no llega a ningún sitio', () => {
  assert.equal(modelFor({ models: { alto: 'x: y\ntools: Edit' } }, 'revisor'), 'opus', 'Claude Code cae a su valor por defecto');
  assert.equal(modelFor({ models: { codex: { alto: 'gpt"; rm -rf ~' } } }, 'revisor', 'alto', 'codex'), '');
  assert.equal(modelFor({ models: { comando: { alto: '$(id)' } } }, 'revisor', 'alto', 'comando'), '');
  assert.equal(modelFor({ models: { antigravity: { alto: '--x' } } }, 'revisor', 'alto', 'antigravity'), 'pro');
});

test('R12: modelsFor da el modelo del nivel por cada asistente que lo tiene, en orden fijo', () => {
  assert.deepEqual(modelsFor({}, 'revisor'), [['claude', 'opus'], ['antigravity', 'pro']]);
  assert.deepEqual(modelsFor({}, 'desarrollador', 'economico'), [['claude', 'haiku'], ['antigravity', 'flash']]);
  assert.deepEqual(modelsFor({ models: { alto: 'inherit', antigravity: { alto: '' }, codex: { alto: 'gpt-x' }, comando: { alto: 'p/m' } } }, 'revisor'), [['codex', 'gpt-x'], ['comando', 'p/m']]);
});

test('R8: missingModels dice qué niveles de un asistente se quedan sin modelo', () => {
  assert.deepEqual(missingModels({}, 'claude'), []);
  assert.deepEqual(missingModels({}, 'antigravity'), []);
  assert.deepEqual(missingModels({}, 'codex'), ['economico', 'medio', 'alto']);
  assert.deepEqual(missingModels({ models: { codex: { alto: 'gpt-x', medio: 'mal nombre' } } }, 'codex'), ['economico', 'medio']);
  assert.deepEqual(missingModels({ models: { alto: 'inherit' } }, 'claude'), ['alto']);
});

test('R9: {modelo} en el comando se sustituye por el modelo, entre comillas, junto a la orden y la carpeta', () => {
  assert.equal(resolveCommand('codex exec -m {modelo} -C {carpeta} {orden}', { order: '/o/x.md', dir: '/w t', model: 'gpt-x' }), 'codex exec -m "gpt-x" -C "/w t" "/o/x.md"');
  assert.equal(resolveCommand('a {modelo} {modelo} {orden}', { order: 'o', dir: 'd', model: 'm[effort=high]' }), 'a "m[effort=high]" "m[effort=high]" "o"');
});

test('R10: un comando sin {modelo} queda exactamente igual que antes, haya modelo o no', () => {
  for (const model of ['gpt-x', '', undefined]) assert.equal(resolveCommand('codex exec {orden} -C {carpeta}', { order: 'o', dir: 'd', model }), 'codex exec "o" -C "d"');
  assert.equal(commandProblem('codex exec {orden}'), '');
  assert.equal(commandProblem('codex exec {orden}', { model: '' }), '');
});

test('R9: un comando que pide {modelo} sin ninguno declarado no se entrega; el modelo nunca se inserta sin validar', () => {
  assert.equal(commandProblem('codex exec -m {modelo} {orden}', { model: '' }), 'no-model');
  assert.equal(commandProblem('codex exec -m {modelo} {orden}', { model: 'gpt-x' }), '');
  assert.equal(commandProblem('codex exec -m {modelo} {orden}'), '', 'sin saber el modelo solo se valida la forma');
  assert.equal(commandProblem('codex exec -m {modelo}', { model: 'gpt-x' }), 'no-order');
  assert.equal(commandProblem('', { model: 'gpt-x' }), 'no-command');
  for (const evil of ['x" && id', '$(id)', 'a b', '-o']) {
    assert.equal(commandProblem('c -m {modelo} {orden}', { model: evil }), 'no-model', evil);
    assert.equal(resolveCommand('c -m {modelo} {orden}', { order: 'o', dir: 'd', model: evil }), 'c -m "" "o"', evil);
  }
  for (const lang of ['es', 'en']) assert.ok(TEXT[lang].problems['no-model']('revisor').includes('revisor') && TEXT[lang].problems['no-model']('revisor').includes('{modelo}'), lang);
  assert.notEqual(TEXT.es.problems['no-model']('r'), TEXT.en.problems['no-model']('r'));
});

test('R12: la orden nombra el modelo del nivel por asistente; sin ninguno, la línea no aparece', () => {
  const base = { role: 'revisor', kind: 'reviewer', spec: A, dir: '/x', launcher: 'nativo', tier: 'alto', attempt: 1, maxAttempts: 3, head: 'abc1234', rules: [], skills: [], lessons: [] };
  for (const lang of ['es', 'en']) {
    const o = TEXT[lang].order;
    assert.ok(orderText({ ...base, lang, models: [['claude', 'opus'], ['codex', 'gpt-x']] }).split('\n').includes(`- ${o.models}: claude \`opus\` · codex \`gpt-x\``), lang);
    for (const none of [[], undefined]) assert.ok(!orderText({ ...base, lang, models: none }).includes(o.models), lang);
  }
  assert.notEqual(TEXT.es.order.models, TEXT.en.order.models);
});

// Un repo con la spec entregada y el revisor lanzado por comando.
async function withCommand(t, teamJson) {
  const base = await tempDir(t, 'chalc-050-modelo-');
  const roles = [{ id: 'revisor', order: 10, cadence: 'task', required: true }];
  const root = await gitRepo(base, {
    '.chalc/gate.json': JSON.stringify({ language: 'es', spec: { dir: 'specs' }, flow: { roles } }), '.gitignore': '.chalc/team/\n.chalc/evidence/\n',
    '.chalc/team.json': JSON.stringify(teamJson), '.chalc/roles/revisor.md': 'Eres el revisor.\n', ...specFiles('027-checkout', { touches: ['src/**'] })
  });
  await team(root, 'open', '--feature', 'pagos', A);
  await team(root, 'waves', '--feature', 'pagos');
  await team(root, 'start', '--spec', A);
  const wt = join(base, 'repo.chalc-wt', '027-checkout');
  await writeFiles(wt, { 'src/a.ts': 'export {};\n' });
  commitAll(wt, 'código');
  const { passGate } = await import('./helpers/teamrepo.mjs');
  await passGate(wt, A);
  assert.equal((await team(wt, 'deliver', '--spec', A)).code, 0);
  return { root, wt, dispatch: () => team(root, 'dispatch', '--spec', A, '--role', 'revisor'), order: () => readFile(join(root, '.chalc', 'team', 'orders', '027-checkout.revisor.md'), 'utf8') };
}
const REVIEWER = (command) => ({ roles: { revisor: { launcher: 'comando', command } } });

test('R9, R12: al despachar por comando, el comando sale con el modelo del nivel y la orden lo nombra', async (t) => {
  const { wt, dispatch, order } = await withCommand(t, { ...REVIEWER('codex exec -m {modelo} -C {carpeta} {orden}'), models: { comando: { alto: 'gpt-x' } } });
  const out = await dispatch();
  assert.equal(out.code, 0, out.text);
  assert.ok(out.text.includes(`codex exec -m "gpt-x" -C "${wt}" "`), out.text);
  assert.ok((await order()).includes(`- ${TEXT.es.order.models}: claude \`opus\` · antigravity \`pro\` · comando \`gpt-x\``));
});

test('R9: si el comando pide {modelo} y no hay ninguno declarado, no se despacha y se dice por qué', async (t) => {
  for (const models of [undefined, { comando: { alto: 'mal nombre' } }, { alto: 'opus' }]) {
    const { dispatch } = await withCommand(t, { ...REVIEWER('codex exec -m {modelo} {orden}'), ...(models ? { models } : {}) });
    const out = await dispatch();
    assert.deepEqual([out.code, out.text], [1, TEXT.es.problems['no-model']('revisor')], JSON.stringify(models));
  }
});

test('R10: un comando sin {modelo} se despacha como siempre, sin exigir ningún modelo', async (t) => {
  const { dispatch } = await withCommand(t, REVIEWER('otro exec {orden}'));
  const out = await dispatch();
  assert.equal(out.code, 0, out.text);
  assert.ok(out.text.includes('otro exec "'), out.text);
});
