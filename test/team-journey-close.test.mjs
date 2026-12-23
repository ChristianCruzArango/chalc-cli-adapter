// Spec 049 (bloque D), D3 y D4 — el cierre exige el recorrido (R15) del commit integrado actual, sin bloquear a
// las features sin sondas (R20) ni depender de un asistente concreto (R21); y las instrucciones lo dicen (R16).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { A, B, cli, flow, integratedFeature } from './helpers/journeyrepo.mjs';
import { commitAll, git, writeFiles } from './helpers/teamrepo.mjs';
import { readLedger, readStatus } from '../catalog/team/lib/ledger.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';
import { AGENTS_DIR } from '../lib/roles.mjs';

const J = TEXT.es.journey;
const FILE = '.chalc/evidence/journey-pagos.json';
const PROBES = { [A]: { cli: [cli('total', 'bien.js', 'R1')] } };
const ASK = 'git merge chalc/int-pagos';
const waiting = async (root) => (await readStatus(root)).waitingHuman.map((w) => w.command);
const readSaved = async (int) => JSON.parse(await readFile(join(int, ...FILE.split('/')), 'utf8'));
const runIt = (int) => J.howToRun('pagos', int);

test('R15: con sondas y sin recorrido no se pide la fusión, y se dice con qué comando se corre', async (t) => {
  const { root, int, close } = await integratedFeature(t, { probes: PROBES });
  const out = await close();
  assert.deepEqual([out.code, out.lines], [1, [J.missing('pagos'), runIt(int)]]);
  assert.ok(runIt(int).includes('node .chalc/team.mjs journey --feature pagos') && runIt(int).includes(int));
  assert.deepEqual(await waiting(root), []);
});

test('R15: con un recorrido limpio del commit integrado se pide la fusión', async (t) => {
  const { root, journey, close } = await integratedFeature(t, { probes: PROBES });
  assert.equal((await journey()).code, 0);
  const out = await close();
  assert.deepEqual([out.code, out.text.includes(ASK)], [0, true]);
  assert.deepEqual(await waiting(root), [ASK]);
});

test('R15: un commit posterior deja viejo el recorrido', async (t) => {
  const { root, int, journey, close } = await integratedFeature(t, { probes: PROBES });
  await journey();
  await writeFiles(int, { 'src/otro.txt': 'x' });
  commitAll(int, 'otra unión');
  const out = await close();
  assert.deepEqual([out.code, out.lines], [1, [J.stale('pagos'), runIt(int)]]);
  assert.deepEqual(await waiting(root), []);
});

test('R15: con fallos se nombra cada spec, sonda y requisito; lo que no se ejecutó, también', async (t) => {
  const { root, int, journey, close } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'mal.js', 'R1'), cli('bien', 'bien.js', 'R2'), cli('ayuda', 'mal.js')] }, [B]: { ui: [flow()] } } });
  await journey(async () => null);
  const out = await close();
  assert.deepEqual([out.code, out.lines], [1, [J.failing(A, 'total (R1), ayuda'), J.notRun(B), runIt(int)]]);
  assert.deepEqual(await waiting(root), []);
});

test('R15: un archivo que no es un recorrido válido cuenta como que no lo hay, y no tumba el cierre', async (t) => {
  const { int, journey, close } = await integratedFeature(t, { probes: PROBES });
  await journey();
  const good = await readSaved(int);
  const spec = good.specs[0];
  const bad = ['{roto', 'null', '[]', '"x"', { ...good, version: 2 }, { ...good, feature: 'otra' }, { ...good, specs: null }, { ...good, specs: [null] }, { ...good, commit: 7 },
    { ...good, specs: [{ ...spec, probes: null }] }, { ...good, specs: [{ ...spec, probes: [null] }] }, { ...good, failures: 1 }, { ...good, specs: [{ ...spec, probes: [{ ...spec.probes[0], ok: 'sí' }] }] },
    { ...good, specs: [{ ...spec, probes: [{ ...spec.probes[0], name: 3 }] }] }, JSON.stringify(good) + ' '.repeat(1024 * 1024)];
  for (const content of bad) {
    await writeFile(join(int, ...FILE.split('/')), typeof content === 'string' ? content : JSON.stringify(content));
    const out = await close();
    assert.deepEqual([out.code, out.lines[0]], [1, J.missing('pagos')], String(JSON.stringify(content)).slice(0, 200));
  }
  await writeFile(join(int, ...FILE.split('/')), JSON.stringify(good));
  assert.equal((await close()).code, 0, 'el bueno, sin tocar, sí vale');
});

