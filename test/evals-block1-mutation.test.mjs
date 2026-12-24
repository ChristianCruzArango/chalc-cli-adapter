// Spec 044 (evals de las personalizaciones), Bloque 1 — pruebas de refuerzo de mutación y seguridad
// para `fsutil.mjs`, `overrides.mjs`, `hooks.mjs`, `equipped.mjs`, `relevance.mjs`, `inventory.mjs`,
// `evals.mjs` y `checks.mjs` (R2g–R2j, R4g, R4h).

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import {
  inspectRegularDir,
  isRealInsideRoot,
  readRegularFile,
  readSafeFile,
  writeAtomicFile
} from '../catalog/evals/lib/fsutil.mjs';
import { loadOverrides, saveOverride } from '../catalog/evals/lib/overrides.mjs';
import { isManagedHook } from '../catalog/evals/lib/hooks.mjs';
import { EQUIPPED_REL, buildEquipped, readEquipped, writeEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inventory, readMcpServersFromFile } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';
import { treeDigest } from '../catalog/evals/lib/digest.mjs';
import { runChecks } from '../catalog/evals/lib/checks.mjs';
import { main, latestRunsById } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const POSIX_NON_ROOT = { skip: process.platform === 'win32' || process.getuid?.() === 0 };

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

test('R4g: `isRealInsideRoot` distingue interior estricto de raíz igual, padre y hermano', (t) => {
  const base = resolve('proyecto-base');
  assert.equal(isRealInsideRoot(base, join(base, 'evals')), true);
  assert.equal(isRealInsideRoot(base, join(base, 'evals', 'relevance.json')), true);
  assert.equal(isRealInsideRoot(base, base), false, 'la misma raíz no cuenta como interior estricto');
  assert.equal(isRealInsideRoot(base, dirname(base)), false, 'la carpeta padre no está dentro');
  assert.equal(isRealInsideRoot(base, join(dirname(base), 'proyecto-base-hermano')), false, 'prefijo hermano no está dentro');
  assert.equal(isRealInsideRoot(base, join(base, '..a')), true, 'nombre que empieza por .. pero no es .. es válido');
});

test('R4g: `inspectRegularDir` diferencia missing, ok, archivo regular, padre archivo y raíz inexistente', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-dir-');
  const realRoot = await realpath(root);

  assert.deepEqual(await inspectRegularDir(root, join(root, 'evals')), { status: 'missing', realDir: null });

  await mkdir(join(root, 'evals'));
  assert.deepEqual(await inspectRegularDir(root, join(root, 'evals')), {
    status: 'ok',
    realDir: join(realRoot, 'evals')
  });

  // Archivo regular en lugar de carpeta → unsafe.
  await writeFile(join(root, 'archivo'), 'x', 'utf8');
  assert.deepEqual(await inspectRegularDir(root, join(root, 'archivo')), { status: 'unsafe', realDir: null });
  // Hijo bajo un archivo (`ENOTDIR`, distinto de `ENOENT`) → unsafe.
  assert.deepEqual(await inspectRegularDir(root, join(root, 'archivo', 'sub')), { status: 'unsafe', realDir: null });
  // Raíz inexistente (`realpath(root)` falla) → unsafe.
  assert.deepEqual(await inspectRegularDir(join(root, 'no-existe'), join(root, 'evals')), { status: 'unsafe', realDir: null });
  // Carpeta fuera de `root` → unsafe.
  assert.deepEqual(await inspectRegularDir(join(root, 'evals'), root), { status: 'unsafe', realDir: null });
});

