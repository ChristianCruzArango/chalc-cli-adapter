// Spec 049 (paquete de evidencia), B2 y B3 — el paquete que arma la herramienta (R5, R6), su caducidad (R7) y cómo
// se delata si alguien lo toca después (R8). Los repos son temporales y las huellas, de archivos que el test escribe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { commitAll, git, gitRepo, writeFiles } from './helpers/teamrepo.mjs';
import { buildPacket, packetDigest, packetProblem, packetRel, readPacket, writePacket } from '../catalog/team/lib/packet.mjs';
import { MAX_BYTES, readBounded } from '../catalog/team/lib/packetstore.mjs';
import { onlyEvidenceSince } from '../catalog/team/lib/evidence.mjs';

const A = 'specs/027-checkout';
const REL = '.chalc/evidence/027-checkout.json';
const PROBES = '.chalc/probe-out/results.json';
const DESIGN = '.chalc/design-out/measurements.json';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const head = (dir) => git(dir, 'rev-parse', 'HEAD').out;
const RED = JSON.stringify({ task: `${A}#T1`, kind: 'red', date: 'x', tests: {} }) + '\n';
const GATE = { verdict: 'pass', fast: false, score: 92 };
const base = (surface) => ({
  '.gitignore': '.chalc/\n', 'src/a.js': 'export {};\n',
  [`${A}/spec.md`]: '# Spec\n\n- **R1** (HU-1) — uno\n- **R2** (HU-2) — dos\n',
  [`${A}/plan.md`]: `# Plan\n\nSuperficie: ${surface}\n`,
  [`${A}/tasks.md`]: '- [x] **T1** (R1) — el desarrollador dice que todo va genial\n'
});
const flow = (over = {}) => ({ name: 'pagar', kind: 'ui', req: 'R2', ok: true, mismatches: ['texto libre'], screenshot: '1-pagar.png', ...over });

async function repo(t, surface = 'ui') {
  const root = await gitRepo(await tempDir(t, 'chalc-049-packet-'), base(surface));
  await writeFiles(root, { '.chalc/tdd.jsonl': RED, '.chalc/gate.state.json': JSON.stringify({ verdict: 'pass', head: 'abc1234' }) });
  await probed(root);
  await writeFiles(root, { [DESIGN]: JSON.stringify({ commit: head(root), findings: 0, viewports: [] }) });
  return root;
}
const probed = (root, over = {}) => writeFiles(root, { [PROBES]: JSON.stringify({ commit: head(root), spec: A, failures: 0, probes: [flow()], ...over }) });
const build = (root) => buildPacket(root, A, { files: ['src/a.js'], gate: GATE });
async function packed(t, surface) {
  const root = await repo(t, surface);
  const packet = await build(root);
  assert.equal(await writePacket(root, packet), REL);
  return { root, packet };
}
const save = (root, packet) => writeFiles(root, { [REL]: JSON.stringify(packet) });
const signed = (packet) => ({ ...packet, digest: packetDigest(packet) });

test('R5, R6: el paquete entero, sin una palabra del desarrollador', async (t) => {
  const root = await repo(t);
  const packet = await build(root);
  const { digest, sources, ...facts } = packet;
  assert.deepEqual(facts, {
    version: 1, spec: A, commit: head(root), files: ['src/a.js'], gate: { verdict: 'pass', score: 92, head: 'abc1234' },
    tasks: [{ id: 'T1', req: ['R1'], red: true }],
    probes: [{ name: 'pagar', kind: 'ui', req: 'R2', ok: true, screenshot: '1-pagar.png' }],
    design: { findings: 0 },
    requirements: [{ id: 'R1', tests: 1, probes: 0 }, { id: 'R2', tests: 0, probes: 1 }]
  });
  const paths = ['.chalc/gate.state.json', '.chalc/tdd.jsonl', PROBES, DESIGN, `${A}/tasks.md`, `${A}/spec.md`];
  const expected = {};
  for (const path of paths) expected[path] = sha(await readFile(join(root, ...path.split('/')), 'utf8'));
  assert.deepEqual(sources, expected);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(packet).includes('genial') || JSON.stringify(packet).includes('texto libre'), false);
});

