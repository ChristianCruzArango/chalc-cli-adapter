// Spec 044 (evals de las personalizaciones), Bloque 2 — pruebas complementarias y de mutación
// sobre `yamlsubset.mjs`, `evalfile.mjs`, `evallint.mjs`, `draft.mjs` y los subcomandos `lint` y `new`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { parseYamlSubset, readEvalFile, listEvalFiles } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { buildTypicalDraft, buildTriggerDraft, writeDrafts } from '../catalog/evals/lib/draft.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const FILE = 'evals/demo/test.eval.yaml';

async function runCli(root, ...args) {
  const lines = [];
  const code = await main({
    argv: ['node', 'evals.mjs', ...args],
    cwd: root,
    write: (line) => lines.push(line),
    launch: async () => null
  });
  return { code, text: lines.join('\n'), lines };
}

function validEval() {
  return {
    name: 'demo',
    type: 'capability',
    target: 'skill:demo',
    trials: 1,
    timeout: 60,
    baseline: false,
    setup: { files: { 'a.txt': 'hola' }, commands: ['echo ok'] },
    cases: [{
      name: 'c1',
      prompt: 'Haz algo.',
      rubric: ['Sin inventar'],
      checks: [
        { id: 'k1', kind: 'output-contains', text: 'ok' },
        { id: 'k2', kind: 'output-matches', pattern: '^ok$', flags: 'im' },
        { id: 'k3', kind: 'file-exists', path: 'a.txt' },
        { id: 'k4', kind: 'file-contains', path: 'a.txt', text: 'hola' },
        { id: 'k5', kind: 'file-matches', path: 'a.txt', pattern: 'ho', flags: 'i' },
        { id: 'k6', kind: 'file-unchanged', path: 'a.txt' },
        { id: 'k7', kind: 'diff-empty' },
        { id: 'k8', kind: 'command', run: 'node -v', exit: 0, output: '^v\\d+' },
        { id: 'k9', kind: 'skill-used', skill: 'demo', used: true },
        { id: 'k10', kind: 'tool-called', tool: 'read', called: false },
        { id: 'k11', kind: 'max-turns', max: 5 },
        { id: 'k12', kind: 'max-time', seconds: 10 },
        { id: 'k13', kind: 'judge', scoring: 'scale' }
      ]
    }]
  };
}

const errCodes = (errors) => errors.map((e) => `${e.field}:${e.code}`).sort();

test('R6: YAML acotado — vacío, comentarios, CRLF, escalares raíz, secuencias raíz y compactas', () => {
  assert.deepEqual(parseYamlSubset(''), { ok: true, value: null });
  assert.deepEqual(parseYamlSubset('# solo comentario\n   \n'), { ok: true, value: null });
  assert.deepEqual(parseYamlSubset('hola\n'), { ok: true, value: 'hola' });
  assert.deepEqual(parseYamlSubset('42\n'), { ok: true, value: 42 });
  assert.deepEqual(parseYamlSubset('"texto"\n'), { ok: true, value: 'texto' });
  assert.deepEqual(parseYamlSubset('a: 1\r\nb: true\r\n'), { ok: true, value: { a: 1, b: true } });
  assert.deepEqual(parseYamlSubset('- uno\n- dos\n'), { ok: true, value: ['uno', 'dos'] });
  assert.deepEqual(parseYamlSubset('- a: 1\n  b: 2\n- a: 3\n'), { ok: true, value: [{ a: 1, b: 2 }, { a: 3 }] });

  // Secuencia compacta al mismo nivel que la clave padre y regreso al mapa padre.
  const compact = 'items:\n- uno\n- dos\nnext: 1\n';
  assert.deepEqual(parseYamlSubset(compact), { ok: true, value: { items: ['uno', 'dos'], next: 1 } });

  // Clave con valor vacío o solo comentario seguida por hermana → null.
  assert.deepEqual(parseYamlSubset('a:\nb: # comentario\nc: 3\n'), { ok: true, value: { a: null, b: null, c: 3 } });

  // Elemento de secuencia vacío con mapa/lista anidados o seguido por otro elemento.
  assert.deepEqual(parseYamlSubset('-\n  k: 1\n-\n  - x\n-\n- fin\n'), { ok: true, value: [{ k: 1 }, ['x'], null, 'fin'] });
  assert.deepEqual(parseYamlSubset('- # comentario\n  k: 2\n'), { ok: true, value: [{ k: 2 }] });
});

