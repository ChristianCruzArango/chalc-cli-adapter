// Spec 044, R43 (brief 44). Refuerzo de lo que nunca debe salir como contexto: secretos, ignorados por git (con git y
// sin él), rutas disfrazadas y lo que pasa del presupuesto. Los repos de git son temporales y propios. Sin IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_CONTEXT_FILES, citedFiles, contextTree, isExcluded, readContext, userContext } from '../catalog/evals/lib/aicontext.mjs';
import { contextTextOf } from '../catalog/evals/lib/contexttext.mjs';
import { gitIgnored } from '../catalog/evals/lib/gitignored.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const IS_WINDOWS = process.platform === 'win32';
const noGit = async () => null;

async function repo(t, files = {}, { git = false } = {}) {
  const root = await tempDir(t, 'chalc-044-ctxm-');
  await writeFiles(root, files);
  if (git) execFileSync('git', ['init', '-q'], { cwd: root, stdio: 'ignore' });
  return root;
}
const sorted = (set) => [...set].sort();

// ── Ignorados con git ─────────────────────────────────────────────────────────────────────────────
test('R43: con git manda git: respeta una negación, también en nombres con espacios y acentos', async (t) => {
  const root = await repo(t, { '.gitignore': '*.log\n!bueno.log\n' }, { git: true });
  assert.deepEqual(sorted(await gitIgnored(root, ['bueno.log', 'malo.log', 'año nuevo.log', 'a.txt'])), ['año nuevo.log', 'malo.log']);
  assert.deepEqual(sorted(await gitIgnored(root, ['bueno.log'])), [], 'nada ignorado también es respuesta de git');
});

test('R43: si git no está, o la carpeta no es un repo, se aplica .gitignore', async (t) => {
  const files = { '.gitignore': '*.log\n!bueno.log\n' };
  const plain = await repo(t, files);
  assert.deepEqual(sorted(await gitIgnored(plain, ['bueno.log', 'a.txt'])), ['bueno.log']);
  const root = await repo(t, files, { git: true });
  const before = process.env.PATH;
  const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
  const running = timers();
  process.env.PATH = await tempDir(t, 'chalc-044-sin-git-');
  try {
    assert.deepEqual(sorted(await gitIgnored(root, ['bueno.log', 'a.txt'])), ['bueno.log']);
  } finally {
    process.env.PATH = before;
  }
  assert.equal(timers(), running, 'sin git no queda un plazo pendiente que retenga el terminal');
});

test('R43: de git solo se aceptan rutas por las que se preguntó, y sin rutas no se le pregunta', async () => {
  assert.deepEqual(sorted(await gitIgnored('.', ['a', 'b'], async () => ['b', 'otra'])), ['b']);
  assert.deepEqual(sorted(await gitIgnored('.', [], async () => assert.fail('no hay nada que preguntar'))), []);
});

// ── Ignorados sin git ─────────────────────────────────────────────────────────────────────────────
const RULES = [
  // regla, ignoradas, no ignoradas
  ['docs/**/borrador.md', ['docs/borrador.md', 'docs/a/b/borrador.md'], ['docs/xborrador.md', 'otro/docs/borrador.md']],
  ['datos/**', ['datos/a.csv', 'datos/x/y.csv'], ['misdatos/a.csv']],
  ['*.log', ['a.log', 'x/y.log', 'a.log/dentro.txt'], ['a.logs', 'log', 'alog']],
  ['src/*.js', ['src/a.js'], ['src/sub/a.js', 'lib/src/a.js']],
  ['nota?.md', ['nota1.md', 'x/notaZ.md'], ['nota.md', 'nota12.md', 'nota/.md']],
  ['clave[0-9].txt', ['clave7.txt'], ['clave.txt', 'clave77.txt', 'clave/.txt']],
  ['/raiz.txt', ['raiz.txt'], ['sub/raiz.txt']],
  ['privado///', ['privado/a', 'x/privado/b'], ['privado2/a', 'noprivado/a']],
  ['espacios.txt   ', ['espacios.txt'], []],
  ['con espacio.txt', ['con espacio.txt'], ['con']],
  ['windows.txt\r', ['windows.txt'], []],
  ['!incluido.txt', ['incluido.txt'], []],
  ['a!b.txt', ['a!b.txt'], ['ab.txt']],
  ['precio(1)+$.txt', ['precio(1)+$.txt'], ['precio1.txt']],
  ['# comentario', [], ['# comentario', ' comentario', 'comentario']],
  ['fin#', ['fin#'], []],
  ['', [], ['a', 'a/b']], ['   ', [], ['a', 'a/b']], ['/', [], ['a', 'a/b']], ['!', [], ['a', 'a/b']]
];