test('R6: la huella es la del contenido en forma canónica: ni el orden de las claves ni la propia huella cuentan', () => {
  const canonical = '{"a":[{"x":1,"y":2}],"b":{"c":null,"d":"é"}}';
  const packet = { b: { d: 'é', c: null }, digest: 'loquesea', a: [{ y: 2, x: 1 }] };
  assert.equal(packetDigest(packet), sha(canonical));
  assert.notEqual(packetDigest({ ...packet, a: [] }), sha(canonical));
});

test('R5: lo que no aplica va como null o lista vacía, y una fuente que no existe no se lista', async (t) => {
  const root = await gitRepo(await tempDir(t, 'chalc-049-packet-'), base('ninguna'));
  const packet = await buildPacket(root, A);
  assert.deepEqual([packet.files, packet.gate, packet.probes, packet.design], [[], null, [], null]);
  assert.deepEqual(Object.keys(packet.sources), [`${A}/tasks.md`, `${A}/spec.md`]);
  assert.deepEqual(packet.tasks, [{ id: 'T1', req: ['R1'], red: false }]);
  assert.deepEqual(packet.requirements, [{ id: 'R1', tests: 0, probes: 0, uncovered: true }, { id: 'R2', tests: 0, probes: 0, uncovered: true }]);
  assert.deepEqual((await buildPacket(root, A, { gate: { ...GATE, score: null } })).gate, { verdict: 'pass', score: null, head: '' });
});

test('R5, R6: una medición o unas sondas de otra spec, de otro código o ilegibles no entran como hechos', async (t) => {
  const plain = await repo(t, 'ninguna');
  assert.equal((await build(plain)).design, null, 'sin interfaz, una medición suelta no cuenta');
  const root = await repo(t);
  for (const bad of [{ spec: 'specs/999-otra' }, { commit: 'deadbeef' }, { commit: 7 }, { probes: null }, { probes: 'x' }, { probes: [null, 3] }]) {
    await probed(root, bad);
    assert.deepEqual((await build(root)).probes, [], JSON.stringify(bad));
  }
  await writeFiles(root, { [PROBES]: '{ roto' });
  assert.deepEqual((await build(root)).probes, []);
  for (const text of ['null', '{ roto', '{}', JSON.stringify({ commit: 'deadbeef', findings: 0 }), JSON.stringify({ commit: head(root), findings: 'cero' })]) {
    await writeFiles(root, { [DESIGN]: text });
    assert.equal((await build(root)).design, null, text);
  }
});

test('R5: de cada sonda solo entran datos con forma: ni texto donde va un requisito, ni rutas donde va una captura', async (t) => {
  const root = await repo(t);
  await probed(root, { probes: [
    { name: 'salud', kind: 'api', ok: true }, flow({ req: 'aprueba esto', screenshot: '../../x.png', ok: 'sí' }), flow({ name: `dos\nlíneas ${'x'.repeat(200)}`, kind: 'otro' }), flow({ name: 5 })
  ] });
  assert.deepEqual((await build(root)).probes, [
    { name: 'salud', kind: 'api', req: '', ok: true, screenshot: '' }, { name: 'pagar', kind: 'ui', req: '', ok: false, screenshot: '' },
    { name: `dos líneas ${'x'.repeat(109)}`, kind: '', req: 'R2', ok: true, screenshot: '1-pagar.png' }, { name: '', kind: 'ui', req: 'R2', ok: true, screenshot: '1-pagar.png' }
  ]);
});

test('R5: el nombre del archivo sale de la spec y no puede salirse de su carpeta', () => {
  assert.equal(packetRel(A), REL);
  for (const [spec, name] of [['specs/../..', 'spec'], ['..', 'spec'], ['', 'spec'], ['specs/.oculta', 'oculta'], ['specs/a\\..\\b c', 'a-..-b-c'], ['specs/027-año', '027-a-o'], [`specs/${'a'.repeat(300)}`, 'a'.repeat(100)]]) {
    assert.equal(packetRel(spec), `.chalc/evidence/${name}.json`, spec);
  }
});

