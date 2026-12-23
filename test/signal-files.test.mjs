// Spec 048, T3 (R3) — los archivos que nombra una fuente de señal, fija o con `*`.
//
// Un `.csproj` se llama como el proyecto, así que la tabla no puede nombrarlo: lo busca por patrón. El patrón
// es corto a propósito (solo `*` dentro de un tramo): una señal no debe poder recorrer el repo entero.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MAX_SIGNAL_FILES, signalFiles } from '../lib/signalfiles.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

async function tree(t, files) {
  const dir = await tempDir(t, 'chalc-048-sig-');
  for (const rel of files) {
    const abs = join(dir, ...rel.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, 'x', 'utf8');
  }
  return dir;
}
// Las rutas encontradas, relativas al proyecto y con `/`, para comparar igual en todos los sistemas.
const found = async (dir, source) => (await signalFiles(dir, source)).map((abs) => abs.slice(dir.length + 1).split(/[\\/]/).join('/'));

test('R3 — una ruta sin `*` es ella misma, exista o no', async (t) => {
  const dir = await tree(t, ['pyproject.toml']);
  assert.deepEqual(await signalFiles(dir, 'pyproject.toml'), [join(dir, 'pyproject.toml')]);
  assert.deepEqual(await signalFiles(dir, 'no-esta.cfg'), [join(dir, 'no-esta.cfg')]);
  assert.deepEqual(await signalFiles(dir, 'sub/x.cfg'), [join(dir, 'sub', 'x.cfg')]);
});

test('R3 — `*.csproj` encuentra los de la raíz, y solo esos', async (t) => {
  const dir = await tree(t, ['B.csproj', 'A.csproj', 'A.csproj.bak', 'notas.txt', 'Acsproj', 'src/Api/C.csproj']);
  assert.deepEqual(await found(dir, '*.csproj'), ['A.csproj', 'B.csproj']);
});

test('R3 — el punto del patrón es un punto, y el patrón cubre el nombre entero', async (t) => {
  const dir = await tree(t, ['Xcsproj', 'a.csprojx', 'pre-a.csproj']);
  assert.deepEqual(await found(dir, '*.csproj'), ['pre-a.csproj']);
  assert.deepEqual(await found(dir, 'a.*'), ['a.csprojx']);
});

test('R3 — el `*` puede ir en medio de un nombre', async (t) => {
  const dir = await tree(t, ['App.Api.csproj', 'App.Web.csproj', 'Otro.Api.csproj']);
  assert.deepEqual(await found(dir, 'App.*.csproj'), ['App.Api.csproj', 'App.Web.csproj']);
});

test('R3 — un `*` como tramo recorre las carpetas de ese nivel, en orden', async (t) => {
  const dir = await tree(t, ['src/Web/W.csproj', 'src/Api/A.csproj', 'src/Api/deep/D.csproj', 'otra/O.csproj', 'R.csproj']);
  assert.deepEqual(await found(dir, 'src/*/*.csproj'), ['src/Api/A.csproj', 'src/Web/W.csproj']);
  assert.deepEqual(await found(dir, '*/*.csproj'), ['otra/O.csproj']);
});

test('R3 — una carpeta no cuenta como archivo, ni un archivo como carpeta', async (t) => {
  const dir = await tree(t, ['Raro.csproj/nota.txt', 'suelto', 'ok/Bien.csproj']);
  assert.deepEqual(await found(dir, '*.csproj'), []);
  // `suelto` es un archivo: no se entra en él buscando proyectos.
  assert.deepEqual(await found(dir, '*/*.csproj'), ['ok/Bien.csproj']);
});

test('R3 — una carpeta que no existe no da archivos ni lanza', async (t) => {
  const dir = await tree(t, ['A.csproj']);
  assert.deepEqual(await found(dir, 'src/*/*.csproj'), []);
  assert.deepEqual(await signalFiles(join(dir, 'no-existe'), '*.csproj'), []);
});

test('R3 — un patrón nunca aporta más archivos que el tope', async (t) => {
  const names = Array.from({ length: MAX_SIGNAL_FILES + 5 }, (_, i) => `P${String(i).padStart(2, '0')}.csproj`);
  const dir = await tree(t, names);
  const out = await found(dir, '*.csproj');
  assert.equal(out.length, MAX_SIGNAL_FILES);
  assert.deepEqual(out, names.slice(0, MAX_SIGNAL_FILES), 'los primeros en orden, no unos cualesquiera');
  assert.equal(MAX_SIGNAL_FILES, 20);
});

test('R3 — un enlace simbólico no se sigue: nada se lee fuera del proyecto', { skip: process.platform === 'win32' }, async (t) => {
  const outside = await tree(t, ['Fuera.csproj', 'capa/Dentro.csproj']);
  const dir = await tree(t, ['Real.csproj']);
  await symlink(join(outside, 'Fuera.csproj'), join(dir, 'Enlace.csproj'));
  await symlink(join(outside, 'capa'), join(dir, 'capa'));
  assert.deepEqual(await found(dir, '*.csproj'), ['Real.csproj']);
  assert.deepEqual(await found(dir, '*/*.csproj'), []);
});
