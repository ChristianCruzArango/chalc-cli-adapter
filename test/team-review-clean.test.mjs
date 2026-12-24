// Spec 050 (bloque A) — quien revisa no escribe: garantía base (R1–R5). El veredicto y el cierre se niegan si la
// carpeta de trabajo cambió respecto del commit entregado, salvo la bitácora. Lo hace cumplir `team.mjs`, así que
// vale con cualquier asistente y con cualquier lanzador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, git, gitRepo, passGate, specFiles, team, writeFiles } from './helpers/teamrepo.mjs';
import { A as SPEC_A, cli, integratedFeature } from './helpers/journeyrepo.mjs';
import { LOCAL_IGNORES } from '../lib/gitignore-local.mjs';
import { reviewChanges, REVIEW_LOG, SCOPE_ROLE, TOOL_PATHS } from '../catalog/team/lib/reviewclean.mjs';
import { appendEvent, readLedger, readStatus } from '../catalog/team/lib/ledger.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { roleText } from '../lib/targetkit.mjs';
import { TEXT } from '../catalog/team/lib/i18n.mjs';
import { fileURLToPath } from 'node:url';

const A = 'specs/027-checkout';
const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));
const ROLES = [{ id: 'seguridad', order: 5, cadence: 'task', required: true }, { id: 'revisor', order: 10, cadence: 'task', required: true }];
const entry = (role, head) => `## 2026-11-22T10:05:00Z · ${head.slice(0, 10)} · ${role} · OK\n\n- revisado\n\n`;

// Una spec entregada, con las dos firmas OK sobre el commit entregado. `teamJson` es el `.chalc/team.json` del repo.
async function deliveredSpec(t, { teamJson = null } = {}) {
  const base = await tempDir(t, 'chalc-050-limpio-');
  const root = await gitRepo(base, {
    '.chalc/gate.json': JSON.stringify({ language: 'es', spec: { dir: 'specs' }, flow: { roles: ROLES } }),
    '.gitignore': '.chalc/team/\n.chalc/evidence/\nignorado/\n', ...(teamJson ? { '.chalc/team.json': JSON.stringify(teamJson) } : {}),
    ...specFiles('027-checkout', { touches: ['src/checkout/**'] })
  });
  await team(root, 'open', '--feature', 'pagos', A);
  await team(root, 'waves', '--feature', 'pagos');
  assert.equal((await team(root, 'start', '--spec', A)).code, 0);
  const wt = join(base, 'repo.chalc-wt', '027-checkout');
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 1;\n', 'src/checkout/otro.ts': 'export const m = 1;\n' });
  commitAll(wt, 'código');
  await passGate(wt, A);
  const out = await team(wt, 'deliver', '--spec', A);
  assert.equal(out.code, 0, out.text);
  const head = git(wt, 'rev-parse', 'HEAD').out;
  await writeFiles(wt, { '.chalc/review.md': `# Bitácora\n\n${entry('seguridad', head)}${entry('revisor', head)}` });
  return { root, wt, head, verdict: () => team(root, 'verdict', '--spec', A) };
}
const stateOf = async (root) => (await readStatus(root)).features[0].specs[0].state;
const reviews = async (root) => (await readLedger(root)).filter((e) => e.type === 'reviewed').map((e) => [e.role, e.ok]);
const refusal = (paths, lang = 'es') => TEXT[lang].reviewDirty(A, paths);

test('R1, R4: sin cambios no hay nada que decir; la bitácora y lo que escribe la memoria no cuentan', async (t) => {
  const { wt, head } = await deliveredSpec(t);
  await writeFiles(wt, { '.chalc/memory/state.json': '{}' });
  assert.deepEqual(reviewChanges(wt, head), []);
});

test('R1: cuenta lo modificado, lo borrado, lo nuevo y lo que ya se preparó para commit, en orden y sin repetir', async (t) => {
  const { wt, head } = await deliveredSpec(t);
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 2;\n', 'src/nuevo con espacio.ts': 'x\n', 'aquí/ñ.txt': 'x\n' });
  await rm(join(wt, 'src', 'checkout', 'otro.ts'));
  git(wt, 'add', 'src/checkout/pago.ts');
  assert.deepEqual(reviewChanges(wt, head), ['aquí/ñ.txt', 'src/checkout/otro.ts', 'src/checkout/pago.ts', 'src/nuevo con espacio.ts']);
});

