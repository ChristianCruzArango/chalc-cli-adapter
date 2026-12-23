// Spec 049 (sondas de interfaz), A5 — `probe.mjs run` con flujos de interfaz (R2, R4): un solo navegador, que se
// cierra siempre; las capturas en `.chalc/probe-out/`; y sin navegador, «no se pudo ejecutar». Aquí el navegador se
// inyecta: ningún test abre uno de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { git, gitRepo } from './helpers/teamrepo.mjs';
import { main, shotName } from '../catalog/probe/probe.mjs';
import { MESSAGES } from '../catalog/probe/lib/i18n.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { integrityProblems } from '../catalog/gate/lib/integrity.mjs';

const SPEC = 'specs/027-pagos';
const T = MESSAGES.es;
const flow = (extra = {}) => ({ name: 'guardar cliente', req: 'R2', url: 'http://localhost:3000/nuevo', steps: [], expect: [{ url: '/nuevo' }], ...extra });
const CLI = { name: 'ayuda', req: 'R7', command: 'node hola.js', expect: { exit: 0 } };

function browser({ address = 'http://localhost:3000/nuevo' } = {}) {
  const state = { launched: 0, closed: 0 };
  const results = { 'Target.createBrowserContext': { browserContextId: 'C' }, 'Target.createTarget': { targetId: 'T' }, 'Target.attachToTarget': { sessionId: 'S' }, 'Page.navigate': {}, 'Page.captureScreenshot': { data: Buffer.from('PNG').toString('base64') } };
  const page = ({ expression }) => ({ result: { value: expression.includes('return progress(') ? 'complete' : address } });
  const session = { send: async (method, params) => (method === 'Runtime.evaluate' ? page(params) : results[method] || {}) };
  return { state, launch: async () => { state.launched += 1; return { session, close: async () => { state.closed += 1; } }; } };
}
const project = async (t, probes, language = 'es') => gitRepo(await tempDir(t, 'chalc-049-run-'), {
  '.chalc/gate.json': JSON.stringify({ language }), '.gitignore': '.chalc/probe-out/\n', 'hola.js': 'process.exit(0);\n', [`${SPEC}/probes.json`]: JSON.stringify(probes)
});
const run = async (root, launch, ...args) => { const lines = []; return { code: await main({ argv: ['node', 'probe.mjs', 'run', '--spec', SPEC, ...args], cwd: root, write: (l) => lines.push(l), launch, flowOptions: { stepMs: 30, pollMs: 1 } }), text: lines.join('\n') }; };
const savedIn = async (root) => JSON.parse(await readFile(join(root, '.chalc', 'probe-out', 'results.json'), 'utf8'));
const out = (root) => join(root, '.chalc', 'probe-out');

test('R2, R4: varios flujos, un solo navegador; cada captura con su archivo, y req y kind en el resultado', async (t) => {
  const root = await project(t, { cli: [CLI], ui: [flow(), flow({ name: '../../año: ¿"x"|<y>?*', req: 'R3' })] });
  const { state, launch } = browser();
  const ran = await run(root, launch);
  assert.equal(ran.code, 0, ran.text);
  assert.ok(ran.text.includes(T.clean(3)));
  const saved = await savedIn(root);
  assert.deepEqual([saved.commit, saved.spec, saved.failures], [git(root, 'rev-parse', 'HEAD').out, SPEC, 0]);
  assert.deepEqual(saved.probes, [
    { name: 'ayuda', kind: 'cli', req: 'R7', ok: true, mismatches: [] },
    { name: 'guardar cliente', kind: 'ui', req: 'R2', ok: true, mismatches: [], screenshot: '1-guardar-cliente.png' },
    { name: '../../año: ¿"x"|<y>?*', kind: 'ui', req: 'R3', ok: true, mismatches: [], screenshot: '2-a-o-x-y.png' }
  ]);
  assert.deepEqual((await readdir(out(root))).sort(), ['1-guardar-cliente.png', '2-a-o-x-y.png', 'results.json']);
  assert.equal(await readFile(join(out(root), '1-guardar-cliente.png'), 'utf8'), 'PNG');
  assert.deepEqual(state, { launched: 1, closed: 1 });
});

test('R4: el nombre de la captura no lleva rutas, ni caracteres que Windows rechaza, ni largo sin fin', () => {
  assert.equal(shotName('..\\..//etc/passwd', 0), '1-etc-passwd.png');
  assert.equal(shotName('CON', 1), '2-CON.png');
  assert.equal(shotName('日本', 2), '3.png');
  assert.equal(shotName(`${'a'.repeat(59)} bcd`, 3), `4-${'a'.repeat(59)}.png`);
  assert.equal(shotName('a'.repeat(200), 4), `5-${'a'.repeat(60)}.png`);
});

for (const lang of ['es', 'en']) {
  test(`R2 (${lang}): un flujo que falla se explica, deja su captura y sale con 1`, async (t) => {
    const root = await project(t, { ui: [flow({ expect: [{ url: '/listado' }] })] }, lang);
    const { state, launch } = browser();
    const ran = await run(root, launch);
    assert.equal(ran.code, 1);
    for (const piece of ['guardar cliente', 'url', '/listado', 'http://localhost:3000/nuevo', MESSAGES[lang].failed(1, 1)]) assert.ok(ran.text.includes(piece), `${piece}\n${ran.text}`);
    const saved = await savedIn(root);
    assert.deepEqual([saved.failures, saved.probes[0].ok, saved.probes[0].screenshot], [1, false, '1-guardar-cliente.png']);
    assert.deepEqual(state, { launched: 1, closed: 1 });
  });

  test(`R4 (${lang}): sin navegador, o si no arranca, no se pudo ejecutar: sale con 2, sin resultado y sin correr nada`, async (t) => {
    const root = await project(t, { cli: [CLI], ui: [flow()] }, lang);
    const none = await run(root, async () => null);
    assert.deepEqual([none.code, none.text], [2, MESSAGES[lang].noBrowser]);
    const broken = await run(root, async () => { throw new Error('ENOSPC'); });
    assert.deepEqual([broken.code, broken.text], [2, MESSAGES[lang].browserFailed('ENOSPC')]);
    assert.ok(MESSAGES[lang].browserFailed('ENOSPC').includes('ENOSPC') && MESSAGES[lang].noBrowser.includes('CHALC_BROWSER'));
    assert.equal(existsSync(out(root)), false);
  });
}