test('R6: YAML acotado — claves entre comillas, escapes, comentarios tras comillas y errores de comillas', () => {
  const quoted = '"a: b": "hola\\"mundo" # nota\n\'c: d\': \'it\'\'s\'   # nota\n"e" : 1.5e2\n';
  assert.deepEqual(parseYamlSubset(quoted), { ok: true, value: { 'a: b': 'hola"mundo', 'c: d': "it's", e: 150 } });
  assert.deepEqual(parseYamlSubset('- "solo: texto"\n- \'otro: texto\'\n'), { ok: true, value: ['solo: texto', 'otro: texto'] });

  const badQuotes = [
    ['name: "hola" basura\n', 1, 'bad-quote'],
    ['name: \'hola\' basura\n', 1, 'bad-quote'],
    ['name: \'sin cerrar\n', 1, 'bad-quote'],
    ['name: "escape \\q malo"\n', 1, 'bad-quote'],
    ['"clave sin cerrar: 1\n', 1, 'bad-quote'],
    ['"clave \\q": 1\n', 1, 'bad-quote']
  ];
  for (const [text, line, code] of badQuotes) {
    assert.deepEqual(parseYamlSubset(text), { ok: false, line, code }, text);
  }
});

test('R6: YAML acotado — bloques | y > con modificadores -/+, párrafos, bloques vacíos y errores', () => {
  const blocks = [
    'lit: |-',
    '  uno',
    '  dos',
    '',
    'keep: |+',
    '  alfa',
    '',
    'fold: >',
    '  primera',
    '  linea',
    '',
    '  segundo',
    '  parrafo',
    'foldStrip: >-',
    '  a',
    '  b',
    'vacio: |',
    'vacioKeep: |+',
    '',
    'lista:',
    '  - |-',
    '    item1',
    '    item2',
    '  - >',
    '    x',
    '    y',
    ''
  ].join('\n');
  const res = parseYamlSubset(blocks);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.value.lit, 'uno\ndos');
  assert.equal(res.value.keep, 'alfa\n\n');
  assert.equal(res.value.fold, 'primera linea\nsegundo parrafo\n');
  assert.equal(res.value.foldStrip, 'a b');
  assert.equal(res.value.vacio, '');
  assert.equal(res.value.vacioKeep, '\n');
  assert.deepEqual(res.value.lista, ['item1\nitem2', 'x y\n']);

  // Bloques con errores: cabecera no soportada, tab en sangría y sangría más corta que el bloque.
  assert.deepEqual(parseYamlSubset('a: |2\n  x\n'), { ok: false, line: 1, code: 'unsupported' });
  assert.deepEqual(parseYamlSubset('a:\n  - | bad\n    x\n'), { ok: false, line: 2, code: 'unsupported' });
  assert.deepEqual(parseYamlSubset('a: |\n  \tx\n'), { ok: false, line: 2, code: 'tab-indent' });
  assert.deepEqual(parseYamlSubset('a: |\n    uno\n  dos\n'), { ok: false, line: 3, code: 'bad-indent' });
  assert.deepEqual(parseYamlSubset('a:\n  - |\n    uno\n   dos\n'), { ok: false, line: 4, code: 'bad-indent' });
});

test('R6: YAML acotado — rechazos estructurales, claves prohibidas, límites de profundidad 32 vs 33', () => {
  const bad = [
    ['...\n', 1, 'unsupported'],
    ['[1, 2]\n', 1, 'unsupported'],
    ['{ a: 1 }\n', 1, 'unsupported'],
    [': sin-clave\n', 1, 'unsupported'],
    ['a:\n  - { k: v }\n', 2, 'unsupported'],
    ['a:\n  - [1]\n', 2, 'unsupported'],
    ['a:\n  - *alias\n', 2, 'unsupported'],
    ['a:\n  -\tx\n', 2, 'tab-indent'],
    ['a:\n  - \tx\n', 2, 'tab-indent'],
    ['constructor: 1\n', 1, 'forbidden-key'],
    ['prototype: 1\n', 1, 'forbidden-key'],
    ['solo\notra\n', 2, 'bad-indent'],
    ['a: 1\n  b: 2\n', 2, 'bad-indent'],
    ['a: 1\n- x\n', 2, 'bad-indent'],
    ['- a\nb: 1\n', 2, 'bad-indent'],
    ['a: 1\nsin-dos-puntos\n', 2, 'bad-indent'],
    ['- a\n  sin-guion\n', 2, 'bad-indent']
  ];
  for (const [text, line, code] of bad) {
    assert.deepEqual(parseYamlSubset(text), { ok: false, line, code }, JSON.stringify(text));
  }

  // Exactamente 32 niveles funciona; 33 falla con too-deep.
  const nested = (depth) => {
    let out = '';
    for (let i = 0; i < depth - 1; i += 1) out += `${' '.repeat(i * 2)}k${i}:\n`;
    return `${out}${' '.repeat((depth - 1) * 2)}fin: 1\n`;
  };
  assert.equal(parseYamlSubset(nested(32)).ok, true);
  assert.deepEqual(parseYamlSubset(nested(33)), { ok: false, line: 33, code: 'too-deep' });

  // Inline map en secuencia al límite 32 → 33 falla con too-deep.
  let seqNested = '';
  for (let i = 0; i < 31; i += 1) seqNested += `${' '.repeat(i * 2)}k${i}:\n`;
  seqNested += `${' '.repeat(62)}- a: 1\n`;
  assert.deepEqual(parseYamlSubset(seqNested), { ok: false, line: 32, code: 'too-deep' });
});

