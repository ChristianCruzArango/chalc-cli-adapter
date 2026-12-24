// Spec 044 (evals de las personalizaciones), Bloque 1 — refuerzo de mutación revisión 6 (R2m, R2n, R10b).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { appendSafeFile, realDirInsideRoot } from '../catalog/evals/lib/fsutil.mjs';
import { EQUIPPED_REL, saveEquipped } from '../catalog/evals/lib/equipped.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
// Con root, `chmod 0o444` no impide escribir: ese test se salta como en evals-review2-relevance.
const POSIX_NOT_ROOT = { skip: process.platform === 'win32' || process.getuid?.() === 0 };

test('R10b: appendSafeFile crea, añade líneas UTF-8 y rechaza carpeta destino, ENOTDIR y escapes fuera de root', async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut3-append-');
  const root = join(sandbox, 'proj');
  const outDir = join(root, '.chalc', 'evals-out');
  const outsideFile = join(sandbox, 'outside.jsonl');
  await mkdir(root, { recursive: true });
  await writeFile(outsideFile, 'INTACT\n');

  // Crea la carpeta y añade dos líneas consecutivas preservando UTF-8.
  assert.equal(await appendSafeFile(root, outDir, 'results.jsonl', '{"n":1,"t":"ñ"}\n'), true);
  assert.equal(await appendSafeFile(root, outDir, 'results.jsonl', '{"n":2,"t":"á"}\n'), true);
  assert.equal(await readFile(join(outDir, 'results.jsonl'), 'utf8'), '{"n":1,"t":"ñ"}\n{"n":2,"t":"á"}\n');

  // Rechaza destino que es una carpeta.
  await mkdir(join(outDir, 'as-dir.jsonl'), { recursive: true });
  assert.equal(await appendSafeFile(root, outDir, 'as-dir.jsonl', 'x\n'), false);

  // Rechaza ENOTDIR (segmento intermedio que es archivo regular, error distinto de ENOENT).
  await writeFile(join(outDir, 'plain'), 'x');
  assert.equal(await appendSafeFile(root, outDir, join('plain', 'child.jsonl'), 'x\n'), false);

  // Rechaza un `fileName` que apunta a un archivo regular existente fuera de `root` sin modificarlo.
  assert.equal(await appendSafeFile(root, outDir, join('..', '..', '..', 'outside.jsonl'), 'PWNED\n'), false);
  assert.equal(await readFile(outsideFile, 'utf8'), 'INTACT\n');
});

test('R10b: appendSafeFile rechaza archivo de solo lectura y enlaces simbólicos internos/externos sin tocar destinos', POSIX_NOT_ROOT, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut3-append-posix-');
  const root = join(sandbox, 'proj');
  const outDir = join(root, '.chalc', 'evals-out');
  await mkdir(outDir, { recursive: true });

  // Archivo de solo lectura: `lstat` pasa pero `open` falla con EACCES → devuelve false sin lanzar al cerrar handle.
  const roFile = join(outDir, 'readonly.jsonl');
  await writeFile(roFile, 'LOCKED\n');
  await chmod(roFile, 0o444);
  try {
    assert.equal(await appendSafeFile(root, outDir, 'readonly.jsonl', 'NEW\n'), false);
    assert.equal(await readFile(roFile, 'utf8'), 'LOCKED\n');
  } finally {
    await chmod(roFile, 0o644);
  }

  // Enlace simbólico a archivo regular DENTRO del proyecto también se rechaza.
  const insideTarget = join(root, 'inside.txt');
  await writeFile(insideTarget, 'KEEP\n');
  await symlink(insideTarget, join(outDir, 'link-in.jsonl'));
  assert.equal(await appendSafeFile(root, outDir, 'link-in.jsonl', 'BAD\n'), false);
  assert.equal(await readFile(insideTarget, 'utf8'), 'KEEP\n');
});

test('R2n: realDirInsideRoot acepta carpetas reales y enlaces internos, y rechaza archivos, ausentes y enlaces externos', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut3-realdir-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside');
  await writeFiles(root, {
    '.agents/skills/dentro/SKILL.md': '# ok\n',
    'archivo.txt': 'no es carpeta\n'
  });
  await writeFiles(outside, { 'fuera/SKILL.md': '# fuera\n' });
  await mkdir(join(root, '.claude', 'skills'), { recursive: true });
  await symlink(join('..', '..', '.agents', 'skills', 'dentro'), join(root, '.claude', 'skills', 'dentro'));
  await symlink(join(outside, 'fuera'), join(root, '.claude', 'skills', 'fuera'));

  const expectedInside = await realpath(join(root, '.agents', 'skills', 'dentro'));
  assert.equal(await realDirInsideRoot(root, join(root, '.agents', 'skills', 'dentro')), expectedInside);
  assert.equal(await realDirInsideRoot(root, join(root, '.claude', 'skills', 'dentro')), expectedInside);
  assert.equal(await realDirInsideRoot(root, join(root, '.claude', 'skills', 'fuera')), null);
  assert.equal(await realDirInsideRoot(root, join(root, 'archivo.txt')), null);
  assert.equal(await realDirInsideRoot(root, join(root, 'no-existe')), null);
});

test('R2m: saveEquipped devuelve status ok/unsafe con data según seguridad de la ruta sin lanzar', async (t) => {
  const okRoot = await tempDir(t, 'chalc-044-mut3-saveok-');
  await writeFiles(okRoot, { '.claude/skills/s/SKILL.md': '# s\n' });
  const ok = await saveEquipped(okRoot, { targetName: 'claude', skills: ['s'] });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.rel, EQUIPPED_REL);
  assert.equal(ok.data.items.length, 1);

  const badRoot = await tempDir(t, 'chalc-044-mut3-savebad-');
  await mkdir(join(badRoot, '.chalc', 'evals', 'equipped.json'), { recursive: true });
  const bad = await saveEquipped(badRoot, { targetName: 'claude', skills: [] });
  assert.deepEqual(bad, { status: 'unsafe', rel: EQUIPPED_REL, data: null });
});