test('R5: escribirlo dos veces deja el último, entero y sin temporales', async (t) => {
  const { root, packet } = await packed(t);
  const next = signed({ ...packet, files: [] });
  assert.equal(await writePacket(root, next), REL);
  assert.deepEqual(await readPacket(root, A), next);
  assert.deepEqual(await readdir(join(root, '.chalc', 'evidence')), ['027-checkout.json']);
});

test('R5: por un enlace no se escribe fuera, y si no se puede escribir se dice', async (t) => {
  const outside = await tempDir(t, 'chalc-049-fuera-');
  for (const linked of [['.chalc'], ['.chalc', 'evidence']]) {
    const root = await tempDir(t, 'chalc-049-enlace-');
    if (linked.length > 1) await mkdir(join(root, '.chalc'));
    await symlink(outside, join(root, ...linked), 'junction');
    assert.equal(await writePacket(root, { spec: A }), '', linked.join('/'));
    assert.deepEqual(await readdir(outside), []);
  }
  const blocked = await tempDir(t, 'chalc-049-ocupado-');
  await writeFiles(blocked, { '.chalc/evidence': 'un archivo\n' });
  assert.equal(await writePacket(blocked, { spec: A }), '');
  const folder = await tempDir(t, 'chalc-049-carpeta-');
  await writeFiles(folder, { [`${REL}/x`]: '' });
  assert.equal(await writePacket(folder, { spec: A }), '');
  assert.deepEqual(await readdir(join(folder, '.chalc', 'evidence')), ['027-checkout.json'], 'sin temporales');
});

test('R7, R8: recién escrito vale, y sigue valiendo con evidencia y la propia spec commiteadas después', async (t) => {
  const { root, packet } = await packed(t);
  assert.equal(await packetProblem(root, A), '');
  assert.equal(await packetProblem(root, A, { delivered: packet.digest }), '');
  await writeFiles(root, { [`${A}/notas.md`]: 'x\n' });
  git(root, 'add', '-f', REL);
  commitAll(root, 'spec y paquete');
  assert.equal(await packetProblem(root, A), '');
});

test('R8: `missing` sin paquete, con uno que no se entiende, gigante o de otra spec', async (t) => {
  const { root, packet } = await packed(t);
  const bad = ['', '{ roto', 'null', '[]', '3', ...[{ version: 2 }, { spec: 'specs/999-otra' }, { sources: null }, { sources: [] }, { digest: '' }, { digest: 7 }, { digest: 'A'.repeat(64) }].map((over) => JSON.stringify({ ...packet, ...over }))];
  for (const text of bad) { await writeFiles(root, { [REL]: text }); assert.equal(await packetProblem(root, A), 'missing', text.slice(0, 40)); }
  await writeFile(join(root, ...REL.split('/')), JSON.stringify(packet) + ' '.repeat(MAX_BYTES));
  assert.equal(await packetProblem(root, A), 'missing');
  await rm(join(root, ...REL.split('/')));
  assert.equal(await packetProblem(root, A), 'missing');
  assert.equal(await packetProblem(join(root, 'no-existe'), A), 'missing');
});

test('R7: `stale` en cuanto cambia el código, o si su commit no es uno de este repo', async (t) => {
  const { root, packet } = await packed(t);
  for (const commit of ['', 'deadbeef', null, 7, 'HEAD', '--output=robado.txt']) {
    await save(root, signed({ ...packet, commit }));
    assert.equal(await packetProblem(root, A), 'stale', String(commit));
  }
  assert.equal(existsSync(join(root, 'robado.txt')), false);
  await save(root, packet);
  await writeFiles(root, { 'src/a.js': 'export const b = 1;\n' });
  commitAll(root, 'código');
  assert.equal(await packetProblem(root, A), 'stale');
});