test('R4: lo que escriben las herramientas de chalc no cuenta aunque el proyecto no lo ignore, y la lista cubre todo lo local', async (t) => {
  const { wt, head } = await deliveredSpec(t);
  assert.deepEqual(LOCAL_IGNORES.filter((own) => !TOOL_PATHS.includes(own)), []);
  assert.equal(REVIEW_LOG, '.chalc/review.md');
  assert.ok(!TOOL_PATHS.includes(REVIEW_LOG) && TOOL_PATHS.every((own) => own.startsWith('.chalc/') && !own.includes('*') && !own.includes('..')));
  const made = Object.fromEntries(TOOL_PATHS.map((own) => [own.endsWith('/') ? `${own}dentro/x.json` : own, '{}']));
  await writeFiles(wt, made);
  assert.deepEqual(reviewChanges(wt, head), []);
  // Una carpeta de herramienta no abre a sus vecinas, ni un archivo exacto a los que empiezan igual.
  await writeFiles(wt, { '.chalc/probe-outside/x.json': '{}', '.chalc/gate.md.bak': 'x', '.chalc/evidence.json': '{}' });
  assert.deepEqual(reviewChanges(wt, head), ['.chalc/evidence.json', '.chalc/gate.md.bak', '.chalc/probe-outside/x.json']);
});

test('R4: lo que el proyecto ignora en git no cuenta', async (t) => {
  const { wt, head } = await deliveredSpec(t);
  await writeFiles(wt, { 'ignorado/salida.log': 'x\n' });
  assert.deepEqual(reviewChanges(wt, head), []);
});

test('R1: un commit posterior al entregado cuenta, aunque la carpeta quede limpia', async (t) => {
  const { wt, head } = await deliveredSpec(t);
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 3;\n' });
  commitAll(wt, 'tras entregar');
  assert.deepEqual(reviewChanges(wt, head), ['src/checkout/pago.ts']);
});

test('R1: solo la bitácora exacta queda fuera: otra ruta que se le parezca cuenta', async (t) => {
  const { wt, head } = await deliveredSpec(t);
  await writeFiles(wt, { '.chalc/review.md.bak': 'x', 'sub/.chalc/review.md': 'x', '.chalc/memory/otra.json': '{}' });
  assert.deepEqual(reviewChanges(wt, head), ['.chalc/memory/otra.json', '.chalc/review.md.bak', 'sub/.chalc/review.md']);
});

test('R1: un commit que no es un identificador no llega a git, y una carpeta que git no entiende no pasa por limpia', async (t) => {
  const { wt } = await deliveredSpec(t);
  for (const bad of ['', '--output=/tmp/x', 'HEAD', 'abc', null]) assert.deepEqual(reviewChanges(wt, bad), ['.'], String(bad));
  const empty = await tempDir(t, 'chalc-050-nogit-');
  assert.deepEqual(reviewChanges(empty, 'a'.repeat(40)), ['.']);
});

test('R2: con un archivo modificado no se registra ninguna firma, se nombra el archivo y la spec vuelve rechazada', async (t) => {
  const { root, wt, verdict } = await deliveredSpec(t);
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 2;\n' });
  const out = await verdict();
  assert.deepEqual([out.code, out.text], [1, refusal(['src/checkout/pago.ts'])]);
  assert.ok(out.text.includes('src/checkout/pago.ts') && out.text.includes(`rework --spec ${A}`));
  assert.deepEqual(await reviews(root), [[SCOPE_ROLE, false]]);
  assert.equal(await stateOf(root), 'rejected');
  // Repetir no apila rechazos, y vuelve a su desarrollador con el mecanismo de siempre.
  assert.equal((await verdict()).code, 1);
  assert.deepEqual(await reviews(root), [[SCOPE_ROLE, false]]);
  assert.equal((await team(root, 'rework', '--spec', A)).code, 0);
});

test('R2: un archivo nuevo también anula la revisión', async (t) => {
  const { root, wt, verdict } = await deliveredSpec(t);
  await writeFiles(wt, { 'src/puerta.ts': 'x\n' });
  const out = await verdict();
  assert.deepEqual([out.code, out.text], [1, refusal(['src/puerta.ts'])]);
  assert.deepEqual(await reviews(root), [[SCOPE_ROLE, false]]);
});

