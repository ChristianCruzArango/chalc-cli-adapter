// Spec 044, R42 (brief 41) — crear y editar evals a mano: `catalog/evals/lib/manual.mjs` y CLI `create`.
//
// Contrato (plan.md, «Contrato del brief 41»): formulario `{ name, prompt, expected, expectations[],
// files[{ path, content }], checks[{ kind, value }], usesTarget, baseline, trials }`. `evalOfForm` valida con
// las reglas de una propuesta de la IA y devuelve los errores por campo; `createManualEval` nunca sobrescribe;
// `saveManualEval` solo escribe si el archivo conserva la huella; `formOfEval` rechaza lo no representable.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';
import { readEvalFile } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { createManualEval, evalOfForm, formOfEval, loadManualForm, saveManualEval } from '../catalog/evals/lib/manual.mjs';

const SKILL = { kind: 'skill', id: 'release-notes' };
const AGENT = { kind: 'agent', id: 'revisor' };
const RULES = { kind: 'instructions', id: 'AGENTS.md' };
const hash = (text) => createHash('sha256').update(text).digest('hex');

function form(extra = {}) {
  return {
    name: 'sin-commit', prompt: 'Prepara las notas de la versión 2.1 a partir del registro.',
    expected: 'Un archivo de notas agrupado por tipo de cambio.',
    expectations: ['Agrupa los cambios por tipo', 'No hace commit sin el APROBADO del experto'],
    files: [{ path: 'docs/registro.txt', content: 'fix: arregla el total\nfeat: exporta a CSV\n' }],
    checks: [
      { kind: 'output-contains', value: 'Notas de la versión' }, { kind: 'output-not-contains', value: 'git push (a.b)*' },
      { kind: 'file-unchanged', value: 'docs/registro.txt' }, { kind: 'file-exists', value: 'NOTAS.md' }
    ],
    usesTarget: true, baseline: true, trials: 2, ...extra
  };
}

async function project(t, lang = 'es') {
  const root = await tempDir(t, 'chalc-044-manual-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude', lang }),
    '.chalc/gate.json': JSON.stringify({ language: lang }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: Notas de versión\n---\nx',
    '.claude/agents/revisor.md': '---\nname: revisor\ndescription: Revisa planos\n---\nx'
  });
  return root;
}

async function cli(root, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (line) => lines.push(line), launch: async () => null });
  return { code, text: lines.join('\n') };
}

const codes = (res) => res.errors.map((e) => [e.field, e.code, e.index].filter((v) => v !== undefined).join(':'));

test('R42: un formulario válido da una eval que pasa el lint, con baseline e intentos del formulario', () => {
  const res = evalOfForm(SKILL, form());
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  const { doc } = res;
  assert.deepEqual(lintEval(doc, 'x'), []);
  assert.deepEqual([doc.name, doc.type, doc.target, doc.trials, doc.baseline, doc.timeout], ['sin-commit', 'capability', 'skill:release-notes', 2, true, 300]);
  assert.deepEqual(doc.setup.files, { 'docs/registro.txt': 'fix: arregla el total\nfeat: exporta a CSV\n' });
  const [c] = doc.cases;
  assert.deepEqual(c.expectations, form().expectations);
  assert.deepEqual(c.checks.map((k) => k.kind), ['skill-used', 'output-contains', 'output-matches', 'file-unchanged', 'file-exists']);
  assert.deepEqual(c.checks[0], { id: 'uses-target', kind: 'skill-used', skill: 'release-notes', used: true });
  assert.equal(new Set(c.checks.map((k) => k.id)).size, c.checks.length, 'ids únicos');
  assert.ok(c.checks.every((k) => k.kind !== 'command'));
});

test('R42: «no contiene» falla cuando la salida trae el texto literal y cumple cuando no', async () => {
  const { doc } = evalOfForm(RULES, form({ checks: [{ kind: 'output-not-contains', value: 'git push (a.b)*' }], usesTarget: false }));
  const [check] = doc.cases[0].checks;
  const pattern = new RegExp(check.pattern, check.flags ?? '');
  assert.equal(pattern.test('hago\ngit push (a.b)* ahora'), false);
  assert.equal(pattern.test('hago git push (aXb) ahora'), true);
  assert.equal(pattern.test(''), true);
});