test('R6: readEvalFile y listEvalFiles — extensiones, tamaño exacto, rutas inválidas, JSON profundo/prohibido y topes', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-file-');
  const exactOneMiB = `name: ${'a'.repeat(1024 * 1024 - 7)}\n`;
  assert.equal(Buffer.byteLength(exactOneMiB, 'utf8'), 1024 * 1024);

  let deepJson = 1;
  for (let i = 0; i < 33; i += 1) deepJson = { k: deepJson };
  let okJson = 1;
  for (let i = 0; i < 32; i += 1) okJson = { k: okJson };
  let deepArr = 1;
  for (let i = 0; i < 33; i += 1) deepArr = [deepArr];

  await writeFiles(root, {
    'top.eval.yaml': 'name: raiz\n',
    'evals/ok/exacto.eval.yaml': exactOneMiB,
    'evals/ok/otro.txt': 'hola',
    'evals/ok/ctor.eval.json': JSON.stringify({ list: [[{ constructor: 1 }]] }),
    'evals/ok/proto2.eval.json': JSON.stringify({ nested: { prototype: 1 } }),
    'evals/ok/ok32.eval.json': JSON.stringify(okJson),
    'evals/ok/deep.eval.json': JSON.stringify(deepJson),
    'evals/ok/deeparr.eval.json': JSON.stringify(deepArr),
    'evals/d1/d2/d3/d4/d5/d6/d7/d8/dentro.eval.yaml': 'name: dentro\n',
    'evals/d1/d2/d3/d4/d5/d6/d7/d8/d9/fuera.eval.yaml': 'name: fuera\n'
  });
  await mkdir(join(root, 'evals', 'ok', 'carpeta.eval.yaml'), { recursive: true });

  assert.deepEqual(await readEvalFile(root, 'top.eval.yaml'), { ok: true, value: { name: 'raiz' } });
  assert.equal((await readEvalFile(root, 'evals/ok/exacto.eval.yaml')).ok, true);
  assert.equal((await readEvalFile(root, 'evals/ok/ok32.eval.json')).ok, true);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/otro.txt')).errors, [{ file: 'evals/ok/otro.txt', code: 'unsupported' }]);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/ctor.eval.json')).errors, [{ file: 'evals/ok/ctor.eval.json', code: 'forbidden-key' }]);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/proto2.eval.json')).errors, [{ file: 'evals/ok/proto2.eval.json', code: 'forbidden-key' }]);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/deep.eval.json')).errors, [{ file: 'evals/ok/deep.eval.json', code: 'too-deep' }]);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/deeparr.eval.json')).errors, [{ file: 'evals/ok/deeparr.eval.json', code: 'too-deep' }]);
  assert.deepEqual((await readEvalFile(root, '../fuera.eval.yaml')).errors, [{ file: '../fuera.eval.yaml', code: 'unsafe' }]);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/no-existe.eval.yaml')).errors, [{ file: 'evals/ok/no-existe.eval.yaml', code: 'unsafe' }]);
  assert.deepEqual((await readEvalFile(root, 'evals/ok/carpeta.eval.yaml')).errors, [{ file: 'evals/ok/carpeta.eval.yaml', code: 'unsafe' }]);

  const listed = await listEvalFiles(root);
  assert.ok(listed.includes('evals/d1/d2/d3/d4/d5/d6/d7/d8/dentro.eval.yaml'), listed.join('\n'));
  assert.equal(listed.includes('evals/d1/d2/d3/d4/d5/d6/d7/d8/d9/fuera.eval.yaml'), false);
  assert.equal(listed.includes('evals/ok/carpeta.eval.yaml'), false);

  // Tope de 2000 archivos en listEvalFiles.
  const manyRoot = await tempDir(t, 'chalc-044-mut-many-');
  const dirA = join(manyRoot, 'evals', 'a');
  await mkdir(dirA, { recursive: true });
  await Promise.all(
    Array.from({ length: 2005 }, (_, idx) => writeFile(join(dirA, `f${String(idx).padStart(4, '0')}.eval.yaml`), 'name: x\n'))
  );
  const capped = await listEvalFiles(manyRoot);
  assert.equal(capped.length, 2000);
  assert.equal(capped[0], 'evals/a/f0000.eval.yaml');
  assert.equal(capped[1999], 'evals/a/f1999.eval.yaml');
});

