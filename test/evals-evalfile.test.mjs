// Spec 044 (evals de las personalizaciones), Bloque 2, T5 — lectura de evals (R6).
//
// Contrato (plan.md, «Contrato del bloque 2») sobre `catalog/evals/lib/evalfile.mjs`:
// - `parseYamlSubset(text)` → `{ ok: true, value }` | `{ ok: false, line, code }` (línea 1-based).
// - `readEvalFile(root, rel)` → `{ ok: true, value }` | `{ ok: false, errors: [{ file, line?, code }] }`; el formato
//   sale de la extensión (`.eval.yaml` / `.eval.json`).
// - `listEvalFiles(root)` → rutas relativas con `/`, ordenadas, de `evals/**/*.eval.yaml|json`, sin seguir enlaces.

import test from 'node:test';
import assert from 'node:assert/strict';
import { symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { parseYamlSubset, readEvalFile, listEvalFiles } from '../catalog/evals/lib/evalfile.mjs';

const NO_WIN = { skip: process.platform === 'win32' };

const SAMPLE_YAML = [
  '# eval de ejemplo',
  'name: "notas: petición típica"',
  'type: capability',
  'target: skill:release-notes',
  'trials: 3',
  'timeout: 120',
  'baseline: true',
  'setup:',
  '  files:',
  '    backlog.json: |',
  '      {"done": ["PM-101"]}',
  '  commands:',
  '    - git init -q',
  'cases:',
  '  - name: typical-request',
  '    prompt: >',
  '      Prepara las notas',
  '      de la versión.',
  "    rubric:",
  "      - 'Lista solo lo terminado'",
  '    checks:',
  '      - id: skill',
  '        kind: skill-used',
  '        skill: release-notes',
  '      - id: lista',
  '        kind: output-matches',
  "        pattern: '^\\s*- PM-101'  # comentario al final",
  '      - id: vacio',
  '        kind: diff-empty',
  ''
].join('\n');

const SAMPLE_VALUE = {
  name: 'notas: petición típica',
  type: 'capability',
  target: 'skill:release-notes',
  trials: 3,
  timeout: 120,
  baseline: true,
  setup: { files: { 'backlog.json': '{"done": ["PM-101"]}\n' }, commands: ['git init -q'] },
  cases: [
    {
      name: 'typical-request',
      prompt: 'Prepara las notas de la versión.\n',
      rubric: ['Lista solo lo terminado'],
      checks: [
        { id: 'skill', kind: 'skill-used', skill: 'release-notes' },
        { id: 'lista', kind: 'output-matches', pattern: '^\\s*- PM-101' },
        { id: 'vacio', kind: 'diff-empty' }
      ]
    }
  ]
};

test('R6: el YAML acotado lee mapas, listas, escalares, comillas, bloques | y > y comentarios', () => {
  const res = parseYamlSubset(SAMPLE_YAML);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res.value, SAMPLE_VALUE);
});

test('R6: escalares — null, false, números, comillas dobles con escapes, simples con \'\' y # sin espacio delante', () => {
  const res = parseYamlSubset('a: null\nb: false\nc: -2.5\nd: "x\\ty\\"z"\ne: \'it\'\'s\'\nf: texto#sin espacio\n');
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual(res.value, { a: null, b: false, c: -2.5, d: 'x\ty"z', e: "it's", f: 'texto#sin espacio' });
});

test('R6, R7: lo que sale del subconjunto se rechaza con su línea, sin adivinar', () => {
  const cases = [
    ['name: a\n\tkind: b\n', 2, 'tab-indent'],
    ['base: &a x\notro: *a\n', 1, 'unsupported'],
    ['name: !!str x\n', 1, 'unsupported'],
    ['name: a\nlista: [1, 2]\n', 2, 'unsupported'],
    ['name: a\nmapa: { k: v }\n', 2, 'unsupported'],
    ['name: a\n---\nname: b\n', 2, 'unsupported'],
    ['name: a\ntype: b\nname: c\n', 3, 'duplicate-key'],
    ['ok: 1\n__proto__:\n  x: 1\n', 2, 'forbidden-key'],
    ['name: "sin cerrar\n', 1, 'bad-quote'],
    ['a:\n  b: 1\n c: 2\n', 3, 'bad-indent']
  ];
  for (const [text, line, code] of cases) {
    const res = parseYamlSubset(text);
    assert.equal(res.ok, false, `debía rechazar: ${JSON.stringify(text)}`);
    assert.equal(res.code, code, `${JSON.stringify(text)} → ${JSON.stringify(res)}`);
    assert.equal(res.line, line, `${JSON.stringify(text)} → ${JSON.stringify(res)}`);
  }
});

