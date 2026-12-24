// Spec 044, R4g y R15: lo que en Windows se distingue de otra manera. `cmd.exe /c` devuelve 1 (y no 9009) con un
// comando que no existe, y una ruta que cuelga de un archivo da `ENOENT` (y no `ENOTDIR`). Se prueba en todos los
// sistemas la decisión, no el sistema.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { commandMissing } from '../catalog/evals/lib/commandmissing.mjs';
import { hangsFromFile } from '../catalog/evals/lib/fsutil.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

test('R15: en Windows, un código 1 es «no existe» solo si el comando no está en el PATH ni en la carpeta', async (t) => {
  const dir = await tempDir(t);
  const bin = await tempDir(t);
  await writeFile(join(bin, 'mi-cli.CMD'), '@exit /b 1\n');
  await writeFile(join(dir, 'local.CMD'), '@exit /b 1\n');
  const env = { Path: bin, PATHEXT: '.CMD' };
  const missing = (run, code = 1, isWindows = true) => commandMissing({ run, code, dir, env, isWindows });

  assert.equal(await missing('no-existe-044 --x'), true);
  assert.equal(await missing('no-existe-044'), true);
  for (const run of ['mi-cli --x', 'local', 'DIR nada', 'cd nada', '"no existe" x', 'a\\b.cmd', 'no-existe-044&& echo x', '']) {
    assert.equal(await missing(run), false, run);
  }
  assert.equal(await missing('no-existe-044', 2), false);
  assert.equal(await missing('no-existe-044', 1, false), false, 'en POSIX un 1 es del comando');
});

test('R15: 127 y 9009 son «no existe» en cualquier sistema', async (t) => {
  const dir = await tempDir(t);
  for (const isWindows of [true, false]) {
    for (const code of [127, 9009]) assert.equal(await commandMissing({ run: 'x', code, dir, env: {}, isWindows }), true);
    assert.equal(await commandMissing({ run: 'x', code: 0, dir, env: {}, isWindows }), false);
  }
});

test('R4g: una ruta que cuelga de un archivo se reconoce sin depender del error del sistema', async (t) => {
  const root = await tempDir(t);
  await writeFile(join(root, 'archivo'), 'x');
  await mkdir(join(root, 'carpeta'));
  assert.equal(await hangsFromFile(join(root, 'archivo', 'sub')), true);
  assert.equal(await hangsFromFile(join(root, 'archivo', 'sub', 'otra')), true);
  assert.equal(await hangsFromFile(join(root, 'carpeta', 'sub')), false);
  assert.equal(await hangsFromFile(join(root, 'no', 'existe')), false);
});