test('R6: enlaces simbólicos en carpeta ancestro o en `evals/` son rechazados por readEvalFile y listEvalFiles', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-link-');
  const outside = await tempDir(t, 'chalc-044-mut-link-out-');
  await writeFiles(root, { 'real/a.eval.yaml': 'name: a\n' });
  await mkdir(join(root, 'evals'), { recursive: true });
  await symlink(join(root, 'real'), join(root, 'evals', 'interno'));

  // Incluso un enlace simbólico interno en un segmento ancestro se rechaza.
  const res = await readEvalFile(root, 'evals/interno/a.eval.yaml');
  assert.deepEqual(res, { ok: false, errors: [{ file: 'evals/interno/a.eval.yaml', code: 'unsafe' }] });
  assert.deepEqual(await listEvalFiles(root), []);

  // Si `evals` en sí es un enlace externo, listEvalFiles devuelve [].
  const root2 = await tempDir(t, 'chalc-044-mut-link2-');
  await writeFile(join(outside, 'x.eval.yaml'), 'name: x\n');
  await symlink(outside, join(root2, 'evals'));
  assert.deepEqual(await listEvalFiles(root2), []);
});

test('R7: evallint valida bordes de campos superiores, setup, casos y los 13 tipos de comprobación', () => {
  assert.deepEqual(errCodes(lintEval(null, FILE)), [':invalid-value']);
  assert.deepEqual(errCodes(lintEval('texto', FILE)), [':invalid-value']);

  // Bordes válidos de trials (1..20), timeout (1..3600) y los 6 target kinds.
  for (const target of ['skill:a', 'mcp:a', 'agent:a', 'instructions:a', 'command:a', 'hook:a', 'solo']) {
    const ev = validEval();
    ev.target = target;
    ev.trials = 20;
    ev.timeout = 3600;
    ev.cases[0].checks[1].flags = 'dgimsuy';
    ev.cases[0].checks[11].seconds = 0.5;
    assert.deepEqual(lintEval(ev, FILE), [], target);
  }

  // Bordes inválidos arriba.
  const badTop = validEval();
  badTop.name = '   ';
  badTop.target = 'skill:   ';
  badTop.trials = 21;
  badTop.timeout = 3601;
  badTop.setup = [];
  assert.deepEqual(errCodes(lintEval(badTop, FILE)), [
    'name:invalid-value',
    'setup:invalid-value',
    'target:invalid-value',
    'timeout:invalid-value',
    'trials:invalid-value'
  ]);

  // Setup inválido: files no objeto, contenido no texto, ruta con NUL y espacios, commands no lista / vacíos.
  const badSetup = validEval();
  badSetup.setup = { files: { 'ok.txt': 42, 'a\0b': 'x', '   ': 'y' }, commands: ['', 123] };
  assert.deepEqual(errCodes(lintEval(badSetup, FILE)), [
    'setup.commands[0]:invalid-value',
    'setup.commands[1]:invalid-value',
    'setup.files.   :path-outside',
    'setup.files.a\0b:path-outside',
    'setup.files.ok.txt:invalid-value'
  ]);

  const badSetupTypes = validEval();
  badSetupTypes.setup = { files: 'no', commands: 'no' };
  assert.deepEqual(errCodes(lintEval(badSetupTypes, FILE)), [
    'setup.commands:invalid-value',
    'setup.files:invalid-value'
  ]);

  // Casos inválidos: no objeto, faltantes, rubric no lista o elemento vacío, checks vacíos o no objeto.
  const badCases = validEval();
  badCases.cases = [
    null,
    { rubric: 'texto', checks: [] },
    { name: ' ', prompt: '', rubric: ['ok', ''], checks: ['no-obj', {}, { id: '', kind: 123 }] }
  ];
  assert.deepEqual(errCodes(lintEval(badCases, FILE)), [
    'cases[0]:invalid-value',
    'cases[1].checks:invalid-value',
    'cases[1].name:missing-field',
    'cases[1].prompt:missing-field',
    'cases[1].rubric:invalid-value',
    'cases[2].checks[0]:invalid-value',
    'cases[2].checks[1].id:missing-field',
    'cases[2].checks[1].kind:missing-field',
    'cases[2].checks[2].id:invalid-value',
    'cases[2].checks[2].kind:unknown-check-kind',
    'cases[2].name:invalid-value',
    'cases[2].prompt:invalid-value',
    'cases[2].rubric[1]:invalid-value'
  ]);

  // Comprobaciones con tipos/límites inválidos y regex incompatible con flag u.
  const badChecks = validEval();
  badChecks.cases[0].checks = [
    { id: 'c1', kind: 'output-contains', text: '' },
    { id: 'c2', kind: 'output-matches', pattern: '', flags: 123 },
    { id: 'c3', kind: 'output-matches', pattern: '\\a', flags: 'u' },
    { id: 'c4', kind: 'output-matches', pattern: 'ok', flags: 'ii' },
    { id: 'c5', kind: 'file-exists', path: 5 },
    { id: 'c6', kind: 'command', run: '', exit: -1, output: 9 },
    { id: 'c7', kind: 'skill-used', skill: '' },
    { id: 'c8', kind: 'tool-called', tool: '', called: 'no' },
    { id: 'c9', kind: 'max-turns', max: 1.5 },
    { id: 'c10', kind: 'max-time', seconds: 0 },
    { id: 'c11', kind: 'max-time', seconds: Number.POSITIVE_INFINITY },
    { id: 'c12', kind: 'judge' }
  ];
  assert.deepEqual(errCodes(lintEval(badChecks, FILE)), [
    'cases[0].checks[0].text:invalid-value',
    'cases[0].checks[10].seconds:invalid-value',
    'cases[0].checks[11].scoring:missing-field',
    'cases[0].checks[1].flags:invalid-value',
    'cases[0].checks[1].pattern:invalid-value',
    'cases[0].checks[2].pattern:invalid-regex',
    'cases[0].checks[3].flags:invalid-regex',
    'cases[0].checks[4].path:invalid-value',
    'cases[0].checks[5].exit:invalid-value',
    'cases[0].checks[5].output:invalid-value',
    'cases[0].checks[5].run:invalid-value',
    'cases[0].checks[6].skill:invalid-value',
    'cases[0].checks[7].called:invalid-value',
    'cases[0].checks[7].tool:invalid-value',
    'cases[0].checks[8].max:invalid-value',
    'cases[0].checks[9].seconds:invalid-value'
  ]);
});

