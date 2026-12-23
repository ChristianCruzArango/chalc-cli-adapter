// Spec 049 (bloque D), D1 y D2 — el recorrido de una feature (R14): con todo integrado se vuelven a correr las
// sondas de TODAS sus specs sobre lo que quedó junto. Que cada una pasara sola lo dijo quien la escribió.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { A, B, cli, flow, integratedFeature } from './helpers/journeyrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, git, writeFiles } from './helpers/teamrepo.mjs';
import { journeyRel } from '../catalog/team/lib/journeyfile.mjs';
import { readLedger, readStatus } from '../catalog/team/lib/ledger.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';
import { MESSAGES } from '../catalog/probe/lib/i18n.mjs';

const J = TEXT.es.journey;
const P = TEXT.es.problems;
const headOf = (dir) => git(dir, 'rev-parse', 'HEAD').out;
const fileIn = (int) => join(int, '.chalc', 'evidence', 'journey-pagos.json');
const saved = async (int) => JSON.parse(await readFile(fileIn(int), 'utf8'));

test('R14: recorre las sondas de cada spec sobre lo integrado y deja el resultado exacto', async (t) => {
  const { root, int, state, journey } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'bien.js', 'R1'), cli('ayuda', 'bien.js')], ui: [flow()] } } });
  const out = await journey();
  assert.deepEqual(await saved(int), {
    version: 1, feature: 'pagos', commit: headOf(int), failures: 0,
    specs: [
      { spec: A, status: 'clean', failures: 0, probes: [{ name: 'total', kind: 'cli', req: 'R1', ok: true }, { name: 'ayuda', kind: 'cli', req: '', ok: true }, { name: 'pagar', kind: 'ui', req: 'R2', ok: true }] },
      { spec: B, status: 'no-probes', failures: 0, probes: [] }
    ]
  });
  assert.deepEqual(out.lines, [J.title('pagos', headOf(int).slice(0, 10)), J.clean(A, 3), J.noProbes(B), J.allClean('pagos'), J.savedIn(fileIn(int))]);
  assert.equal(out.code, 0);
  assert.deepEqual(state, { launched: 1, closed: 1 });
  assert.equal(existsSync(join(int, '.chalc', 'probe-out')), false, 'no pisa el resultado de ninguna spec');
  assert.equal(existsSync(join(root, '.chalc', 'evidence')), false, 'se escribe en el worktree de integración, no en el repo');
});

test('R14: el navegador se abre una sola vez aunque varias specs tengan flujos, y ninguna si no los hay', async (t) => {
  const two = await integratedFeature(t, { probes: { [A]: { ui: [flow()] }, [B]: { ui: [flow({ name: 'recibo' })] } } });
  assert.equal((await two.journey()).code, 0);
  assert.deepEqual(two.state, { launched: 1, closed: 1 });
  const none = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'bien.js')] } } });
  assert.equal((await none.journey()).code, 0);
  assert.deepEqual(none.state, { launched: 0, closed: 0 });
});

for (const lang of ['es', 'en']) {
  test(`R14 (${lang}): una sonda que falla se cuenta con su spec, su requisito, lo esperado y lo visto, y sale con 1`, async (t) => {
    const T = TEXT[lang].journey;
    const { int, journey } = await integratedFeature(t, { language: lang, probes: { [A]: { cli: [cli('total', 'bien.js', 'R1')] }, [B]: { cli: [cli('listar', 'mal.js', 'R4'), cli('ayuda', 'mal.js')] } } });
    const out = await journey();
    assert.equal(out.code, 1);
    const detail = { what: 'exit', expected: 0, actual: 3 };
    assert.deepEqual(out.lines, [T.title('pagos', headOf(int).slice(0, 10)), T.clean(A, 1), T.failed(B, 2, 2),
      MESSAGES[lang].mismatch(`${B} · listar (R4)`, detail), MESSAGES[lang].mismatch(`${B} · ayuda`, detail), T.someFail('pagos', 2), T.savedIn(fileIn(int))]);
    const result = await saved(int);
    assert.deepEqual([result.failures, result.specs.map((s) => [s.status, s.failures])], [2, [['clean', 0], ['failed', 2]]]);
  });

  test(`R14 (${lang}): sin navegador no se pudo ejecutar la spec con flujos: sale con 2 y queda dicho`, async (t) => {
    const T = TEXT[lang].journey;
    const { root, int, journey } = await integratedFeature(t, { language: lang, probes: { [A]: { cli: [cli('total', 'bien.js')] }, [B]: { ui: [flow()] } } });
    const out = await journey(async () => null);
    assert.equal(out.code, 2);
    assert.deepEqual(out.lines.slice(1), [T.clean(A, 1), T.cannotRun(B, MESSAGES[lang].noBrowser), T.incomplete('pagos', 1), T.savedIn(fileIn(int))]);
    assert.deepEqual((await saved(int)).specs[1], { spec: B, status: 'cannot-run', failures: 0, probes: [] });
    const { at, ...event } = (await readLedger(root)).at(-1);
    assert.deepEqual(event, { type: 'journey', feature: 'pagos', commit: headOf(int), failures: 0, notRun: 1 });
  });
}

