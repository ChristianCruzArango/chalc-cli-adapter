// Spec 049 (sondas de interfaz), A2 — una spec con interfaz lleva las sondas de su flujo, y cada una prueba un
// requisito que existe (R1); a las specs aprobadas antes de que esto existiera no se les pide (R20).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { coherentSpec, coherentTexts, sealFor } from './helpers/coherentspec.mjs';
import { flowProbesProblems } from '../catalog/gate/lib/flowprobes.mjs';
import { specFacts } from '../catalog/gate/lib/specfacts.mjs';
import { messageOf } from '../catalog/gate/lib/i18n.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';
import { parseProbes } from '../catalog/probe/lib/probes.mjs';

const DIR = 'specs/001-demo';
const FILE = `${DIR}/probes.json`;
const SDD = new URL('../catalog/methods/sdd/', import.meta.url);
const texts = (surface, probes) => ({ ...coherentTexts(), 'plan.md': `${coherentTexts()['plan.md']}\nSuperficie: ${surface}\n`, ...(surface.includes('ui') ? { 'design.md': '# Diseño\n' } : {}), ...(probes === undefined ? {} : { 'probes.json': probes }) });
const ui = (req, name = 'flujo') => ({ name, req, url: 'http://localhost:3000/', expect: [{ visible: '#a' }] });
const pretty = (value) => JSON.stringify(value, null, 2);
const API = pretty({ api: [{ name: 'salud', url: 'http://localhost/x', expect: { status: 200 } }] });
const missing = [{ file: FILE, line: 1, rule: RULES.flowProbesMissing, data: {} }];
const check = (files, extra = {}) => flowProbesProblems({ dir: DIR, files, ...extra });

test('R1: con interfaz hace falta al menos una sonda ui; las de api no la sustituyen', () => {
  assert.deepEqual(check(texts('ui')), missing);
  assert.deepEqual(check(texts('ui', '  \n')), missing);
  assert.deepEqual(check(texts('ui, api', API)), missing);
  assert.deepEqual(check(texts('ui', pretty({ ui: [ui('R1')] }))), []);
  assert.deepEqual(check(texts('api')), [], 'sin interfaz no se piden');
  assert.deepEqual(check(coherentTexts()), []);
});

test('R1: un requisito que la spec no declara se dice con la línea de su sonda', () => {
  const probes = pretty({ ui: [ui('R1', 'uno'), ui('R9', 'dos "b"'), ui('R10', 'tres')] });
  const lines = probes.split('\n');
  const at = (needle) => lines.findIndex((line) => line.includes(needle)) + 1;
  const found = [
    { file: FILE, line: at('dos'), rule: RULES.probeUnknownRequirement, data: { id: 'R9', name: 'dos "b"' } },
    { file: FILE, line: at('tres'), rule: RULES.probeUnknownRequirement, data: { id: 'R10', name: 'tres' } }
  ];
  assert.ok(at('dos') > 1 && at('tres') > at('dos'));
  assert.deepEqual(check(texts('ui', probes)), found);
  assert.deepEqual(check(texts('ui', probes.replace(/\n/g, '\r\n'))), found, 'con fin de línea de Windows');
  assert.deepEqual(check(texts('ninguna', probes)), found, 'aunque el plan no declare la superficie');
  assert.equal(check(texts('ui', pretty({ ui: [ui('R9', ' con espacios ')] })))[0].line, 1, 'si no se localiza, la primera');
});

test('R1: lo que ya reporta otra regla no se repite: archivo ilegible, spec.md ausente o sin carpeta', () => {
  assert.deepEqual(check(texts('ui', '{ roto')), []);
  assert.deepEqual(check({ ...texts('ui', pretty({ ui: [ui('R9')] })), 'spec.md': null }), []);
  assert.deepEqual(flowProbesProblems({ dir: '', files: {} }), []);
});