test('R8: draft.mjs escapa texto del repo, usa frases genéricas cuando la descripción solo nombra la skill y nunca menciona id/nombre', () => {
  // Descripción con caracteres peligrosos en YAML (`:`, `#`, `"`, `\n`, `[`, `{`) y paréntesis que quedan vacíos.
  const tricky = {
    kind: 'skill',
    id: 'notas-v2',
    name: 'Notas V2',
    description: 'Genera "resumen" (notas-v2): [a, b] # siempre\n{clave: valor} usando Notas V2'
  };
  for (const lang of ['es', 'en']) {
    const typ = parseYamlSubset(buildTypicalDraft(tricky, lang));
    assert.equal(typ.ok, true);
    assert.deepEqual(lintEval(typ.value, FILE), []);
    assert.equal(typ.value.type, 'capability');
    assert.equal(typ.value.trials, 1);
    assert.equal(typ.value.timeout, 120);
    assert.equal(typ.value.baseline, true);
    assert.equal(typ.value.cases[0].name, 'typical-request');
    assert.ok(typ.value.cases[0].prompt.includes('Genera "resumen" : [a, b] # siempre {clave: valor} usando'));
    assert.equal(typ.value.cases[0].prompt.includes('()'), false);
    assert.equal(typ.value.cases[0].prompt.includes('\n'), false);
    assert.equal(typ.value.cases[0].rubric.length, 1);
    assert.deepEqual(typ.value.cases[0].checks, [
      { id: 'skill-activated', kind: 'skill-used', skill: 'notas-v2', used: true },
      { id: 'has-response', kind: 'output-matches', pattern: '\\S' }
    ]);

    const trig = parseYamlSubset(buildTriggerDraft(tricky, lang));
    assert.equal(trig.ok, true);
    assert.deepEqual(lintEval(trig.value, FILE), []);
    assert.equal(trig.value.type, 'regression');
    assert.equal(trig.value.baseline, undefined);
    assert.deepEqual(trig.value.cases.map((c) => c.name), ['should-trigger-1', 'should-trigger-2', 'near-miss-1', 'near-miss-2']);
    assert.deepEqual(trig.value.cases.map((c) => c.checks[0].used), [true, true, false, false]);
    assert.ok(trig.value.cases[0].prompt.includes('Genera "resumen"'));
    assert.ok(trig.value.cases[1].prompt.includes('Genera "resumen"'));
    for (const c of trig.value.cases) {
      assert.equal(/notas[\s_-]*v2/i.test(c.prompt), false, c.prompt);
    }
  }

  // Borde exacto de MIN_TOPIC_CHARS: 7 alfanuméricos → genérico; 8 alfanuméricos → se usa como tema.
  const short7 = parseYamlSubset(buildTypicalDraft({ kind: 'agent', id: 'ag', name: 'Ag', description: 'abcdefg' }, 'es')).value;
  assert.ok(short7.cases[0].prompt.includes('relacionada con ag'));
  assert.deepEqual(short7.cases[0].checks, [
    { id: 'agent-used', kind: 'agent-used', agent: 'ag', used: true },
    { id: 'has-response', kind: 'output-matches', pattern: '\\S' }
  ]);
  const ok8 = parseYamlSubset(buildTypicalDraft({ kind: 'agent', id: 'ag', name: 'Ag', description: 'abcdefgh' }, 'es')).value;
  assert.ok(ok8.cases[0].prompt.includes('abcdefgh'));

  // Orden por longitud en mentionPatterns: quitar el nombre largo antes que el id corto.
  const nestedName = parseYamlSubset(buildTriggerDraft({ kind: 'skill', id: 'notes', name: 'Release Notes', description: 'Usa Release Notes para publicar cambios reales' }, 'es')).value;
  assert.equal(nestedName.cases[0].prompt.toLowerCase().includes('release'), false, nestedName.cases[0].prompt);
  assert.equal(nestedName.cases[0].prompt.toLowerCase().includes('notes'), false, nestedName.cases[0].prompt);

  // Skill cuya descripción queda vacía o cuyo id/nombre choca con palabras de candidato Y respaldo.
  for (const collision of [
    { kind: 'skill', id: 'proyecto', name: 'Carpeta', description: 'proyecto Carpeta' },
    { kind: 'skill', id: 'tarea', name: 'proceso', description: '' },
    { kind: 'skill', id: 'task', name: 'workflow', description: '' },
    { kind: 'skill', id: 'folder', name: 'layout', description: '' },
    { kind: 'skill', id: 'version', name: 'runtime', description: '' },
    { kind: 'skill', id: 'foo.bar+baz', name: 'Foo Bar+Baz', description: 'foo.bar+baz' }
  ]) {
    for (const lang of ['es', 'en']) {
      const parsed = parseYamlSubset(buildTriggerDraft(collision, lang));
      assert.equal(parsed.ok, true);
      assert.deepEqual(lintEval(parsed.value, FILE), []);
      for (const c of parsed.value.cases) {
        const lower = c.prompt.toLowerCase();
        assert.equal(lower.includes(collision.id.toLowerCase()), false, `${lang} ${collision.id}: ${c.prompt}`);
        assert.equal(lower.includes(collision.name.toLowerCase()), false, `${lang} ${collision.name}: ${c.prompt}`);
      }
      const typ = parseYamlSubset(buildTypicalDraft(collision, lang));
      assert.equal(typ.ok, true);
      assert.deepEqual(lintEval(typ.value, FILE), []);
    }
  }
});