test('R2: sin captura el resultado lo dice con una cadena vacía, y no se escribe archivo', async (t) => {
  const root = await project(t, { ui: [flow()] });
  const launch = async () => ({ session: { send: async () => { throw new Error('session closed'); } }, close: async () => {} });
  assert.equal((await run(root, launch)).code, 1);
  assert.deepEqual([(await savedIn(root)).probes[0].screenshot, await readdir(out(root))], ['', ['results.json']]);
});

test('R4: sin sondas de interfaz no se abre ningún navegador', async (t) => {
  const root = await project(t, { cli: [CLI] });
  const { state, launch } = browser();
  assert.equal((await run(root, launch)).code, 0);
  assert.deepEqual(state, { launched: 0, closed: 0 });
});

test('R4: el navegador se cierra aunque algo reviente por el camino', async (t) => {
  const root = await project(t, { ui: [flow()] });
  const { state } = browser();
  const launch = async () => ({ get session() { throw new Error('roto'); }, close: async () => { state.closed += 1; } });
  await assert.rejects(run(root, launch), /roto/);
  assert.equal(state.closed, 1);
  assert.equal(existsSync(out(root)), false);
});

test('R4: ni la dirección ni un goto salen de esta máquina, salvo con --allow-remote', async (t) => {
  const cases = [[flow({ url: 'https://example.invalid/x' }), 'https://example.invalid/x'], [flow({ steps: [{ goto: '/bien' }, { goto: 'https://example.invalid/y' }] }), 'https://example.invalid/y'],
    [flow({ steps: [{ goto: '//example.invalid/z' }] }), 'http://example.invalid/z'], [flow({ url: 'file:///etc/passwd' }), 'file:///etc/passwd']];
  for (const [probe, remote] of cases) {
    const root = await project(t, { ui: [probe] });
    const { state, launch } = browser();
    const refused = await run(root, launch);
    assert.deepEqual([refused.code, refused.text, state.launched], [2, T.notLocal(remote), 0]);
    assert.equal((await run(root, launch, '--allow-remote')).code, 0);
  }
  const local = await project(t, { ui: [flow({ steps: [{ goto: '/bien' }] })] });
  assert.equal((await run(local, browser().launch)).code, 0);
});

test('R2: equipar deja juntos los árboles que se importan entre sí, y la herramienta emitida se puede cargar', async (t) => {
  const dir = await tempDir(t, 'chalc-049-emit-');
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  const manifest = JSON.parse(await readFile(join(dir, '.chalc', 'integrity.json'), 'utf8'));
  for (const rel of ['.chalc/probe/lib/flow.mjs', '.chalc/probe/lib/flowsteps.mjs', '.chalc/probe/lib/page.mjs', '.chalc/probe/lib/wait.mjs', '.chalc/design/lib/launch.mjs', '.chalc/gate/lib/flowshape.mjs', '.chalc/gate/lib/flowprobes.mjs']) assert.ok(rel in manifest.files, rel);
  assert.deepEqual(await integrityProblems(dir), []);
  const { pathToFileURL } = await import('node:url');
  const emitted = await import(pathToFileURL(join(dir, '.chalc', 'probe', 'probe.mjs')).href);
  assert.equal(typeof emitted.main, 'function');
});

test('R2: las capturas de una corrida anterior se quitan; lo que no es una captura se queda', async (t) => {
  const root = await project(t, { ui: [flow()] });
  await mkdir(out(root), { recursive: true });
  await writeFile(join(out(root), '7-flujo-viejo.png'), 'vieja');
  await writeFile(join(out(root), 'notas.txt'), 'mías');
  const { launch } = browser();
  assert.equal((await run(root, launch)).code, 0);
  assert.deepEqual((await readdir(out(root))).sort(), ['1-guardar-cliente.png', 'notas.txt', 'results.json']);
});

test('R2: solo con --allow-remote se le dice a la página que puede escribir fuera de esta máquina', async (t) => {
  const root = await project(t, { ui: [flow({ steps: [{ fill: '#a', value: 'x' }] })] });
  const fills = [];
  const answers = { 'Target.createBrowserContext': { browserContextId: 'C' }, 'Target.createTarget': { targetId: 'T' }, 'Target.attachToTarget': { sessionId: 'S' } };
  const evaluate = ({ expression }) => {
    if (expression.includes('return fill(')) { fills.push(expression.slice(expression.lastIndexOf('return fill('))); return { result: { value: '' } }; }
    return { result: { value: expression.includes('return progress(') ? 'complete' : 'http://localhost:3000/nuevo' } };
  };
  const launch = async () => ({ session: { send: async (method, params) => (method === 'Runtime.evaluate' ? evaluate(params) : answers[method] || {}) }, close: async () => {} });
  assert.equal((await run(root, launch)).code, 0);
  assert.equal((await run(root, launch, '--allow-remote')).code, 0);
  assert.deepEqual(fills.map((text) => text.split('\n')[0]), ['return fill("#a", "x");', 'return fill("#a", "x", true);']);
});