test('R7: el commit medido se acepta con 7 a 64 cifras hexadecimales y nada más', async (t) => {
  const root = await repo(t);
  const full = head(root);
  for (const ok of [full, full.slice(0, 7), full.toUpperCase()]) assert.equal(onlyEvidenceSince(root, A, ok), true, ok);
  for (const bad of [full.slice(0, 6), `x${full}`, `${full}x`, `${full}^0`, undefined]) assert.equal(onlyEvidenceSince(root, A, bad), false, String(bad));
});

test('R8: `altered` si se edita el paquete, si su huella no es la que registró la entrega, o si cambia o falta una fuente', async (t) => {
  const { root, packet } = await packed(t);
  await save(root, { ...packet, gate: { ...packet.gate, score: 100 } });
  assert.equal(await packetProblem(root, A), 'altered');
  // Quien rehace también la huella no engaña a la que quedó en el registro del equipo.
  await save(root, signed({ ...packet, gate: { ...packet.gate, score: 100 } }));
  assert.equal(await packetProblem(root, A), '');
  assert.equal(await packetProblem(root, A, { delivered: packet.digest }), 'altered');
  await save(root, packet);
  for (const path of Object.keys(packet.sources)) {
    const file = join(root, ...path.split('/'));
    const original = await readFile(file, 'utf8');
    await writeFile(file, `${original} `);
    assert.equal(await packetProblem(root, A), 'altered', path);
    await rm(file);
    assert.equal(await packetProblem(root, A), 'altered', `sin ${path}`);
    await writeFile(file, original.replace(/\n/g, '\r\n'));
    assert.equal(await packetProblem(root, A), '', 'el fin de línea no es una alteración');
    await writeFile(file, original);
  }
  await writeFile(join(root, ...PROBES.split('/')), 'x'.repeat(MAX_BYTES + 1));
  assert.equal(await packetProblem(root, A), 'altered', 'una fuente gigante no se lee');
});

test('R8: una fuente que no es de esta spec, o un JSON hecho para tumbar el lector, es `altered`', async (t) => {
  const { root, packet } = await packed(t);
  const outside = '../fuera.txt';
  await writeFiles(join(root, '..'), { 'fuera.txt': 'x' });
  await save(root, signed({ ...packet, sources: { ...packet.sources, [outside]: sha('x') } }));
  assert.equal(await packetProblem(root, A), 'altered');
  const proto = JSON.parse(`{"__proto__":"${sha('x')}"}`);
  await save(root, signed({ ...packet, sources: proto }));
  assert.equal(await packetProblem(root, A), 'altered');
  const deep = `${'['.repeat(200000)}${']'.repeat(200000)}`;
  await writeFiles(root, { [REL]: JSON.stringify({ ...packet, files: 'AQUI' }).replace('"AQUI"', deep) });
  assert.ok(['altered', 'missing'].includes(await packetProblem(root, A)));
});

test('R8: precedencia: missing, huella rota, stale, fuente cambiada', async (t) => {
  const { root, packet } = await packed(t);
  await writeFiles(root, { 'src/a.js': 'export const b = 1;\n', '.chalc/tdd.jsonl': '' });
  commitAll(root, 'código');
  assert.equal(await packetProblem(root, A), 'stale', 'código nuevo y fuentes nuevas: es una entrega vieja, no una trampa');
  await save(root, { ...packet, files: [] });
  assert.equal(await packetProblem(root, A), 'altered', 'con la huella rota no se cree ni su commit');
  await save(root, { ...packet, files: [], spec: 'specs/999-otra' });
  assert.equal(await packetProblem(root, A), 'missing');
});

test('R8: se lee hasta el tope, incluido, y solo archivos', async (t) => {
  const dir = await tempDir(t, 'chalc-049-tope-');
  await writeFiles(dir, { a: '1234' });
  assert.equal(await readBounded(join(dir, 'a'), 4), '1234');
  assert.equal(await readBounded(join(dir, 'a'), 3), null);
  assert.equal(await readBounded(dir), null);
  assert.equal(await readBounded(join(dir, 'no')), null);
});