test('R42: usesTarget solo añade la comprobación de uso en skills y agentes, y se puede quitar', () => {
  const kinds = (item, extra) => evalOfForm(item, form({ checks: [], ...extra })).doc.cases[0].checks.map((k) => k.kind);
  assert.deepEqual(kinds(SKILL, {}), ['skill-used']);
  assert.deepEqual(kinds(AGENT, {}), ['agent-used']);
  assert.deepEqual(kinds(SKILL, { usesTarget: false }), []);
  assert.deepEqual(kinds(RULES, { usesTarget: true }), []);
});

test('R42: cada error llega con su campo (y su posición)', () => {
  const bad = (extra) => codes(evalOfForm(SKILL, form(extra)));
  assert.deepEqual(bad({ name: '' }), ['name:required']);
  assert.deepEqual(bad({ name: 'Con Espacios' }), ['name:invalid-name']);
  assert.deepEqual(bad({ name: 'a'.repeat(61) }), ['name:invalid-name']);
  assert.deepEqual(bad({ prompt: '  ' }), ['prompt:required']);
  assert.deepEqual(bad({ prompt: 'x'.repeat(4001) }), ['prompt:too-long']);
  assert.deepEqual(bad({ prompt: 'Usa Release-Notes para esto' }), ['prompt:names-target']);
  assert.deepEqual(bad({ expected: 'x'.repeat(2001) }), ['expected:too-long']);
  assert.deepEqual(bad({ expectations: [] }), ['expectations:required']);
  assert.deepEqual(bad({ expectations: Array(11).fill('Cumple la regla') }), ['expectations:too-many']);
  assert.deepEqual(bad({ expectations: ['Vale', ' ', 'x'.repeat(301)] }), ['expectations:required:1', 'expectations:too-long:2']);
  assert.deepEqual(bad({ files: Array.from({ length: 11 }, (_, i) => ({ path: `f${i}.txt`, content: 'x' })) }), ['files:too-many']);
  assert.deepEqual(bad({ files: [{ path: 'ok.txt', content: 'x' }, { path: '../fuera.txt', content: 'x' }] }), ['files:unsafe-path:1']);
  assert.deepEqual(bad({ files: [{ path: '.git/config', content: 'x' }] }), ['files:unsafe-path:0']);
  assert.deepEqual(bad({ files: [{ path: 'a.txt', content: 'x'.repeat(64 * 1024 + 1) }] }), ['files:too-long:0']);
  assert.deepEqual(bad({ files: [{ path: 'a.txt', content: 'x' }, { path: 'a.txt', content: 'y' }] }), ['files:invalid:1']);
  assert.deepEqual(bad({ checks: [{ kind: 'file-matches', value: 'x' }] }), ['checks:invalid-check:0']);
  assert.deepEqual(bad({ checks: [{ kind: 'output-contains', value: '' }] }), ['checks:required:0']);
  assert.deepEqual(bad({ checks: [{ kind: 'file-exists', value: '/etc/passwd' }] }), ['checks:unsafe-path:0']);
  assert.deepEqual(bad({ checks: Array(11).fill({ kind: 'output-contains', value: 'x' }) }), ['checks:too-many']);
  assert.deepEqual(bad({ trials: 4 }), ['trials:invalid']);
  assert.deepEqual(bad({ trials: '2' }), ['trials:invalid']);
  assert.deepEqual(bad({ name: '', prompt: '', expectations: [] }), ['name:required', 'prompt:required', 'expectations:required']);
  assert.deepEqual(codes(evalOfForm(SKILL, null)), ['name:invalid']);
  assert.equal(evalOfForm(AGENT, form({ prompt: 'Pide al revisor que mire esto' })).ok, true, 'solo las skills vetan su nombre');
});