for (const [rule, yes, no] of RULES) {
  test(`R43: sin git, la regla ${JSON.stringify(rule)} ignora lo que debe y nada más`, async (t) => {
    const root = await repo(t, { '.gitignore': `${rule}\n` });
    assert.deepEqual(sorted(await gitIgnored(root, [...yes, ...no], noGit)), [...yes].sort());
  });
}

test('R43: sin git, un carácter escapado con barra invertida se ignora como lo haría git', async (t) => {
  const root = await repo(t, { '.gitignore': '\\#privado.md\n\\!plan.md\nfinal\\ \nuno\\*.md\n' });
  const paths = ['#privado.md', '!plan.md', 'final ', 'uno*.md', 'unodos.md', 'privado.md'];
  const expected = ['!plan.md', '#privado.md', 'final ', 'uno*.md'];
  assert.deepEqual(sorted(await gitIgnored(root, paths, noGit)), expected);
});

test('R43: sin git, el .gitignore de una carpeta solo vale dentro de ella y uno enlazado no cuenta', async (t) => {
  const root = await repo(t, { 'a/b/.gitignore': '/solo.txt\n', 'reglas.txt': '*.md\n' });
  assert.deepEqual(sorted(await gitIgnored(root, ['a/b/solo.txt', 'a/solo.txt', 'solo.txt', 'a/b/c/solo.txt'], noGit)), ['a/b/solo.txt']);
  if (IS_WINDOWS) return;
  await symlink(join(root, 'reglas.txt'), join(root, '.gitignore'));
  assert.deepEqual(sorted(await gitIgnored(root, ['x.md'], noGit)), [], 'git tampoco sigue un .gitignore enlazado');
});

// ── Rutas que no se envían ────────────────────────────────────────────────────────────────────────
test('R43: la carpeta de resultados está vetada entera y un nombre parecido a un secreto no lo es', () => {
  assert.equal(isExcluded('.chalc/evals-out'), true);
  for (const path of ['.npmrc-ejemplo.md', '.netrcs', '.chalc/evals-out-notas.md', 'x/.chalc-evals.md']) assert.equal(isExcluded(path), false, path);
});

test('R43: una ruta con «.» o «..» no vale aunque acabe en un archivo del proyecto', async (t) => {
  const root = await repo(t, { 'src/a.js': 'A', 'v1x.md': 'X' });
  for (const path of ['src/../src/a.js', 'src/./a.js', '../x', 'src//a.js', 'src/', 'v1./x.md']) {
    assert.deepEqual(await userContext(root, [path]), { ok: false, reason: 'invalid-context', path }, path);
    assert.deepEqual(await readContext(root, [path]), [], path);
  }
  for (const path of [null, undefined, 7, {}, ['src/a.js']]) assert.deepEqual(await readContext(root, [path]), []);
});

test('R43: nombres con barra invertida, dos puntos o controles no se envían', { skip: IS_WINDOWS }, async (t) => {
  const names = ['a\\b.js', 'a:b.js', 'a\nb.js', 'a\u007fb.js', 'a\u001bb.js'];
  const root = await repo(t, { 'ok.js': 'x', ...Object.fromEntries(names.map((name) => [name, 'x'])) });
  assert.deepEqual((await readContext(root, [...names, 'ok.js'])).map((f) => f.path), ['ok.js']);
  assert.deepEqual(await contextTree(root), ['ok.js']);
});

test('R43: tampoco vale llegar por una carpeta enlazada, aunque sea del mismo proyecto', async (t) => {
  const root = await repo(t, { 'docs/a.md': 'A' });
  await symlink(join(root, 'docs'), join(root, 'alias'), 'junction');
  assert.deepEqual((await readContext(root, ['alias/a.md', 'docs/a.md'])).map((f) => f.path), ['docs/a.md']);
});

// ── Lo que el elemento nombra ─────────────────────────────────────────────────────────────────────
const OWN = '.claude/skills/notas/SKILL.md';
const cited = (root, text, options) => citedFiles(root, [{ path: OWN, text }], options);