test('R15: que el archivo sea una carpeta tampoco tumba el cierre', async (t) => {
  const { int, close } = await integratedFeature(t, { probes: PROBES });
  await mkdir(join(int, ...FILE.split('/')), { recursive: true });
  assert.deepEqual((await close()).lines[0], J.missing('pagos'));
});

test('R15: una spec con sondas que el recorrido omite, da por «sin sondas» o deja vacía, no está recorrida', async (t) => {
  const { int, journey, close } = await integratedFeature(t, { probes: PROBES });
  await journey();
  const good = await readSaved(int);
  for (const specs of [[], [good.specs[1]], [{ spec: A, status: 'no-probes', failures: 0, probes: [] }], [{ spec: A, status: 'clean', failures: 0, probes: [] }], [{ ...good.specs[0], status: 'cannot-run' }]]) {
    await writeFile(join(int, ...FILE.split('/')), JSON.stringify({ ...good, specs }));
    assert.deepEqual((await close()).lines, [J.notRun(A), runIt(int)], JSON.stringify(specs));
  }
});

test('R20: si ninguna spec tiene sondas, el cierre no pide recorrido', async (t) => {
  const { root, int, close } = await integratedFeature(t);
  assert.equal((await close()).code, 0);
  assert.deepEqual([await waiting(root), existsSync(join(int, ...FILE.split('/')))], [[ASK], false]);
});

test('R15: quitar el probes.json del worktree sin commitear no libra del recorrido', async (t) => {
  const { int, close } = await integratedFeature(t, { probes: PROBES });
  await rm(join(int, ...A.split('/'), 'probes.json'));
  assert.deepEqual((await close()).lines[0], J.missing('pagos'));
});

test('R15: si el usuario ya fusionó, el cierre se registra sin exigir recorrido', async (t) => {
  const { root, close } = await integratedFeature(t, { probes: PROBES });
  assert.equal((await close()).code, 1);
  assert.equal(git(root, 'merge', '--no-edit', 'chalc/int-pagos').status, 0);
  assert.equal((await close()).code, 0);
  assert.equal((await readLedger(root)).at(-1).type, 'closed');
});

test('R15: el recorrido va antes que la firma del rol de cierre, que lo lee', async (t) => {
  const { journey, close } = await integratedFeature(t, { probes: PROBES, roles: [{ id: 'endurecedor', order: 20, cadence: 'feature', required: true }] });
  assert.equal((await close()).lines[0], J.missing('pagos'));
  await journey();
  const pending = await close();
  assert.deepEqual([pending.code, pending.lines], [1, [TEXT.es.verdictPending(['endurecedor'])]]);
});

test('R21: un proyecto sin .claude/ recorre y cierra igual, y su contenido no depende del asistente', async (t) => {
  const { root, int, journey, close } = await integratedFeature(t, { probes: PROBES });
  assert.deepEqual([existsSync(join(root, '.claude')), existsSync(join(int, '.claude'))], [false, false]);
  assert.equal((await close()).code, 1);
  assert.equal((await journey()).code, 0);
  assert.equal((await close()).code, 0);
  assert.deepEqual([existsSync(join(root, '.claude')), existsSync(join(int, '.claude'))], [false, false]);
});

for (const [lang, file, section] of [['es', 'agent.md', '## El recorrido'], ['en', 'agent.en.md', '## The journey']]) {
  test(`R16 (${lang}): el líder levanta lo integrado, recorre antes de cerrar y devuelve la spec culpable`, async () => {
    const text = await readFile(join(AGENTS_DIR, 'lider', file), 'utf8');
    assert.ok(text.includes(section), section);
    const own = text.slice(text.indexOf(section));
    for (const piece of ['node .chalc/team.mjs journey --feature', '.chalc/gate.json', 'event needs_human feature=', 'event human_done feature=', 'event reviewed spec=', 'role=integracion ok=false', 'node .chalc/team.mjs rework --spec', '`1`', '`2`']) assert.ok(own.includes(piece), piece);
    const row = text.split('\n').find((line) => line.startsWith('|') && line.includes('close --feature'));
    assert.ok(row.indexOf('journey') > 0 && row.indexOf('journey') < row.indexOf('endurecedor') && row.indexOf('endurecedor') < row.indexOf('close --feature'), row);
  });

  test(`R16 (${lang}): el endurecedor lee el recorrido, y uno ausente, viejo o con fallos es un hallazgo`, async () => {
    const text = await readFile(join(AGENTS_DIR, 'endurecedor', file), 'utf8');
    for (const piece of ['.chalc/evidence/journey-<feature>.json', 'chalc/int-', 'probes.json', '`commit`', 'FINDINGS']) assert.ok(text.includes(piece), piece);
  });
}