test('R14: si algo falla y algo no se pudo ejecutar, manda el fallo (1) y se dicen las dos cosas', async (t) => {
  const { int, journey } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'mal.js')] }, [B]: '{roto' } });
  const out = await journey();
  assert.equal(out.code, 1);
  assert.deepEqual(out.lines.slice(-4), [J.cannotRun(B, MESSAGES.es.malformed(B, 'not-json')), J.someFail('pagos', 1), J.incomplete('pagos', 1), J.savedIn(fileIn(int))]);
});

test('R14: una dirección que no es de esta máquina no se sondea, salvo con --allow-remote', async (t) => {
  const url = 'https://example.invalid/x';
  const { state, journey } = await integratedFeature(t, { probes: { [A]: { ui: [flow({ url })] } } });
  const refused = await journey();
  assert.deepEqual([refused.code, refused.text.includes(MESSAGES.es.notLocal(url)), state.launched], [2, true, 0]);
  assert.equal((await journey(undefined, '--allow-remote')).code, 0);
});

test('R14: un probes.json que está en la rama pero no en el worktree no es «sin sondas»: no se pudo ejecutar', async (t) => {
  const { int, journey } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'mal.js')] } } });
  // Quitado sin commitear es un cambio pendiente en lo integrado: ni se empieza.
  await rm(join(int, ...A.split('/'), 'probes.json'));
  const out = await journey();
  assert.deepEqual([out.code, out.text], [2, J.dirty(int)]);
  // Y si git deja de mirarlo (`skip-worktree`), sigue sin ser «sin sondas»: la rama dice que las tiene.
  git(int, 'update-index', '--skip-worktree', `${A}/probes.json`);
  assert.equal((await journey()).code, 2);
  assert.equal((await saved(int)).specs[0].status, 'cannot-run');
});

test('R14: sin ninguna sonda en la feature el recorrido sale limpio, sin nada que correr', async (t) => {
  const { int, journey } = await integratedFeature(t);
  assert.equal((await journey()).code, 0);
  assert.deepEqual((await saved(int)).specs.map((s) => s.status), ['no-probes', 'no-probes']);
});

test('R14: sin --feature, con una desconocida, sin integrar o sin worktree de integración, sale con 2', async (t) => {
  const early = await integratedFeature(t, { integrated: false });
  const cases = [[['journey'], J.usage], [['journey', '--feature', 'nadie'], P['unknown-feature']('nadie')], [['journey', '--feature', 'pagos'], P['not-integrated'](A)]];
  for (const [args, message] of cases) assert.deepEqual(await early.run(args), { code: 2, text: message, lines: [message] });
  const { root, int, journey } = await integratedFeature(t);
  git(root, 'worktree', 'remove', '--force', int);
  const gone = await journey();
  assert.deepEqual([gone.code, gone.text], [2, J.noWorktree(int)]);
  assert.equal((await readLedger(root)).some((e) => e.type === 'journey'), false, 'lo que no corrió no se registra');
});

test('R14: una feature abierta sin ninguna spec no tiene nada integrado que recorrer', async (t) => {
  const { run } = await integratedFeature(t, { integrated: false });
  await run(['event', 'feature_opened', 'feature=vacia', 'agent=nativo']);
  assert.deepEqual([(await run(['journey', '--feature', 'vacia'])).code, (await run(['journey', '--feature', 'vacia'])).text], [2, P['not-integrated']('vacia')]);
});

test('R14: el recorrido queda en el libro, y el estado lo tolera sin cambiar', async (t) => {
  const { root, int, journey } = await integratedFeature(t, { probes: { [B]: { cli: [cli('listar', 'mal.js', 'R4')] } } });
  const now = () => new Date('2026-12-23T10:00:00.000Z');
  const before = await readStatus(root, { now });
  await journey();
  const { at, ...event } = (await readLedger(root)).at(-1);
  assert.deepEqual(event, { type: 'journey', feature: 'pagos', commit: headOf(int), failures: 1, notRun: 0 });
  assert.deepEqual(await readStatus(root, { now }), before);
});