test('R4g: `inspectRegularDir` y `readSafeFile` rechazan enlaces simbólicos directos y ancestros que salen del proyecto', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut-sym-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside');
  await mkdir(join(outside, 'nested'), { recursive: true });
  await writeFile(join(outside, 'nested', 'data.json'), '{"ok":true}', 'utf8');
  await mkdir(root, { recursive: true });
  await symlink(outside, join(root, 'link-dir'));

  // Enlace directo y subcarpeta bajo ancestro enlazado fuera del proyecto → unsafe.
  assert.deepEqual(await inspectRegularDir(root, join(root, 'link-dir')), { status: 'unsafe', realDir: null });
  assert.deepEqual(await inspectRegularDir(root, join(root, 'link-dir', 'nested')), { status: 'unsafe', realDir: null });

  // Archivo bajo ancestro enlazado fuera del proyecto → unsafe.
  assert.deepEqual(await readSafeFile(root, join(root, 'link-dir', 'nested', 'data.json')), { status: 'unsafe', text: null });

  // Enlace directo a archivo fuera del proyecto → unsafe.
  await mkdir(join(root, 'evals'));
  await symlink(join(outside, 'nested', 'data.json'), join(root, 'evals', 'sym.json'));
  assert.deepEqual(await readSafeFile(root, join(root, 'evals', 'sym.json')), { status: 'unsafe', text: null });
});

test('R4g: `readSafeFile` maneja archivo regular, ausente, ENOTDIR, directorio, raíz inválida e ilegible', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-read-');
  await writeFiles(root, { 'evals/ok.json': '{"a":1}' });
  await mkdir(join(root, 'evals', 'subdir'));

  assert.equal(await readRegularFile(join(root, 'evals', 'ok.json')), '{"a":1}');
  assert.equal(await readRegularFile(join(root, 'evals', 'subdir')), null);
  assert.deepEqual(await readSafeFile(root, join(root, 'evals', 'ok.json')), { status: 'ok', text: '{"a":1}' });
  assert.deepEqual(await readSafeFile(root, join(root, 'evals', 'falta.json')), { status: 'missing', text: null });
  // Hijo de un archivo regular (`ENOTDIR`) → missing.
  assert.deepEqual(await readSafeFile(root, join(root, 'evals', 'ok.json', 'hijo')), { status: 'missing', text: null });
  // Directorio en la ruta de archivo → unsafe.
  assert.deepEqual(await readSafeFile(root, join(root, 'evals', 'subdir')), { status: 'unsafe', text: null });
  // Raíz inexistente → unsafe.
  assert.deepEqual(await readSafeFile(join(root, 'no-existe'), join(root, 'evals', 'ok.json')), { status: 'unsafe', text: null });
});

test('R4g: `readSafeFile` devuelve unsafe ante archivo sin permiso de lectura', POSIX_NON_ROOT, async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-perm-');
  const locked = join(root, 'evals', 'locked.json');
  await writeFiles(root, { 'evals/locked.json': '{}' });
  try {
    await chmod(locked, 0o000);
    assert.deepEqual(await readSafeFile(root, locked), { status: 'unsafe', text: null });
  } finally {
    await chmod(locked, 0o644).catch(() => {});
  }
});

test('R4g: `writeAtomicFile` escribe sin dejar temporales, rechaza escapes/objetivos no regulares y limpia temporales al fallar', async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut-write-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside');
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });

  // Creación recursiva segura dentro de root sin dejar archivos `.tmp`.
  const deepDir = join(root, 'a', 'b');
  assert.equal(await writeAtomicFile(root, deepDir, 'out.json', '{"x":1}\n'), true);
  assert.equal(await readFile(join(deepDir, 'out.json'), 'utf8'), '{"x":1}\n');
  assert.deepEqual(await readdir(deepDir), ['out.json']);

  // Sobrescritura atómica de archivo regular existente.
  assert.equal(await writeAtomicFile(root, deepDir, 'out.json', '{"x":2}\n'), true);
  assert.equal(await readFile(join(deepDir, 'out.json'), 'utf8'), '{"x":2}\n');
  assert.deepEqual(await readdir(deepDir), ['out.json']);

  // Rechaza directorios fuera de root o iguales a root.
  assert.equal(await writeAtomicFile(root, root, 'bad.json', '{}'), false);
  assert.equal(await writeAtomicFile(root, outside, 'bad.json', '{}'), false);
  assert.deepEqual(await readdir(outside), []);

  // Rechaza segmento intermedio que es archivo regular.
  await writeFile(join(root, 'bloqueo'), 'soy-archivo', 'utf8');
  assert.equal(await writeAtomicFile(root, join(root, 'bloqueo', 'sub'), 'out.json', '{}'), false);

  // Si el archivo destino existe como directorio, aborta y borra el archivo temporal creado.
  const targetIsDir = join(root, 'target-dir');
  await mkdir(join(targetIsDir, 'relevance.json'), { recursive: true });
  assert.equal(await writeAtomicFile(root, targetIsDir, 'relevance.json', '{}'), false);
  assert.deepEqual(await readdir(targetIsDir), ['relevance.json'], 'no debe quedar ningún archivo .tmp tras abortar');
});