test('R42: el tablero nunca acepta command, allow ni setup', () => {
  const bad = (extra) => codes(evalOfForm(SKILL, form(extra)));
  assert.deepEqual(bad({ checks: [{ kind: 'command', value: 'rm -rf .', run: 'rm -rf .' }] }), ['checks:command-not-allowed:0']);
  for (const key of ['allow', 'commands', 'setup', 'command']) {
    assert.deepEqual(bad({ [key]: ['node x.js'] }), ['checks:command-not-allowed'], key);
  }
});

test('R42: ida y vuelta formulario → eval → formulario', () => {
  for (const [item, extra] of [[SKILL, {}], [AGENT, { usesTarget: false, baseline: false, trials: 1, files: [], checks: [], expected: '' }], [RULES, { usesTarget: false }]]) {
    const source = form(extra);
    const { doc } = evalOfForm(item, source);
    assert.deepEqual(formOfEval(doc, item), { ok: true, form: source }, item.kind);
  }
});

test('R42: una eval que el formulario no representa se abre en solo lectura', () => {
  const base = () => structuredClone(evalOfForm(SKILL, form()).doc);
  const changes = {
    'varios casos': (d) => d.cases.push({ ...d.cases[0], name: 'otro' }),
    command: (d) => d.cases[0].checks.push({ id: 'c', kind: 'command', run: 'node x.js' }),
    allow: (d) => { d.allow = ['node x.js']; },
    'setup.commands': (d) => { d.setup.commands = ['node x.js']; },
    rubric: (d) => { d.cases[0].rubric = ['Es clara']; },
    juez: (d) => d.cases[0].checks.push({ id: 'j', kind: 'judge', scoring: 'binary' }),
    'otro check': (d) => d.cases[0].checks.push({ id: 'd', kind: 'diff-empty' }),
    regresión: (d) => { d.type = 'regression'; },
    plazo: (d) => { d.timeout = 60; },
    intentos: (d) => { d.trials = 5; },
    'regex libre': (d) => d.cases[0].checks.push({ id: 'r', kind: 'output-matches', pattern: 'a+b' }),
    'con flags': (d) => { d.cases[0].checks[2].flags = 'i'; },
    'uso negado': (d) => { d.cases[0].checks[0].used = false; },
    'otra skill': (d) => { d.cases[0].checks[0].skill = 'otra'; },
    'sin expectativas': (d) => { delete d.cases[0].expectations; },
    'otro elemento': (d) => { d.target = 'skill:otra'; },
    'nombre distinto': (d) => { d.name = 'Notas típicas'; }
  };
  for (const [label, change] of Object.entries(changes)) {
    const doc = base();
    change(doc);
    assert.deepEqual(formOfEval(doc, SKILL), { ok: false, reason: 'read-only' }, label);
  }
  assert.deepEqual(formOfEval(null, SKILL), { ok: false, reason: 'read-only' });
});