test('R14: si el navegador revienta, se cierra, y del recorrido anterior no queda un resultado que parezca limpio', async (t) => {
  const { int, journey } = await integratedFeature(t, { probes: { [A]: { ui: [flow()] } } });
  assert.equal((await journey()).code, 0);
  let closed = 0;
  const broken = async () => ({ get session() { throw new Error('roto'); }, close: async () => { closed += 1; } });
  await assert.rejects(journey(broken), /roto/);
  assert.deepEqual([closed, existsSync(fileIn(int))], [1, false]);
});

test('R14: el nombre del archivo sale de la feature sin rutas, ni puntos, ni caracteres que Windows rechaza', () => {
  assert.equal(journeyRel('pagos'), '.chalc/evidence/journey-pagos.json');
  assert.equal(journeyRel('../../etc/passwd'), '.chalc/evidence/journey-etc-passwd.json');
  assert.equal(journeyRel('..\\x:*?"<>|y'), '.chalc/evidence/journey-x-y.json');
  assert.equal(journeyRel('v1.2_a'), '.chalc/evidence/journey-v1-2_a.json');
  assert.equal(journeyRel('日本'), '.chalc/evidence/journey.json');
  assert.equal(journeyRel('a'.repeat(200)), `.chalc/evidence/journey-${'a'.repeat(60)}.json`);
});

test('R14: una carpeta de evidencia que es un enlace a otro sitio no se sigue: ni se borra ni se escribe fuera', async (t) => {
  const outside = await tempDir(t, 'chalc-049-fuera-');
  await writeFile(join(outside, 'journey-pagos.json'), 'ajeno');
  const { int, journey } = await integratedFeature(t);
  await mkdir(join(int, '.chalc'), { recursive: true });
  await symlink(outside, join(int, '.chalc', 'evidence'), 'junction');
  const out = await journey();
  assert.deepEqual([out.code, out.text], [2, J.unsafeEvidence('.chalc/evidence/journey-pagos.json')]);
  assert.deepEqual([await readdir(outside), await readFile(join(outside, 'journey-pagos.json'), 'utf8')], [['journey-pagos.json'], 'ajeno']);
});

test('R14: si la evidencia deja de poder escribirse mientras se recorre, no se da por ejecutado', async (t) => {
  const block = "const fs = require('fs');\nfs.rmSync('.chalc/evidence', { recursive: true, force: true });\nfs.writeFileSync('.chalc/evidence', 'x');\n";
  const { root, journey } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'estorba.js')] } }, files: { 'estorba.js': block } });
  const out = await journey();
  assert.deepEqual([out.code, out.lines.at(-1)], [2, J.unsafeEvidence('.chalc/evidence/journey-pagos.json')]);
  assert.equal((await readLedger(root)).some((e) => e.type === 'journey'), false);
});

test('R14, R16: una spec que falla en el recorrido vuelve a su desarrollador con el mecanismo que ya existe', async (t) => {
  const { root, run, journey } = await integratedFeature(t, { probes: { [B]: { cli: [cli('listar', 'mal.js', 'R4')] } } });
  assert.equal((await journey()).code, 1);
  assert.equal((await run(['event', 'reviewed', `spec=${B}`, 'role=integracion', 'ok=false', 'findings=1', 'summary=recorrido: listar (R4)'])).code, 0);
  assert.equal((await run(['rework', '--spec', B])).code, 0);
  const spec = (await readStatus(root)).features[0].specs[1];
  assert.deepEqual([spec.state, spec.lastFinding], ['in_dev', 'integracion: recorrido: listar (R4)']);
});

test('R14: con cambios sin commitear en lo integrado no se recorre: el resultado diría un commit que no es lo que se probó', async (t) => {
  const { int, journey } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'bien.js', 'R1')] } } });
  await writeFile(join(int, 'bien.js'), 'process.exit(0); // tocado\n');
  const out = await journey();
  assert.deepEqual([out.code, out.text], [2, J.dirty(int)]);
  assert.equal(existsSync(fileIn(int)), false);
  // Un archivo nuevo sin seguimiento (la propia evidencia, un temporal) no cuenta como cambio de lo integrado.
  git(int, 'checkout', '--', 'bien.js');
  await writeFile(join(int, 'suelto.txt'), 'x\n');
  assert.equal((await journey()).code, 0);
});

test('R14: el recorrido mide lo integrado, no la rama del usuario', async (t) => {
  const { int, journey } = await integratedFeature(t, { probes: { [A]: { cli: [cli('total', 'bien.js')] } } });
  await writeFiles(int, { 'bien.js': 'process.exit(1);\n' });
  const commit = commitAll(int, 'se rompe al unir');
  assert.equal((await journey()).code, 1);
  assert.equal((await saved(int)).commit, commit);
});