test('R20: con sello vigente no se comprueba nada; con uno anterior no se exige que haya sondas, pero sí que cuadren', () => {
  const wrong = texts('ui', pretty({ ui: [ui('R9')] }));
  assert.deepEqual(check(texts('ui'), { seal: {}, approved: true }), []);
  assert.deepEqual(check(wrong, { seal: {}, approved: true }), []);
  assert.deepEqual(check(texts('ui'), { seal: {}, approved: false }), []);
  assert.deepEqual(check(wrong, { seal: {}, approved: false }).map((p) => p.rule), [RULES.probeUnknownRequirement]);
});

async function facts(t, given, { sealed = false, seal } = {}) {
  const root = await tempDir(t, 'chalc-049-spec-');
  await writeFiles(root, { ...coherentSpec(DIR, { texts: given, sealed }), ...(seal ? { '.chalc/seals/001-demo.spec.json': JSON.stringify(seal) } : {}) });
  return specFacts(root, 'specs');
}

test('R1, R20: specFacts lo incluye: sin aprobar bloquea; una spec con interfaz ya aprobada sin sondas sigue aprobada', async (t) => {
  const fresh = await facts(t, texts('ui'));
  assert.deepEqual([fresh.approved, fresh.problems], [false, missing]);
  const old = await facts(t, texts('ui'), { sealed: true });
  assert.deepEqual([old.approved, old.problems], [true, []]);
  const edited = await facts(t, texts('ui'), { seal: { ...sealFor(DIR, texts('ui')), fingerprint: '0123456789abcdef' } });
  assert.deepEqual([edited.approved, edited.problems], [false, []]);
});

test('R1: las dos reglas se explican en los dos idiomas, y la de archivo inválido nombra lo que pide una sonda ui', () => {
  for (const lang of ['es', 'en']) {
    const absent = messageOf(RULES.flowProbesMissing, {}, lang);
    for (const piece of ['probes.json', 'specs/_template/probes.json', '`ui`']) assert.ok(absent.includes(piece), `${lang} ${piece}`);
    const unknown = messageOf(RULES.probeUnknownRequirement, { id: 'R9', name: 'guardar' }, lang);
    assert.ok(unknown.includes('R9') && unknown.includes('guardar'), unknown);
    assert.ok(messageOf(RULES.probesInvalid, { problem: 'no-req:x' }, lang).includes('req'));
  }
});

for (const scaffold of ['scaffold-lite', 'scaffold-lite-en', 'scaffold-full', 'scaffold-full-en']) {
  test(`R1 (${scaffold}): la plantilla trae una sonda ui de ejemplo que se puede leer`, async () => {
    const probes = parseProbes(await readFile(new URL(`${scaffold}/specs/_template/probes.json`, SDD), 'utf8'));
    assert.deepEqual([probes.problem, probes.ui.length, probes.ui[0].req], ['', 1, 'R1']);
  });
}

for (const rules of ['rules-lite.md', 'rules-full.md', 'rules-lite.en.md', 'rules-full.en.md']) {
  test(`R1 (${rules}): las reglas del método piden las sondas ui`, async () => {
    assert.ok((await readFile(new URL(rules, SDD), 'utf8')).includes('sondas `ui`') || (await readFile(new URL(rules, SDD), 'utf8')).includes('`ui` probes'));
  });
}

test('R1, R2: el especificador sabe escribir las sondas ui y el desarrollador, correrlas sin tocarlas', async () => {
  const role = (name) => readFile(new URL(`../catalog/agents/${name}`, import.meta.url), 'utf8');
  for (const file of ['especificador/agent.md', 'especificador/agent.en.md']) {
    const text = await role(file);
    for (const piece of ['probes.json', '`req`', 'data-testid', '`goto`', '`click`', '`fill`', '`press`', '`wait`', '`visible`', '`hidden`', '`count`', 'text=']) assert.ok(text.includes(piece), `${file} ${piece}`);
  }
  for (const [file, heading] of [['desarrollador/agent.md', '## Entrega'], ['desarrollador/agent.en.md', '## Delivery']]) {
    const delivery = (await role(file)).split(heading)[1];
    assert.equal(delivery.split('node .chalc/probe.mjs run --spec').length, 3, `${file}: con interfaz y sin ella`);
  }
});