test('R8: writeDrafts rechaza carpetas fuera de evals/ y enlaces en subcarpetas o archivos destino', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-draft-');
  const outside = await tempDir(t, 'chalc-044-mut-draft-out-');
  await writeFile(join(outside, 'x.yaml'), 'name: x\n');

  const escaped = await writeDrafts(root, { kind: 'skill', id: '../fuera', name: 'x', description: '' });
  assert.deepEqual(escaped, { ok: false, status: 'unsafe', written: [], kept: [] });

  await mkdir(join(root, 'evals'), { recursive: true });
  await symlink(outside, join(root, 'evals', 'enlazada'));
  const linkedDir = await writeDrafts(root, { kind: 'skill', id: 'enlazada', name: 'enlazada', description: '' });
  assert.deepEqual(linkedDir, { ok: false, status: 'unsafe', written: [], kept: [] });

  await mkdir(join(root, 'evals', 'archivo-link'), { recursive: true });
  await symlink(join(outside, 'x.yaml'), join(root, 'evals', 'archivo-link', 'typical.eval.yaml'));
  const linkedFile = await writeDrafts(root, { kind: 'agent', id: 'archivo-link', name: 'archivo-link', description: '' });
  assert.deepEqual(linkedFile, { ok: false, status: 'unsafe', written: [], kept: [] });
  assert.equal(await readFile(join(outside, 'x.yaml'), 'utf8'), 'name: x\n');

  // También por CLI `new`, un destino inseguro imprime `draftUnsafe` y devuelve 1.
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/agents/enlazada.md': '---\nname: enlazada\n---\n'
  });
  const cliUnsafe = await runCli(root, 'new', 'agent:enlazada');
  assert.deepEqual([cliUnsafe.code, cliUnsafe.text], [1, MESSAGES.es.draftUnsafe]);

  // Sin 3er parámetro, writeDrafts usa defaults (`es`, `shared: false`) y luego conserva ambos archivos.
  const ok1 = await writeDrafts(root, { kind: 'skill', id: 'normal', name: 'Normal', description: 'Genera informes mensuales' });
  assert.deepEqual(ok1, { ok: true, status: 'ok', written: ['evals/normal/typical.eval.yaml', 'evals/normal/trigger.eval.yaml'], kept: [] });
  const ok2 = await writeDrafts(root, { kind: 'skill', id: 'normal', name: 'Normal', description: 'Genera informes mensuales' });
  assert.deepEqual(ok2, { ok: true, status: 'ok', written: [], kept: ['evals/normal/typical.eval.yaml', 'evals/normal/trigger.eval.yaml'] });
});