test('R4g: `writeAtomicFile` rechaza ancestros enlazados, destino enlace y carpeta de solo lectura sin dejar temporales', POSIX_NON_ROOT, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut-write-posix-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside');
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });

  // Ancestro `.chalc` es un enlace fuera del proyecto → aborta sin crear nada fuera.
  await symlink(outside, join(root, '.chalc'));
  assert.equal(await writeAtomicFile(root, join(root, '.chalc', 'evals'), 'equipped.json', '{}'), false);
  assert.deepEqual(await readdir(outside), []);

  // Destino es un enlace simbólico → aborta, limpia `.tmp` y no toca el destino externo.
  const outsideTarget = join(outside, 'real.json');
  await writeFile(outsideTarget, 'original', 'utf8');
  const evalsDir = join(root, 'evals');
  await mkdir(evalsDir);
  await symlink(outsideTarget, join(evalsDir, 'relevance.json'));
  assert.equal(await writeAtomicFile(root, evalsDir, 'relevance.json', 'nuevo'), false);
  assert.equal(await readFile(outsideTarget, 'utf8'), 'original');
  assert.deepEqual(await readdir(evalsDir), ['relevance.json']);

  // Carpeta de solo lectura → `writeFile` falla y devuelve false sin lanzar.
  const roDir = join(root, 'ro');
  await mkdir(roDir);
  try {
    await chmod(roDir, 0o555);
    assert.equal(await writeAtomicFile(root, roDir, 'out.json', '{}'), false);
    // Raíz de solo lectura al intentar crear subcarpeta nueva → `mkdir` falla y devuelve false.
    assert.equal(await writeAtomicFile(roDir, join(roDir, 'nueva'), 'out.json', '{}'), false);
  } finally {
    await chmod(roDir, 0o755).catch(() => {});
  }
});

test('R4g, R4h: `loadOverrides` y `saveOverride` rechazan rutas no regulares, protegen prototipos y gestionan fallos de escritura', POSIX_NON_ROOT, async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-ovr-');

  // `evals` como archivo regular → unsafe en lectura y escritura.
  await writeFile(join(root, 'evals'), 'no-carpeta', 'utf8');
  assert.deepEqual(await loadOverrides(root), { status: 'unsafe', overrides: null });
  assert.deepEqual(await saveOverride(root, 'include', 'skill:a'), { status: 'unsafe', overrides: null });

  // `evals/relevance.json` con clave `__proto__` no contamina `Object.prototype`.
  const cleanRoot = await tempDir(t, 'chalc-044-mut-proto-');
  await writeFiles(cleanRoot, {
    'evals/relevance.json': '{"__proto__":{"polluted":true},"include":["skill:a"]}\n'
  });
  const loaded = await loadOverrides(cleanRoot);
  assert.deepEqual(loaded, { status: 'ok', overrides: { include: ['skill:a'], exclude: [] } });
  assert.equal(({}).polluted, undefined);

  // `evals/` de solo lectura → `saveOverride` devuelve `{ status: 'unsafe', overrides: null }`.
  const roRoot = await tempDir(t, 'chalc-044-mut-ro-');
  const roEvals = join(roRoot, 'evals');
  await mkdir(roEvals);
  try {
    await chmod(roEvals, 0o555);
    assert.deepEqual(await saveOverride(roRoot, 'include', 'skill:a'), { status: 'unsafe', overrides: null });
  } finally {
    await chmod(roEvals, 0o755).catch(() => {});
  }
});