test('R43: se reconocen rutas desde la raíz y desde la carpeta del elemento, con puntuación alrededor', async (t) => {
  const root = await repo(t, {
    [OWN]: 'x', '.claude/skills/notas/guia.md': 'x', 'a.md': 'x', 'b.js': 'x', 'docs/LEEME': 'x', 'docs/c.markdown': 'x', LEEME: 'x', 'v1x.md': 'x'
  });
  assert.deepEqual(await cited(root, 'Lee guia.md, (a.md) y ./b.js... Luego docs/LEEME y "docs/c.markdown".'),
    ['.claude/skills/notas/guia.md', 'a.md', 'b.js', 'docs/LEEME', 'docs/c.markdown']);
  assert.deepEqual(await cited(root, 'Una palabra suelta como LEEME no es una ruta, ni v1./x.md otra distinta'), []);
  assert.deepEqual(await cited(root, 'El propio SKILL.md no se cita a sí mismo'), []);
});

test('R43: los citados salen ordenados y hasta el máximo pedido', async (t) => {
  const root = await repo(t, { 'c.md': 'x', 'a.md': 'x', 'b.md': 'x' });
  assert.deepEqual(await cited(root, 'c.md b.md a.md'), ['a.md', 'b.md', 'c.md']);
  assert.deepEqual(await cited(root, 'c.md b.md a.md', { max: 2 }), ['a.md', 'b.md']);
});

test('R43: de un texto enorme solo se miran las primeras 500 rutas', async (t) => {
  const root = await repo(t, { 'real.md': 'x' });
  const words = (n) => Array.from({ length: n }, (_, i) => `f${i}.md`).join(' ');
  assert.deepEqual(await cited(root, `${words(499)} real.md`), ['real.md']);
  assert.deepEqual(await cited(root, `${words(500)} real.md`), []);
});

// ── Presupuesto ───────────────────────────────────────────────────────────────────────────────────
test('R43: readContext para al llegar al máximo de archivos o al agotar justo el presupuesto', async (t) => {
  const root = await repo(t, { 'a.txt': 'aaaa', 'b.txt': 'bbbb', 'c.txt': 'cc', 'vacio.txt': '' });
  const names = async (options) => (await readContext(root, ['a.txt', 'b.txt', 'vacio.txt', 'c.txt'], options)).map((f) => f.path);
  assert.deepEqual(await names({ maxFiles: 2 }), ['a.txt', 'b.txt']);
  assert.deepEqual(await names({ maxFiles: 0 }), []);
  assert.deepEqual(await names({ maxBytes: 8 }), ['a.txt', 'b.txt'], 'sin presupuesto no entra ni un archivo vacío');
  assert.deepEqual(await names({ maxBytes: 7 }), ['a.txt', 'vacio.txt', 'c.txt'], 'lo que no cabe se salta y se sigue');
});

test('R43: un archivo que no es UTF-8 no se envía ni se acepta', async (t) => {
  const root = await repo(t, { 'a.txt': 'x' });
  await writeFile(join(root, 'latin.txt'), Buffer.from([0x61, 0xf1, 0x6f]));
  assert.deepEqual((await readContext(root, ['latin.txt', 'a.txt'])).map((f) => f.path), ['a.txt']);
  assert.equal((await userContext(root, ['latin.txt'])).ok, false);
});

test('R43: el usuario puede dar justo el máximo de archivos; si lo que manda no es una lista no se nombra ninguno', async (t) => {
  const names = Array.from({ length: MAX_CONTEXT_FILES + 1 }, (_, i) => `f${i}.md`);
  const root = await repo(t, Object.fromEntries(names.map((name) => [name, 'x'])));
  assert.deepEqual(await userContext(root, names.slice(1)), { ok: true, paths: names.slice(1) });
  for (const bad of [names, 'f1.md', null, [7], [null]]) assert.deepEqual(await userContext(root, bad), { ok: false, reason: 'invalid-context', path: '' });
});

test('R43: contextTree se corta al máximo pedido', async (t) => {
  const root = await repo(t, { 'a.md': 'x', 'b.md': 'x', 'c.md': 'x' });
  assert.equal((await contextTree(root, { max: 2 })).length, 2);
  assert.deepEqual(await contextTree(root, { max: -1 }), []);
});

// ── Textos ────────────────────────────────────────────────────────────────────────────────────────
test('R43: los avisos nombran cada archivo en el idioma pedido; uno desconocido cae al inglés', () => {
  for (const lang of ['es', 'en']) {
    const T = contextTextOf(lang);
    for (const text of [T.contextPlan(['a.md', 'b.md']), T.contextUsed(['a.md', 'b.md'])]) assert.ok(text.includes('a.md, b.md'), text);
    assert.ok(T.contextInvalid('c.md').includes('c.md'));
  }
  assert.notEqual(contextTextOf('es').contextInvalid('x'), contextTextOf('en').contextInvalid('x'));
  assert.equal(contextTextOf('fr'), contextTextOf('en'));
});