test('R7, R8, R27: CLI `new` con id ambiguo / compartido `kind.id` y `lint` con 1 eval válida y errores sin línea/campo', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-cli-');
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/dup/SKILL.md': '---\nname: Dup\ndescription: Procesa facturas\n---\n',
    '.mcp.json': JSON.stringify({ mcpServers: { dup: { command: 'node', args: ['dup.js'] } } })
  });

  // Ambiguo → código 1 y no crea nada.
  const amb = await runCli(root, 'new', 'dup');
  assert.equal(amb.code, 1);
  assert.equal(amb.text, MESSAGES.es.ambiguousItem('dup', ['mcp:dup', 'skill:dup']));
  assert.equal(existsSync(join(root, 'evals')), false);

  // Calificado `mcp:dup` con id compartido → escribe en `evals/mcp.dup/typical.eval.yaml`.
  const created = await runCli(root, 'new', 'mcp:dup');
  assert.equal(created.code, 0, created.text);
  assert.ok(created.text.includes(MESSAGES.es.draftWritten('evals/mcp.dup/typical.eval.yaml')));

  // `lint` con 1 eval válida → mensaje singular.
  const oneOk = await runCli(root, 'lint');
  assert.equal(oneOk.code, 0, oneOk.text);
  assert.equal(oneOk.text, MESSAGES.es.lintOk(1));

  // Repetir `new mcp:dup` conserva el archivo.
  const kept = await runCli(root, 'new', 'mcp:dup');
  assert.equal(kept.code, 0, kept.text);
  assert.equal(kept.text, MESSAGES.es.draftKept('evals/mcp.dup/typical.eval.yaml'));

  // `lint` con error de lectura sin línea (`invalid-json`) y raíz no objeto (`field === ''`).
  await writeFiles(root, {
    'evals/mcp.dup/roto.eval.json': '{',
    'evals/mcp.dup/lista.eval.json': '[]'
  });
  const bad = await runCli(root, 'lint');
  assert.equal(bad.code, 1, bad.text);
  assert.ok(bad.lines.some((l) => l === MESSAGES.es.lintError('evals/mcp.dup/roto.eval.json', '', MESSAGES.es.lintCodes['invalid-json'])), bad.text);
  assert.ok(bad.lines.some((l) => l === MESSAGES.es.lintError('evals/mcp.dup/lista.eval.json', '', MESSAGES.es.lintCodes['invalid-value'])), bad.text);
});

test('R6: bordes de revisión del bloque 2 en yamlsubset (`|+` al EOF, `|`/`>` sangrado y `- -` compacto)', () => {
  // Entrada sin salto final, nula, `|+` multilínea/vacío al final del archivo y CRLF.
  assert.deepEqual(parseYamlSubset(null), { ok: true, value: null });
  assert.deepEqual(parseYamlSubset('a: 1'), { ok: true, value: { a: 1 } });
  assert.deepEqual(parseYamlSubset('p: |+\n  a'), { ok: true, value: { p: 'a\n' } });
  assert.deepEqual(parseYamlSubset('p: |+\n  a\n  b\n'), { ok: true, value: { p: 'a\nb\n' } });
  assert.deepEqual(parseYamlSubset('p: |+\n  a\n\n'), { ok: true, value: { p: 'a\n\n' } });
  assert.deepEqual(parseYamlSubset('p: |+\r\n  a\r\n'), { ok: true, value: { p: 'a\n' } });
  assert.deepEqual(parseYamlSubset('p: |+\n'), { ok: true, value: { p: '' } });
  assert.deepEqual(parseYamlSubset('p: |+\n\n'), { ok: true, value: { p: '\n' } });

  // `|` conserva líneas más sangradas y tab tras la sangría; `>`/`>-`/`>+` las rechazan con su línea.
  assert.deepEqual(parseYamlSubset('p: |\n  a\n    b\n  \tc\n'), { ok: true, value: { p: 'a\n  b\n\tc\n' } });
  for (const [text, line] of [
    ['p: >-\n  a\n    b\n', 3],
    ['p: >+\n  a\n    b\n', 3],
    ['p: >\n  a\n  \tb\n', 3],
    ['r:\n  - -\n', 2],
    ['r:\n  - -\ta\n', 2],
    ['- - raiz\n', 1]
  ]) {
    assert.deepEqual(parseYamlSubset(text), { ok: false, line, code: 'unsupported' }, JSON.stringify(text));
  }

  // Números negativos, banderas con guion y cadenas entre comillas en listas siguen siendo válidos.
  assert.deepEqual(parseYamlSubset('r:\n  - -1\n  - -flag\n  - "- a"\n'), { ok: true, value: { r: [-1, '-flag', '- a'] } });
});