test('R2f, R2i: `isManagedHook` cubre grupos vacíos, tipo distinto de command, formato no-array y eventos distribuidos entre settings', async () => {
  // Grupo sin propiedad `hooks` (0 comandos) → false.
  assert.equal(await isManagedHook('PreToolUse', async (rel) => (
    rel === '.claude/settings.json' ? JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Edit' }] } }) : ''
  )), false);

  // Hook con `type !== 'command'` aunque el comando sea oficial de chalc → false.
  assert.equal(await isManagedHook('PreToolUse', async (rel) => (
    rel === '.claude/settings.json'
      ? JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'prompt', command: 'node .chalc/gate/guard.mjs' }] }] } })
      : ''
  )), false);

  // Valor no-array en `hooks[eventId]` → catch devuelve null → false.
  assert.equal(await isManagedHook('PreToolUse', async (rel) => (
    rel === '.claude/settings.json' ? JSON.stringify({ hooks: { PreToolUse: { enabled: true } } }) : ''
  )), false);

  // Evento ausente en `settings.json` pero oficial en `settings.local.json` → true.
  assert.equal(await isManagedHook('Stop', async (rel) => (
    rel === '.claude/settings.json'
      ? JSON.stringify({ hooks: { Other: [{ hooks: [{ type: 'command', command: 'echo x' }] }] } })
      : JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node .chalc/gate.mjs --fast' }] }] } })
  )), true);

  // Evento presente vacío en `settings.json` y vacío en `settings.local.json` → false.
  assert.equal(await isManagedHook('Empty', async () => JSON.stringify({ hooks: { Empty: [] } })), false);
});

test('Seguridad: `evals/`, corridas, `equipped.json`, `inventory`, `relevance` y `checks` bloquean escapes fuera del proyecto y contaminación de prototipo', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut-sec-');
  const outside = join(sandbox, 'outside');
  const root = join(sandbox, 'proj');
  await writeFiles(outside, {
    'leak.eval.json': '{"name":"leak"}',
    'leak-run.json': JSON.stringify({ target: { id: 'foo' }, finishedAt: '2099-01-01T00:00:00Z', passRate: 1 }),
    'equipped.json': JSON.stringify({ version: 1, items: [{ kind: 'skill', id: 'foo', path: '.claude/skills/foo', digest: 'a'.repeat(64) }] })
  });
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/foo/SKILL.md': '---\nname: Foo\n---\n# Foo\n',
    '.mcp.json': '{"mcpServers":{"__proto__":{"command":"x"},"constructor":{"command":"y"},"safe":{"command":"node","args":["s.js"]}}}',
    '.claude/settings.json': '{"hooks":{"__proto__":[{"matcher":"*"}],"PreToolUse":[{"matcher":"Edit"}]}}'
  });

  // Enlaces en `evals/foo/leak.eval.json`, `.chalc/evals-out/runs/leak-run.json` y `.chalc/evals/equipped.json`.
  await mkdir(join(root, 'evals', 'foo'), { recursive: true });
  await symlink(join(outside, 'leak.eval.json'), join(root, 'evals', 'foo', 'leak.eval.json'));
  await mkdir(join(root, '.chalc', 'evals-out', 'runs'), { recursive: true });
  await symlink(join(outside, 'leak-run.json'), join(root, '.chalc', 'evals-out', 'runs', 'leak-run.json'));
  await mkdir(join(root, '.chalc', 'evals'), { recursive: true });
  await symlink(join(outside, 'equipped.json'), join(root, '.chalc', 'evals', 'equipped.json'));

  // `readEquipped` ignora enlace simbólico y `writeEquipped` falla sin tocar el archivo externo.
  assert.equal(await readEquipped(root), null);
  await assert.rejects(() => writeEquipped(root, { targetName: 'claude', skills: ['foo'] }), /Unsafe/);
  assert.ok((await readFile(join(outside, 'equipped.json'), 'utf8')).includes('a'.repeat(64)));

  // `inventory --json` no recoge el eval ni la corrida enlazados fuera del proyecto, ni claves prohibidas.
  const out = await runCli(root, 'inventory', '--json');
  assert.equal(out.code, 0, out.text);
  const parsed = JSON.parse(out.text);
  const foo = parsed.items.find((item) => item.kind === 'skill' && item.id === 'foo');
  assert.deepEqual(foo.evals, []);
  assert.equal(foo.lastRun, null);
  assert.equal(parsed.items.some((item) => item.id === '__proto__' || item.id === 'constructor'), false);
  assert.equal((await latestRunsById(root)).size, 0);

  // `readMcpServersFromFile` filtra claves prohibidas.
  const mcps = await readMcpServersFromFile(root, '.mcp.json');
  assert.deepEqual(Object.keys(mcps), ['safe']);

  // `buildEquipped` ignora ids/rutas con `..`.
  const built = await buildEquipped(root, {
    targetName: 'claude',
    skills: ['../outside'],
    commands: [{ id: 'bad', path: '../outside/leak.eval.json' }]
  });
  assert.deepEqual(built.items, []);

  // `checks.mjs`: un `kind` heredado del prototipo (`toString`) se trata como desconocido, no se ejecuta.
  const checked = await runChecks({
    dir: root,
    files: {},
    checks: [{ id: 'proto', kind: 'toString', points: 5 }]
  });
  assert.equal(checked[0].status, 'skipped');
  assert.equal(checked[0].detail, 'unknown-kind');

  // Ningún mensaje de `MESSAGES` contiene rutas absolutas externas.
  assert.equal(MESSAGES.es.relevanceUnsafe.includes(outside), false);
  assert.equal(MESSAGES.en.relevanceUnsafe.includes(outside), false);
});