test('R6: anidamiento mayor de 32 se rechaza como too-deep sin desbordar la pila', () => {
  let text = '';
  for (let i = 0; i < 5000; i++) text += `${' '.repeat(i * 2)}k${i}:\n`;
  text += `${' '.repeat(10000)}fin: 1\n`;
  const res = parseYamlSubset(text);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'too-deep');
});

test('R6: readEvalFile lee YAML y JSON por extensión y devuelve errores con archivo', async (t) => {
  const root = await tempDir(t, 'chalc-044-evalfile-');
  await writeFiles(root, {
    'evals/release-notes/typical.eval.yaml': SAMPLE_YAML,
    'evals/release-notes/copia.eval.json': JSON.stringify(SAMPLE_VALUE),
    'evals/release-notes/rota.eval.json': '{"name": ',
    'evals/release-notes/proto.eval.json': '{"name":"x","__proto__":{"admin":true}}',
    'evals/release-notes/mala.eval.yaml': 'name: a\nname: b\n'
  });
  const yaml = await readEvalFile(root, 'evals/release-notes/typical.eval.yaml');
  assert.equal(yaml.ok, true, JSON.stringify(yaml));
  assert.deepEqual(yaml.value, SAMPLE_VALUE);
  const json = await readEvalFile(root, 'evals/release-notes/copia.eval.json');
  assert.equal(json.ok, true);
  assert.deepEqual(json.value, SAMPLE_VALUE);

  const broken = await readEvalFile(root, 'evals/release-notes/rota.eval.json');
  assert.equal(broken.ok, false);
  assert.deepEqual(broken.errors.map((e) => [e.file, e.code]), [['evals/release-notes/rota.eval.json', 'invalid-json']]);
  const proto = await readEvalFile(root, 'evals/release-notes/proto.eval.json');
  assert.equal(proto.ok, false);
  assert.equal(proto.errors[0].code, 'forbidden-key');
  assert.equal(({}).admin, undefined);
  const dup = await readEvalFile(root, 'evals/release-notes/mala.eval.yaml');
  assert.deepEqual(dup.errors, [{ file: 'evals/release-notes/mala.eval.yaml', line: 2, code: 'duplicate-key' }]);
});

test('R6: un archivo de más de 1 MiB se rechaza como too-large', async (t) => {
  const root = await tempDir(t, 'chalc-044-evalfile-big-');
  await writeFiles(root, { 'evals/x/grande.eval.yaml': `name: ${'a'.repeat(1024 * 1024 + 10)}\n` });
  const res = await readEvalFile(root, 'evals/x/grande.eval.yaml');
  assert.equal(res.ok, false);
  assert.equal(res.errors[0].code, 'too-large');
});

test('R6: un eval que es enlace simbólico (o está bajo uno que sale del proyecto) no se lee ni se lista', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-evalfile-link-');
  const outside = await tempDir(t, 'chalc-044-evalfile-out-');
  await writeFile(join(outside, 'secreto.eval.yaml'), 'name: secreto\n');
  await writeFiles(root, { 'evals/a/bueno.eval.yaml': 'name: bueno\n', 'evals/b/nota.txt': 'x' });
  await symlink(join(outside, 'secreto.eval.yaml'), join(root, 'evals/a/enlace.eval.yaml'));
  await symlink(outside, join(root, 'evals/fuera'));
  const res = await readEvalFile(root, 'evals/a/enlace.eval.yaml');
  assert.equal(res.ok, false);
  assert.equal(res.errors[0].code, 'unsafe');
  assert.deepEqual(await listEvalFiles(root), ['evals/a/bueno.eval.yaml']);
});

test('R6: listEvalFiles encuentra evals en subcarpetas (ids sub/nombre), ordenadas y con /', async (t) => {
  const root = await tempDir(t, 'chalc-044-evalfile-list-');
  await writeFiles(root, {
    'evals/z/b.eval.json': '{}',
    'evals/a/sub/c.eval.yaml': 'name: c\n',
    'evals/a/x.eval.yaml': 'name: x\n',
    'evals/relevance.json': '{}',
    'evals/a/README.md': '#'
  });
  assert.deepEqual(await listEvalFiles(root), ['evals/a/sub/c.eval.yaml', 'evals/a/x.eval.yaml', 'evals/z/b.eval.json']);
  const empty = await tempDir(t, 'chalc-044-evalfile-none-');
  assert.deepEqual(await listEvalFiles(empty), []);
});