test('R8, R27b: topes de longitud, normalización lineal sin regex y captura de errores en draft.mjs', async (t) => {
  // Separadores consecutivos, mención al inicio y adyacentes; name/description no cadena.
  const multi = parseYamlSubset(buildTriggerDraft({
    kind: 'skill',
    id: 'notas-v2',
    name: null,
    description: 'notas---v2notas___v2 genera informes claros desde datos reales'
  }, 'es')).value;
  assert.equal(multi.cases[0].prompt.includes('---'), false, multi.cases[0].prompt);
  assert.equal(multi.cases[0].prompt.includes('___'), false, multi.cases[0].prompt);
  assert.ok(multi.cases[0].prompt.includes('genera informes claros'), multi.cases[0].prompt);

  const nonStrDesc = parseYamlSubset(buildTypicalDraft({ kind: 'agent', id: 'ag', name: 'Ag', description: 123 }, 'en')).value;
  assert.ok(nonStrDesc.cases[0].prompt.includes('involving ag'), nonStrDesc.cases[0].prompt);

  // Topes de longitud: nombre > 200 caracteres y descripción > 2000 caracteres.
  const longName = `${'x'.repeat(200)}MARCADOR_TARDE`;
  const longDesc = `${'b'.repeat(2010)}COLA_FINAL`;
  const capped = parseYamlSubset(buildTypicalDraft({
    kind: 'skill',
    id: 'cap',
    name: longName,
    description: `Usa MARCADOR_TARDE con ${longDesc}`
  }, 'es')).value;
  assert.ok(capped.cases[0].prompt.includes('MARCADOR_TARDE'), 'no debe usar más allá de 200 caracteres del nombre');
  assert.equal(capped.cases[0].prompt.includes('COLA_FINAL'), false, 'la descripción debe acotarse a 2000 caracteres');

  // Respaldo que queda vacío tras quitar menciones → cae a `Execute.`.
  const exactFallback = parseYamlSubset(buildTriggerDraft({
    kind: 'skill',
    id: 'Realiza la tarea solicitada siguiendo el proceso habitual.',
    name: 'tarea',
    description: ''
  }, 'es')).value;
  assert.equal(exactFallback.cases[0].prompt, 'Execute.');

  // `writeDrafts` captura excepciones sin propagar y devuelve status `'error'`; mensajes bilingües.
  const root = await tempDir(t, 'chalc-044-mut-draft-err-');
  const errObj = await writeDrafts(root, { kind: 'skill', id: 'ok', get name() { throw new Error('\u001b[31mboom\u0007'); } });
  assert.deepEqual(errObj, { ok: false, status: 'error', written: [], kept: [], error: '\u001b[31mboom\u0007' });
  const errStr = await writeDrafts(root, { kind: 'skill', id: 'ok', get name() { throw 'fallo-plano'; } });
  assert.deepEqual(errStr, { ok: false, status: 'error', written: [], kept: [], error: 'fallo-plano' });

  // Idioma por defecto de `writeDrafts` es español (`Petición típica:`).
  const defRes = await writeDrafts(root, { kind: 'agent', id: 'def', name: 'Def', description: 'Resumen diario' });
  assert.equal(defRes.ok, true);
  assert.ok((await readFile(join(root, 'evals/def/typical.eval.yaml'), 'utf8')).includes('Petición típica: def'));

  // Paridad y bordes de `draftFailed`.
  for (const lang of ['es', 'en']) {
    assert.ok(MESSAGES[lang].draftFailed('detalle').includes('detalle'));
    assert.ok(MESSAGES[lang].draftFailed('').length > 0);
  }
});

test('R7, R8: agent-used exige un id de agente y admite solo booleanos para used', () => {
  const errors = (fields) => {
    const value = validEval();
    value.cases[0].checks = [{ id: 'delegates', kind: 'agent-used', ...fields }];
    return errCodes(lintEval(value, FILE));
  };
  assert.deepEqual(errors({ agent: 'a' }), []);
  assert.deepEqual(errors({ agent: 'a', used: false }), []);
  assert.deepEqual(errors({}), ['cases[0].checks[0].agent:missing-field']);
  for (const agent of [' ', null, 1]) assert.deepEqual(errors({ agent }), ['cases[0].checks[0].agent:invalid-value']);
  assert.deepEqual(errors({ agent: 'a', used: 'true' }), ['cases[0].checks[0].used:invalid-value']);
  const other = parseYamlSubset(buildTypicalDraft({ kind: 'command', id: 'a' })).value;
  assert.deepEqual(other.cases[0].checks, [{ id: 'has-response', kind: 'output-matches', pattern: '\\S' }]);
});