test('R2j: una copia secundaria no registrada de skill sin `.chalc-managed` marca `catalog-modified`; con `.chalc-managed` sigue `catalog-generic`', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut-r2j-skill-');
  await writeFiles(root, {
    '.claude/skills/clean-code/SKILL.md': '# Clean\n',
    '.claude/skills/clean-code/.chalc-managed': 'chalc:managed\n',
    '.agents/skills/clean-code/SKILL.md': '# Clean legacy\n',
    '.agents/skills/clean-code/.chalc-managed': 'chalc:managed\n'
  });
  const equipped = {
    version: 1,
    items: [{
      kind: 'skill',
      id: 'clean-code',
      path: '.claude/skills/clean-code',
      digest: await treeDigest(join(root, '.claude', 'skills', 'clean-code'))
    }]
  };

  // Copia secundaria con `.chalc-managed` → catalog-generic.
  const [withMark] = await classify(await inventory(root), { root, equipped });
  assert.deepEqual([withMark.origin, withMark.relevant], ['catalog-generic', false]);

  // Sin `.chalc-managed` en la copia secundaria no registrada → catalog-modified.
  const rootNoMark = await tempDir(t, 'chalc-044-mut-r2j-nomark-');
  await writeFiles(rootNoMark, {
    '.claude/skills/clean-code/SKILL.md': '# Clean\n',
    '.claude/skills/clean-code/.chalc-managed': 'chalc:managed\n',
    '.agents/skills/clean-code/SKILL.md': '# Clean propio\n'
  });
  const eqNoMark = {
    version: 1,
    items: [{
      kind: 'skill',
      id: 'clean-code',
      path: '.claude/skills/clean-code',
      digest: await treeDigest(join(rootNoMark, '.claude', 'skills', 'clean-code'))
    }]
  };
  const [withoutMark] = await classify(await inventory(rootNoMark), { root: rootNoMark, equipped: eqNoMark });
  assert.deepEqual([withoutMark.origin, withoutMark.relevant, withoutMark.reason], ['catalog-modified', true, 'catalog-modified']);
});