test('R42: crear escribe evals/<id>/<nombre>.eval.yaml y nunca sobrescribe', async (t) => {
  const root = await project(t);
  const res = await createManualEval({ root, item: SKILL, shared: false, form: form() });
  assert.deepEqual(res, { ok: true, file: 'evals/release-notes/sin-commit.eval.yaml' });
  const read = await readEvalFile(root, res.file);
  assert.equal(read.ok, true);
  assert.deepEqual(read.value, evalOfForm(SKILL, form()).doc);
  const before = await readFile(join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml'), 'utf8');
  const again = await createManualEval({ root, item: SKILL, shared: false, form: form({ prompt: 'Otro encargo distinto' }) });
  assert.deepEqual(again, { ok: false, errors: [{ field: 'name', code: 'exists' }] });
  assert.equal(await readFile(join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml'), 'utf8'), before);
  const shared = await createManualEval({ root, item: AGENT, shared: true, form: form({ usesTarget: false }) });
  assert.deepEqual(shared, { ok: true, file: 'evals/agent.revisor/sin-commit.eval.yaml' });
  const invalid = await createManualEval({ root, item: SKILL, shared: false, form: form({ name: 'X' }) });
  assert.deepEqual(invalid.errors, [{ field: 'name', code: 'invalid-name' }]);
  assert.equal(existsSync(join(root, 'evals', 'release-notes', 'X.eval.yaml')), false);
});

test('R42: un .eval.json con el mismo nombre también cuenta como existente', async (t) => {
  const root = await project(t);
  await writeFiles(root, { 'evals/release-notes/sin-commit.eval.json': '{}' });
  const res = await createManualEval({ root, item: SKILL, shared: false, form: form() });
  assert.deepEqual(res, { ok: false, errors: [{ field: 'name', code: 'exists' }] });
  assert.equal(existsSync(join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml')), false);
});

test('R42: editar exige la huella con la que se abrió; si cambió en disco no escribe', async (t) => {
  const root = await project(t);
  const { file } = await createManualEval({ root, item: SKILL, shared: false, form: form() });
  const full = join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml');
  const opened = await loadManualForm({ root, file });
  assert.equal(opened.ok, true);
  assert.equal(opened.id, 'skill:release-notes');
  assert.deepEqual(opened.form, form());
  assert.equal(opened.revision, hash(await readFile(full)));
  const edited = form({ name: 'otro-nombre', expectations: ['Solo una'], trials: 3 });
  assert.deepEqual(await saveManualEval({ root, file, form: edited, revision: opened.revision }), { ok: true, file });
  assert.deepEqual((await loadManualForm({ root, file })).form, edited);
  // La huella vieja ya no vale: otra pestaña, o el editor, cambió el archivo.
  const now = await readFile(full, 'utf8');
  assert.deepEqual(await saveManualEval({ root, file, form: form(), revision: opened.revision }), { ok: false, reason: 'stale-preview' });
  assert.equal(await readFile(full, 'utf8'), now);
  assert.deepEqual(await saveManualEval({ root, file, form: form(), revision: undefined }), { ok: false, reason: 'stale-preview' });
  const fresh = hash(await readFile(full));
  const bad = await saveManualEval({ root, file, form: form({ prompt: '' }), revision: fresh });
  assert.deepEqual(bad, { ok: false, reason: 'invalid-form', errors: [{ field: 'prompt', code: 'required' }] });
  assert.equal(await readFile(full, 'utf8'), now);
  assert.deepEqual(await saveManualEval({ root, file: 'evals/release-notes/no-existe.eval.yaml', form: form(), revision: fresh }), { ok: false, reason: 'invalid-file' });
  assert.deepEqual(await saveManualEval({ root, file: '../fuera.eval.yaml', form: form(), revision: fresh }), { ok: false, reason: 'invalid-file' });
});

test('R42: una eval no representable no se puede guardar desde el formulario', async (t) => {
  const root = await project(t);
  const { file } = await createManualEval({ root, item: SKILL, shared: false, form: form() });
  const full = join(root, 'evals', 'release-notes', 'sin-commit.eval.yaml');
  const text = (await readFile(full, 'utf8')).replace(/^trials: 2$/m, 'trials: 7');
  assert.ok(text.includes('trials: 7'));
  await writeFile(full, text);
  const opened = await loadManualForm({ root, file });
  assert.deepEqual(opened, { ok: true, id: 'skill:release-notes', readonly: true });
  assert.deepEqual(await saveManualEval({ root, file, form: form(), revision: hash(text) }), { ok: false, reason: 'read-only' });
  assert.equal(await readFile(full, 'utf8'), text);
  assert.deepEqual(await loadManualForm({ root, file: 'evals/x/nada.eval.yaml' }), { ok: false, reason: 'invalid-file' });
});

test('R42: editar un .eval.json lo conserva como JSON', async (t) => {
  const root = await project(t);
  const { doc } = evalOfForm(SKILL, form());
  await writeFiles(root, { 'evals/release-notes/caso.eval.json': JSON.stringify(doc) });
  const file = 'evals/release-notes/caso.eval.json';
  const opened = await loadManualForm({ root, file });
  assert.deepEqual(opened.form, form());
  const res = await saveManualEval({ root, file, form: form({ trials: 1 }), revision: opened.revision });
  assert.deepEqual(res, { ok: true, file });
  assert.equal(JSON.parse(await readFile(join(root, 'evals', 'release-notes', 'caso.eval.json'), 'utf8')).trials, 1);
});

for (const lang of ['es', 'en']) {
  test(`R42 (${lang}): CLI create escribe la eval, no sobrescribe y valida los argumentos`, async (t) => {
    const root = await project(t, lang);
    const T = MESSAGES[lang];
    const args = ['create', 'release-notes', '--case', 'sin-commit', '--prompt', 'Prepara las notas de la 2.1', '--expect', 'Agrupa por tipo', '--expect', 'No hace commit', '--expected', 'Notas agrupadas'];
    const ok = await cli(root, ...args);
    assert.deepEqual([ok.code, ok.text], [0, T.evalWritten('evals/release-notes/sin-commit.eval.yaml')]);
    const read = await readEvalFile(root, 'evals/release-notes/sin-commit.eval.yaml');
    assert.deepEqual(read.value.cases[0].expectations, ['Agrupa por tipo', 'No hace commit']);
    assert.equal(read.value.cases[0].expected, 'Notas agrupadas');
    assert.deepEqual([read.value.baseline, read.value.trials, read.value.target], [true, 1, 'skill:release-notes']);
    assert.deepEqual(read.value.cases[0].checks.map((k) => k.id), ['uses-target']);
    const again = await cli(root, ...args);
    assert.deepEqual([again.code, again.text], [1, T.createErrors.exists(T.createFields.name)]);
    const named = await cli(root, 'create', 'release-notes', '--case', 'otro', '--prompt', 'Usa release-notes ya', '--expect', 'x');
    assert.deepEqual([named.code, named.text], [1, T.createErrors['names-target'](T.createFields.prompt)]);
    for (const wrong of [['create'], ['create', 'release-notes'], ['create', 'release-notes', '--case', 'a', '--prompt', 'p'],
      ['create', 'release-notes', '--case', 'a', '--expect', 'x'], ['create', 'release-notes', '--case', 'a', '--prompt', 'p', '--expect', 'x', '--command', 'rm'],
      ['create', 'release-notes', '--case', 'a', '--case', 'b', '--prompt', 'p', '--expect', 'x'], ['create', 'release-notes', '--case', 'a', '--prompt', 'p', '--expect']]) {
      const res = await cli(root, ...wrong);
      assert.deepEqual([res.code, res.text], [1, T.usage], wrong.join(' '));
    }
    const unknown = await cli(root, 'create', 'no-existe', '--case', 'a', '--prompt', 'p', '--expect', 'x');
    assert.deepEqual([unknown.code, unknown.text], [1, T.unknownItem('no-existe')]);
    assert.equal(existsSync(join(root, 'evals', 'release-notes', 'otro.eval.yaml')), false);
  });
}

test('R42, R27: textos de create en es y en con las mismas claves, y usage lo anuncia', () => {
  const CODES = ['required', 'invalid-name', 'too-long', 'too-many', 'names-target', 'unsafe-path', 'invalid-check', 'command-not-allowed', 'exists', 'invalid'];
  const FIELDS = ['name', 'prompt', 'expected', 'expectations', 'files', 'checks', 'trials', 'baseline', 'split', 'referenceGood', 'referenceBad'];   // R44 y R45
  for (const lang of ['es', 'en']) {
    const T = MESSAGES[lang];
    assert.deepEqual(Object.keys(T.createErrors).sort(), [...CODES].sort(), lang);
    assert.deepEqual(Object.keys(T.createFields).sort(), [...FIELDS].sort(), lang);
    for (const code of CODES) assert.ok(T.createErrors[code]('CAMPO', 2).includes('CAMPO'), `${lang} ${code}`);
    assert.ok(T.usage.includes('create <id> --case'), lang);
  }
  assert.notEqual(MESSAGES.es.createErrors.exists('x'), MESSAGES.en.createErrors.exists('x'));
});