test('R2: una entrega sin paquete con un commit posterior también se rechaza', async (t) => {
  const { root, wt, head, verdict } = await deliveredSpec(t);
  await appendEvent(root, { type: 'delivered', spec: A, head });
  await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 4;\n' });
  git(wt, 'add', 'src/checkout/pago.ts');
  git(wt, '-c', 'user.name=t', '-c', 'user.email=t@t.t', 'commit', '-q', '-m', 'tras entregar');
  const out = await verdict();
  assert.deepEqual([out.code, out.text], [1, refusal(['src/checkout/pago.ts'])]);
});

test('R2: con muchos archivos se nombran los diez primeros y se dice cuántos más', () => {
  const paths = Array.from({ length: 13 }, (_, i) => `f${String(i).padStart(2, '0')}.ts`);
  for (const lang of ['es', 'en']) {
    const text = refusal(paths, lang);
    assert.ok(text.includes('f09.ts') && !text.includes('f10.ts') && text.includes('3'), text);
    assert.ok(refusal(['a.ts'], lang).includes('a.ts') && refusal(['a.ts'], lang).includes(A));
  }
  assert.notEqual(refusal(['a.ts'], 'es'), refusal(['a.ts'], 'en'));
});

test('R1: sin cambios, el veredicto sigue como siempre, y repetirlo también', async (t) => {
  const { root, verdict } = await deliveredSpec(t);
  assert.equal((await verdict()).code, 0);
  assert.deepEqual(await reviews(root), [['seguridad', true], ['revisor', true]]);
  assert.equal((await verdict()).code, 0);
  assert.equal(await stateOf(root), 'reviewed_ok');
});

test('R5: da lo mismo con el lanzador nativo que con un comando de otro asistente', async (t) => {
  const command = { launcher: 'comando', command: 'otro-asistente exec {orden}' };
  for (const teamJson of [null, { roles: { seguridad: command, revisor: command } }]) {
    const { root, wt, verdict } = await deliveredSpec(t, { teamJson });
    await writeFiles(wt, { 'src/checkout/pago.ts': 'export const n = 2;\n' });
    const out = await verdict();
    assert.deepEqual([out.code, out.text, await reviews(root)], [1, refusal(['src/checkout/pago.ts']), [[SCOPE_ROLE, false]]]);
  }
});

test('R3: el cierre se niega si lo integrado tiene cambios sin commitear, y no pide la fusión', async (t) => {
  const { root, int, journey, close } = await integratedFeature(t, { probes: { [SPEC_A]: { cli: [cli('total', 'bien.js', 'R1')] } } });
  assert.equal((await journey()).code, 0);
  await writeFiles(int, { 'src/integrado.txt': 'tocado\n' });
  const out = await close();
  assert.deepEqual([out.code, out.lines], [1, [TEXT.es.closeDirty('pagos', ['src/integrado.txt'])]]);
  assert.deepEqual((await readStatus(root)).waitingHuman, []);
  // Deshecho el cambio, el cierre sigue su camino.
  await writeFiles(int, { 'src/integrado.txt': 'x\n' });
  assert.equal((await close()).code, 0);
});

test('R3: la bitácora del cierre en lo integrado no cuenta como cambio', async (t) => {
  const { int, journey, close } = await integratedFeature(t, { probes: { [SPEC_A]: { cli: [cli('total', 'bien.js', 'R1')] } } });
  await journey();
  await mkdir(join(int, '.chalc'), { recursive: true });
  await writeFile(join(int, '.chalc', 'review.md'), '# Bitácora\n');
  assert.equal((await close()).code, 0);
});

test('R2: los cuatro roles que revisan leen que un cambio fuera de la bitácora anula su revisión; el desarrollador no', async () => {
  const KEY = { es: 'anula tu revisión', en: 'voids your review' };
  const reviewers = ['disenador', 'endurecedor', 'revisor', 'seguridad'];
  for (const role of await loadRoles()) {
    for (const [lang, phrase] of Object.entries(KEY)) {
      const { text } = await roleText(CATALOG, role, { specLang: lang });
      assert.equal(text.includes(phrase), reviewers.includes(role.id), `${role.id} ${lang}`);
      assert.ok(!text.includes('{{READ_ONLY}}'), `${role.id} ${lang}`);
    }
  }
  const shape = async (file) => (await readFile(join(CATALOG, 'agents', '_shared', file), 'utf8')).replace(/\r\n/g, '\n').split('\n').map((line) => (line.startsWith('- ') ? '-' : line.trim() ? 'p' : ''));
  assert.deepEqual(await shape('read-only.md'), await shape('read-only.en.md'));
});
