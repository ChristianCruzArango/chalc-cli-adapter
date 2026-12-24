// Spec 045 (R1–R6) — pruebas unitarias y de mutación para `lib/projectfs.mjs` y `lib/safemerge.mjs`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, lstat, mkdir, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers/tmpdir.mjs';
import {
  copyIntoProject,
  ensureProjectDir,
  fallbackRoot,
  isForeignPrefix,
  readProjectRegularFile,
  recordProjectSkip,
  removeProjectPath,
  resolveProjectDir,
  runWithEquipWarnings,
  writeProjectFile
} from '../lib/projectfs.mjs';
import {
  MAX_CONFIG_DEPTH,
  exceedsJsonDepth,
  exceedsTomlDepth,
  inspectProjectConfigs,
  safeParseProjectJson,
  safeStringifyProjectJson,
  warnTooDeep
} from '../lib/safemerge.mjs';
import { mergeMcpServers, writeManifest } from '../lib/targetkit.mjs';
import { emitCi, CI_WORKFLOW_REL } from '../lib/ciemit.mjs';
import { emitDesignContract } from '../lib/designemit.mjs';
import { ensureGitignore } from '../lib/init-gitignore.mjs';
import { applyArchitectureFolders, writeStarterFiles } from '../lib/init-scaffold.mjs';
import { writeSides } from '../lib/sidesemit.mjs';
import { emitTeamConfig, TEAM_CONFIG_REL } from '../lib/teamconfig.mjs';
import { writeLiveCommand } from '../lib/targetkit/livecommand.mjs';
import { apply as applyCodex } from '../targets/codex.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const POSIX_NOT_ROOT = { skip: process.platform === 'win32' || process.getuid?.() === 0 };
const CATALOG = fileURLToPath(new URL('../catalog', import.meta.url));

async function makeSandbox(t) {
  const base = await tempDir(t, 'chalc-045-mut-');
  const root = join(base, 'proj');
  const outside = join(base, 'fuera');
  await mkdir(root, { recursive: true });
  await mkdir(outside, { recursive: true });
  await writeFile(join(outside, 'v.txt'), 'VICTIMA');
  return { base, root, outside };
}

test('R1, R2, R6: isForeignPrefix y validatePath rechazan entradas inválidas, UNC, unidades ajenas y traversal', async (t) => {
  const { root, outside } = await makeSandbox(t);
  // Reglas multiplataforma de unidad y UNC (R6), probadas para POSIX y win32.
  assert.equal(isForeignPrefix('C:\\proj', 'C:\\proj\\a.txt', 'win32'), false);
  assert.equal(isForeignPrefix('C:\\proj', 'c:\\proj\\a.txt', 'win32'), false);
  assert.equal(isForeignPrefix('C:\\proj', 'D:\\proj\\a.txt', 'win32'), true);
  assert.equal(isForeignPrefix('/proj', 'C:\\proj\\a.txt', 'win32'), true);
  assert.equal(isForeignPrefix('/proj', 'C:\\proj\\a.txt', 'linux'), true);
  assert.equal(isForeignPrefix('C:\\proj', '\\\\srv\\share\\a.txt', 'win32'), true);
  assert.equal(isForeignPrefix('\\\\srv\\share', '\\\\srv\\share\\a.txt', 'win32'), false);
  assert.equal(isForeignPrefix('/proj', '//srv/share/a.txt', 'linux'), true);
  assert.equal(isForeignPrefix('/proj', '/proj//sub/a.txt', 'linux'), false);

  const emptyRoot = await writeProjectFile('', join(root, 'a.txt'), 'x');
  assert.deepEqual(emptyRoot, { ok: false, rel: '', reason: 'invalid-path' });
  assert.deepEqual(await writeProjectFile(root, '', 'x'), { ok: false, rel: '', reason: 'invalid-path' });
  assert.deepEqual(await writeProjectFile(root, join(root, 'a\u0000b.txt'), 'x'), { ok: false, rel: '', reason: 'invalid-path' });
  assert.equal((await writeProjectFile(root, '\\\\servidor\\compartido\\x.txt', 'x')).reason, 'outside-root');
  assert.equal((await writeProjectFile(root, '//servidor/compartido/x.txt', 'x')).reason, 'outside-root');
  if (process.platform !== 'win32') {
    assert.equal((await writeProjectFile(root, 'D:\\evil.txt', 'x')).reason, 'outside-root');
    assert.equal((await writeProjectFile(root, 'c:/evil.txt', 'x')).reason, 'outside-root');
    // Un carácter `:` que NO está al inicio del nombre sí es un archivo normal en POSIX.
    assert.deepEqual(await writeProjectFile(root, join(root, 'nota:uno.txt'), 'ok'), { ok: true });
  }

  // Nombres con `..` que no son segmento de traversal ni escapan de la raíz son válidos.
  assert.deepEqual(await writeProjectFile(root, join(root, 'a..b.txt'), '1'), { ok: true });
  assert.deepEqual(await writeProjectFile(root, join(root, '..oculto'), '2'), { ok: true });
  if (process.platform !== 'win32') {
    assert.deepEqual(await writeProjectFile(root, join(root, 'fin..'), '3'), { ok: true });
  }
  assert.deepEqual(await writeProjectFile(root, 'relativo.txt', '4'), { ok: true });
  assert.equal(await readFile(join(root, 'relativo.txt'), 'utf8'), '4');

  // Traversal explícito y rutas fuera de la raíz.
  const trav = await writeProjectFile(root, `${root}/a/../b.txt`, 'x');
  assert.deepEqual(trav, { ok: false, rel: 'b.txt', reason: 'path-traversal' });
  assert.equal((await writeProjectFile(root, '../fuera/x.txt', 'x')).reason, 'path-traversal');
  assert.equal((await writeProjectFile(root, '..', 'x')).reason, 'path-traversal');
  const out = await writeProjectFile(root, join(outside, 'nuevo.txt'), 'x');
  assert.equal(out.ok, false);
  assert.equal(out.reason, 'outside-root');
  assert.ok(out.rel.startsWith('../'));

  assert.deepEqual(await writeProjectFile(root, root, 'x'), { ok: false, rel: '.', reason: 'root-path' });
  assert.deepEqual(await removeProjectPath(root, root), { ok: false, rel: '.', reason: 'root-path' });
  assert.deepEqual(await ensureProjectDir(root, root), { ok: true });
  assert.equal((await writeProjectFile(join(root, 'no-existe'), join(root, 'no-existe', 'a.txt'), 'x')).reason, 'missing-root');
  const fileAsRoot = join(root, 'archivo.txt');
  await writeFile(fileAsRoot, 'hola');
  assert.equal((await writeProjectFile(fileAsRoot, join(fileAsRoot, 'a.txt'), 'x')).reason, 'missing-root');
  assert.deepEqual(await ensureProjectDir(join(root, 'no-existe'), join(root, 'no-existe')), { ok: false, rel: '.', reason: 'missing-root' });
});

test('R1, R3: enlaces rotos, enlaces a raíz/padre/archivo, archivo como padre y resolveProjectDir', POSIX_ONLY, async (t) => {
  const { root, outside } = await makeSandbox(t);
  await writeFile(join(root, 'fichero.txt'), 'contenido');
  await symlink(join(root, 'no-existe'), join(root, 'roto'));
  await symlink(join(root, 'fichero.txt'), join(root, 'link-archivo'));
  await mkdir(join(root, 'real-dir'), { recursive: true });
  await symlink(join(root, 'real-dir'), join(root, 'link-dir'));
  await symlink(root, join(root, 'link-raiz'));
  await symlink(dirname(root), join(root, 'link-padre'));
  await symlink(outside, join(root, 'link-fuera'));

  assert.deepEqual(await writeProjectFile(root, join(root, 'link-raiz', 'en-raiz.txt'), 'ok'), { ok: true });
  assert.equal(await readFile(join(root, 'en-raiz.txt'), 'utf8'), 'ok');
  assert.equal((await writeProjectFile(root, join(root, 'link-padre', 'mal.txt'), 'x')).reason, 'symlink-outside');
  assert.equal((await writeProjectFile(root, join(root, 'roto', 'a.md'), 'x')).reason, 'broken-symlink');
  assert.equal((await writeProjectFile(root, join(root, 'link-archivo', 'a.md'), 'x')).reason, 'not-directory');
  assert.equal((await writeProjectFile(root, join(root, 'fichero.txt', 'a.md'), 'x')).reason, 'not-directory');
  assert.deepEqual(await ensureProjectDir(root, join(root, 'fichero.txt', 'sub')), { ok: false, rel: 'fichero.txt/sub', reason: 'not-directory' });
  assert.deepEqual(await ensureProjectDir(root, join(root, 'link-fuera', 'sub')), { ok: false, rel: 'link-fuera/sub', reason: 'symlink-outside' });
  assert.deepEqual(await ensureProjectDir(root, join(root, 'nueva', 'anidada')), { ok: true });
  assert.ok((await stat(join(root, 'nueva', 'anidada'))).isDirectory());

  assert.equal(await resolveProjectDir(root, join(root, 'no-esta')), null);
  assert.equal(await resolveProjectDir(root, join(root, 'link-fuera')), null);
  assert.equal(await resolveProjectDir(root, join(root, 'fichero.txt')), null);
  assert.equal(await resolveProjectDir(join(root, 'no-existe'), join(root, 'no-existe')), null);
  assert.ok((await resolveProjectDir(root, join(root, 'link-dir')))?.endsWith('real-dir'));
});

test('R1, R2: permisos mode, append, sin temporales y errores de E/S en carpeta de solo lectura', POSIX_ONLY, async (t) => {
  const { root } = await makeSandbox(t);
  const hook = join(root, '.chalc', 'hooks', 'pre-commit');
  assert.deepEqual(await writeProjectFile(root, hook, '#!/bin/sh\n', { mode: 0o755 }), { ok: true });
  assert.equal((await stat(hook)).mode & 0o777, 0o755);
  assert.deepEqual(await readdir(join(root, '.chalc', 'hooks')), ['pre-commit']);

  const log = join(root, 'logs', 'app.log');
  assert.deepEqual(await writeProjectFile(root, log, 'linea1\n', { append: true, mode: 0o600 }), { ok: true });
  assert.deepEqual(await writeProjectFile(root, log, 'linea2\n', { append: true }), { ok: true });
  assert.equal(await readFile(log, 'utf8'), 'linea1\nlinea2\n');
  assert.equal((await stat(log)).mode & 0o777, 0o600);

  // Errores de sistema en carpeta de solo lectura nunca lanzan y devuelven motivo concreto.
  const locked = join(root, 'solo-lectura');
  await mkdir(locked, { recursive: true });
  const lockedFile = join(locked, 'fijo.txt');
  await writeFile(lockedFile, 'fijo');
  const lockedNoRead = join(root, 'sin-lectura.txt');
  await writeFile(lockedNoRead, 'secreto');
  await chmod(lockedNoRead, 0o000);
  await chmod(locked, 0o555);
  try {
    assert.equal((await ensureProjectDir(root, join(locked, 'sub'))).reason, 'mkdir-failed');
    assert.equal((await writeProjectFile(root, join(locked, 'nuevo.txt'), 'x')).reason, 'write-failed');
    assert.equal((await writeProjectFile(root, join(locked, 'nuevo.txt'), 'x', { append: true })).reason, 'append-failed');
    assert.equal((await removeProjectPath(root, lockedFile)).reason, 'remove-failed');
    assert.equal((await readProjectRegularFile(root, lockedNoRead)).reason, 'read-failed');
  } finally {
    await chmod(locked, 0o755);
    await chmod(lockedNoRead, 0o644);
  }
});

test('R1, R2, R4: readProjectRegularFile y removeProjectPath cubren ausentes, carpetas y enlaces', POSIX_ONLY, async (t) => {
  const { root, outside } = await makeSandbox(t);
  await mkdir(join(root, 'dir', 'sub'), { recursive: true });
  await writeFile(join(root, 'dir', 'sub', 'a.txt'), 'hola');
  await symlink(join(outside, 'v.txt'), join(root, 'dir', 'link-v.txt'));
  await symlink(outside, join(root, 'dir-fuera'));

  assert.deepEqual(await readProjectRegularFile(root, join(root, 'dir', 'sub', 'a.txt')), {
    status: 'ok', text: 'hola', rel: 'dir/sub/a.txt', reason: ''
  });
  assert.deepEqual(await readProjectRegularFile(root, join(root, 'no', 'existe.txt')), {
    status: 'missing', text: null, rel: 'no/existe.txt', reason: ''
  });
  assert.deepEqual(await readProjectRegularFile(root, join(root, 'dir', 'no.txt')), {
    status: 'missing', text: null, rel: 'dir/no.txt', reason: ''
  });
  assert.deepEqual(await readProjectRegularFile(root, join(root, 'dir', 'link-v.txt')), {
    status: 'unsafe', text: null, rel: 'dir/link-v.txt', reason: 'symlink'
  });
  assert.deepEqual(await readProjectRegularFile(root, join(root, 'dir')), {
    status: 'unsafe', text: null, rel: 'dir', reason: 'not-regular-file'
  });
  assert.deepEqual(await readProjectRegularFile(root, join(root, 'dir-fuera', 'v.txt')), {
    status: 'unsafe', text: null, rel: 'dir-fuera/v.txt', reason: 'symlink-outside'
  });
  assert.equal((await readProjectRegularFile(root, join(outside, 'v.txt'))).reason, 'outside-root');

  assert.deepEqual(await removeProjectPath(root, join(root, 'no-existe', 'x.txt')), { ok: true });
  assert.deepEqual(await removeProjectPath(root, join(root, 'dir', 'no-existe.txt')), { ok: true });
  assert.deepEqual(await removeProjectPath(root, join(root, 'dir-fuera', 'v.txt')), {
    ok: false, rel: 'dir-fuera/v.txt', reason: 'symlink-outside'
  });
  assert.equal(await readFile(join(outside, 'v.txt'), 'utf8'), 'VICTIMA');

  assert.deepEqual(await removeProjectPath(root, join(root, 'dir', 'link-v.txt')), { ok: true });
  await assert.rejects(lstat(join(root, 'dir', 'link-v.txt')));
  assert.equal(await readFile(join(outside, 'v.txt'), 'utf8'), 'VICTIMA');

  assert.deepEqual(await removeProjectPath(root, join(root, 'dir', 'sub', 'a.txt')), { ok: true });
  assert.deepEqual(await removeProjectPath(root, join(root, 'dir')), { ok: true });
  await assert.rejects(lstat(join(root, 'dir')));
  assert.equal(await readFile(join(outside, 'v.txt'), 'utf8'), 'VICTIMA');
});

test('R1–R3: copyIntoProject (overwrite true/false, destino inseguro) y colector deduplica avisos', POSIX_ONLY, async (t) => {
  const { base, root, outside } = await makeSandbox(t);
  const src = join(base, 'src');
  await mkdir(join(src, 'ok'), { recursive: true });
  await mkdir(join(src, 'trampa'), { recursive: true });
  await writeFile(join(src, 'ok', 'nuevo.txt'), 'NUEVO');
  await writeFile(join(src, 'ok', 'mio.txt'), 'CATALOGO');
  await writeFile(join(src, 'trampa', 'x.txt'), 'MAL');

  await mkdir(join(root, 'dest', 'ok'), { recursive: true });
  await writeFile(join(root, 'dest', 'ok', 'mio.txt'), 'USUARIO');
  await symlink(outside, join(root, 'dest', 'trampa'));
  await symlink(join(outside, 'v.txt'), join(root, 'dest', 'ok', 'nuevo.txt'));
  await symlink(outside, join(root, 'dest-fuera'));

  // overwrite: true (por defecto) sobrescribe archivos regulares existentes.
  await mkdir(join(root, 'over', 'ok'), { recursive: true });
  await writeFile(join(root, 'over', 'ok', 'mio.txt'), 'VIEJO');
  const fullCopy = await copyIntoProject(root, src, join(root, 'over'));
  assert.equal(fullCopy.ok, true);
  assert.deepEqual(fullCopy.skipped, []);
  assert.equal(await readFile(join(root, 'over', 'ok', 'mio.txt'), 'utf8'), 'CATALOGO');

  // Destino raíz enlazado fuera falla de inmediato.
  const badBase = await copyIntoProject(root, src, join(root, 'dest-fuera'));
  assert.equal(badBase.ok, false);
  assert.equal(badBase.skipped[0].rel, 'dest-fuera');

  // Colector sin callback no falla; con callback deduplica y descarta rutas vacías.
  await runWithEquipWarnings(() => writeProjectFile(root, '', 'x'));
  const seen = [];
  await runWithEquipWarnings(async () => {
    assert.equal(recordProjectSkip('', 'ignored'), true);
    assert.equal(recordProjectSkip('manual.txt', 'r1'), true);
    assert.equal(recordProjectSkip('manual.txt', 'r2'), true);
    const copied = await runWithEquipWarnings(
      () => copyIntoProject(root, src, join(root, 'dest'), { overwrite: false }),
      () => { throw new Error('no debe disparar callback anidado'); }
    );
    assert.equal(copied.ok, false);
    assert.ok(copied.skipped.length >= 2);
    await writeProjectFile(root, join(root, 'dest', 'ok', 'nuevo.txt'), 'OTRO');
  }, (rel, reason) => seen.push([rel, reason]));

  assert.equal(await readFile(join(root, 'dest', 'ok', 'mio.txt'), 'utf8'), 'USUARIO');
  assert.equal(await readFile(join(outside, 'v.txt'), 'utf8'), 'VICTIMA');
  assert.deepEqual(await readdir(outside), ['v.txt']);
  assert.deepEqual(seen.find(([rel]) => rel === 'manual.txt'), ['manual.txt', 'r1']);
  assert.equal(seen.some(([rel]) => rel === ''), false);
  assert.equal(seen.filter(([rel]) => rel === 'dest/ok/nuevo.txt').length, 1);
  assert.equal(seen.filter(([rel]) => rel === 'dest/trampa').length, 1);
  assert.equal(recordProjectSkip('x', 'symlink'), false, 'fuera de runWithEquipWarnings no hay colector');

  assert.equal(fallbackRoot(join(root, 'inexistente', 'sub', 'a.md')), root);
});

test('R5: exceedsJsonDepth y safeParseProjectJson distinguen profundidad real, cierres, cadenas y sintaxis', () => {
  assert.equal(exceedsJsonDepth('{"a":{"b":[1,2]}}', 4), false);
  assert.equal(exceedsJsonDepth('[[[]],[[]]]', 3), false);
  assert.equal(exceedsJsonDepth(']]]]]{"a":{"b":{"c":{"d":1}}}}', 3), true);
  assert.equal(exceedsJsonDepth('{"a":"{{{{{{{{{{{{{{"}', 3), false);
  assert.equal(exceedsJsonDepth('{"a":"\\\\\\"[[[[[[[["}', 3), false);
  assert.equal(exceedsJsonDepth('{"a":"sin cerrar {{{{{{{{', 3), false);
  assert.equal(exceedsJsonDepth(`${'{"a":'.repeat(4)}1${'}'.repeat(4)}`, 4), false);
  assert.equal(exceedsJsonDepth(`${'{"a":'.repeat(5)}1${'}'.repeat(5)}`, 4), true);
  assert.equal(exceedsJsonDepth(`${'['.repeat(5)}${']'.repeat(5)}`, 4), true);
  assert.equal(exceedsJsonDepth('{"a":{},"b":{},"c":{}}', 2), false);

  assert.deepEqual(safeParseProjectJson('{"ok":1}'), { status: 'ok', value: { ok: 1 } });
  assert.equal(safeParseProjectJson(`${'['.repeat(MAX_CONFIG_DEPTH + 1)}${']'.repeat(MAX_CONFIG_DEPTH + 1)}`).status, 'too-deep');
  assert.equal(safeParseProjectJson('{roto').status, 'invalid');

  assert.deepEqual(safeStringifyProjectJson({ a: 1 }), { status: 'ok', text: '{\n  "a": 1\n}\n' });
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(safeStringifyProjectJson(cyclic).status, 'too-deep');
});

test('R5: exceedsTomlDepth cubre cabeceras, claves con puntos, comentarios, cadenas y colecciones en frontera', () => {
  assert.equal(exceedsTomlDepth(null, 4), false);
  assert.equal(exceedsTomlDepth('[mcp_servers.x]\ncommand = "node"\nargs = ["a", "b"]\n', 4), false);
  assert.equal(exceedsTomlDepth('# [[[[[[[[[\n  [a.b.c.d]  # a.b.c.d.e.f\n', 4), false);
  assert.equal(exceedsTomlDepth('  [a.b.c.d.e]  # comentario\n', 4), true);
  assert.equal(exceedsTomlDepth('[a.b.c.d.e\n', 4), false);
  assert.equal(exceedsTomlDepth('a.b.c.d.e]\n', 4), false);
  assert.equal(exceedsTomlDepth('a.b.c.d = 1\n', 4), false);
  assert.equal(exceedsTomlDepth('a.b.c.d.e = 1\n', 4), true);
  assert.equal(exceedsTomlDepth('= a.b.c.d.e\n', 4), false);
  assert.equal(exceedsTomlDepth('a.b = "c.d.e.f.g"\n', 4), false);
  assert.equal(exceedsTomlDepth('k = "texto # [[[[[["\n', 4), false);
  assert.equal(exceedsTomlDepth("k = 'texto # [[[[[['\n", 4), false);
  assert.equal(exceedsTomlDepth("k = 'sin cerrar [[[[[[\n", 4), false);
  assert.equal(exceedsTomlDepth('x = [1]\ny = [2]\nz = [3]\nw = [4]\n', 2), false);
  assert.equal(exceedsTomlDepth('x = {a = 1}\ny = {b = 2}\nz = {c = 3}\n', 2), false);
  assert.equal(exceedsTomlDepth('x = [[[]]]\n', 3), false);
  assert.equal(exceedsTomlDepth('x = [[[[1]]]]\n', 3), true);
  assert.equal(exceedsTomlDepth('x = ]]]][[[[1]]]]\n', 3), true);
  assert.equal(exceedsTomlDepth(`x = ${'{a='.repeat(5)}1${'}'.repeat(5)}\n`, 4), true);
});

test('R5: mergeMcpServers, Codex config.toml e inspectProjectConfigs discriminan asistente, formato y profundidad', async (t) => {
  const { root } = await makeSandbox(t);
  const deepJson = `{"mcpServers":{"x":${'{"a":'.repeat(500)}1${'}'.repeat(500)}}}`;
  const deepToml = `[${['mcp_servers', 'x', ...Array.from({ length: 200 }, () => 'k')].join('.')}]\nv = 1\n`;
  await writeFile(join(root, '.mcp.json'), deepJson);
  await mkdir(join(root, '.claude'), { recursive: true });
  await writeFile(join(root, '.claude', 'settings.json'), '{"hooks":{}}');
  await writeFile(join(root, '.claude', 'settings.local.json'), `{"hooks":${'['.repeat(500)}${']'.repeat(500)}}`);
  await mkdir(join(root, '.codex'), { recursive: true });
  await writeFile(join(root, '.codex', 'config.toml'), deepToml);

  const warned = [];
  t.mock.method(console, 'warn', (...args) => warned.push(args.join(' ')));

  await mergeMcpServers(join(root, '.mcp.json'), [{ id: 'db', server: { command: 'node' } }], { root });
  assert.equal(await readFile(join(root, '.mcp.json'), 'utf8'), deepJson);
  assert.equal((await readdir(root)).some((f) => f.includes('.invalid-')), false);
  assert.ok(warned.some((line) => line.includes('.mcp.json')));

  warned.length = 0;
  warnTooDeep('standalone.json');
  assert.ok(warned.some((line) => line.includes('standalone.json') && !line.includes('equipConfigTooDeep')));

  warned.length = 0;
  await applyCodex({
    projectPath: root,
    CATALOG,
    skills: [],
    mcps: [{ id: 'db', server: { command: 'node' } }],
    methods: [],
    stacks: [],
    specLang: 'es'
  });
  assert.equal(await readFile(join(root, '.codex', 'config.toml'), 'utf8'), deepToml);
  assert.ok(warned.some((line) => line.includes('.codex/config.toml')));

  // Solo avisa de archivos profundos del asistente activo (ni settings.json normal, ni settings de claude en codex).
  const collected = [];
  await runWithEquipWarnings(async () => {
    await inspectProjectConfigs(root, 'desconocido');
    await inspectProjectConfigs(root, 'claude');
  }, (rel) => collected.push(rel));
  assert.deepEqual(collected.sort(), ['.claude/settings.local.json', '.mcp.json']);

  const codexCollected = [];
  await runWithEquipWarnings(() => inspectProjectConfigs(root, 'codex'), (rel) => codexCollected.push(rel));
  assert.deepEqual(codexCollected, ['.codex/config.toml']);

  // En JSON normal con claves con muchos puntos (o sintaxis rota, no profunda) inspectProjectConfigs NO avisa too-deep.
  await writeFile(join(root, '.mcp.json'), `{"${Array.from({ length: 200 }, () => 'a').join('.')}": 1}`);
  await writeFile(join(root, '.claude', 'settings.json'), '{roto');
  await writeFile(join(root, '.claude', 'settings.local.json'), '{"ok":true}');
  await writeFile(join(root, '.codex', 'config.toml'), '[mcp_servers.ok]\ncommand = "node"\n');
  const cleanCollected = [];
  await runWithEquipWarnings(async () => {
    await inspectProjectConfigs(root, 'claude');
    await inspectProjectConfigs(root, 'codex');
  }, (rel) => cleanCollected.push(rel));
  assert.deepEqual(cleanCollected, []);
});

test('R2b: copyIntoProject con overwrite:false copia ausentes, conserva legibles sin avisar y omite ilegibles avisando', POSIX_NOT_ROOT, async (t) => {
  const { base, root } = await makeSandbox(t);
  const src = join(base, 'src-r2b');
  await mkdir(src, { recursive: true });
  await writeFile(join(src, 'falta.txt'), 'NUEVO');
  await writeFile(join(src, 'legible.txt'), 'CATALOGO');
  await writeFile(join(src, 'ilegible.txt'), 'CATALOGO');

  // Solo ausente + existente legible: copia el ausente, conserva el legible, ok=true y sin avisos.
  const destOk = join(root, 'solo-ok');
  await mkdir(destOk, { recursive: true });
  await writeFile(join(destOk, 'legible.txt'), 'USUARIO');
  const srcOk = join(base, 'src-r2b-ok');
  await mkdir(srcOk, { recursive: true });
  await writeFile(join(srcOk, 'falta.txt'), 'NUEVO');
  await writeFile(join(srcOk, 'legible.txt'), 'CATALOGO');
  const seenOk = [];
  const resOk = await runWithEquipWarnings(
    () => copyIntoProject(root, srcOk, destOk, { overwrite: false }),
    (rel, reason) => seenOk.push([rel, reason])
  );
  assert.deepEqual(resOk, { ok: true, skipped: [] });
  assert.equal(await readFile(join(destOk, 'falta.txt'), 'utf8'), 'NUEVO');
  assert.equal(await readFile(join(destOk, 'legible.txt'), 'utf8'), 'USUARIO');
  assert.deepEqual(seenOk, []);

  // Destino ilegible (000): no se sobrescribe, entra en skipped y se registra en el colector.
  const dest = join(root, 'con-ilegible');
  await mkdir(dest, { recursive: true });
  await writeFile(join(dest, 'legible.txt'), 'USUARIO');
  const unreadable = join(dest, 'ilegible.txt');
  await writeFile(unreadable, 'SECRETO');
  await chmod(unreadable, 0o000);
  const seen = [];
  let copied;
  try {
    copied = await runWithEquipWarnings(
      () => copyIntoProject(root, src, dest, { overwrite: false }),
      (rel, reason) => seen.push([rel, reason])
    );
  } finally {
    await chmod(unreadable, 0o644);
  }
  assert.equal(copied.ok, false);
  assert.deepEqual(copied.skipped, [{ ok: false, rel: 'con-ilegible/ilegible.txt', reason: 'read-failed' }]);
  assert.equal(await readFile(join(dest, 'falta.txt'), 'utf8'), 'NUEVO');
  assert.equal(await readFile(join(dest, 'legible.txt'), 'utf8'), 'USUARIO');
  assert.equal(await readFile(unreadable, 'utf8'), 'SECRETO');
  assert.deepEqual(seen, [['con-ilegible/ilegible.txt', 'read-failed']]);

  // Con overwrite: true, un destino enlazado fuera falla al escribir y queda registrado en skipped.
  const destOver = join(root, 'over-link');
  await mkdir(destOver, { recursive: true });
  await symlink(join(base, 'fuera', 'v.txt'), join(destOver, 'falta.txt'));
  const overRes = await copyIntoProject(root, srcOk, destOver, { overwrite: true });
  assert.equal(overRes.ok, false);
  assert.deepEqual(overRes.skipped, [{ ok: false, rel: 'over-link/falta.txt', reason: 'symlink' }]);
  assert.equal(await readFile(join(base, 'fuera', 'v.txt'), 'utf8'), 'VICTIMA');
});

test('R2b: emisores y utilidades de equipamiento omiten archivos ilegibles sin sobrescribirlos y registran el aviso', POSIX_NOT_ROOT, async (t) => {
  const { root } = await makeSandbox(t);
  const locked = [
    '.mcp.json',
    '.chalc.json',
    '.gitignore',
    TEAM_CONFIG_REL,
    '.chalc/design.contract.json',
    '.chalc/gate.json',
    CI_WORKFLOW_REL,
    '.claude/skills/chalc-live/SKILL.md',
    'src/app/README.md',
    'src/test/setup.ts'
  ];
  for (const rel of locked) {
    const abs = join(root, ...rel.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, 'INTACTO\n');
    await chmod(abs, 0o000);
  }

  const seen = [];
  try {
    await runWithEquipWarnings(async () => {
      await mergeMcpServers(join(root, '.mcp.json'), [{ id: 'db', server: { command: 'node' } }], { root });
      await writeManifest(root, 'claude', { stacks: [], skills: [], mcps: [], methods: [] });
      assert.equal(await ensureGitignore(root, 'react'), '');
      assert.equal(await emitTeamConfig(root, { skills: [] }), false);
      assert.equal(await emitDesignContract(root), false);
      assert.equal(await writeSides(root, { role: 'back', peers: [] }), '');
      assert.equal(await emitCi(root), CI_WORKFLOW_REL);
      assert.equal(await writeLiveCommand(root, 'claude', 'es'), null);
      await applyArchitectureFolders(root, { stack: 'react', architecture: { id: 'feature-first', label: { es: 'Feature', en: 'Feature' } }, contentLang: 'es' });
      const starters = await writeStarterFiles(root, 'react');
      assert.equal(starters.includes('src/test/setup.ts'), false);
    }, (rel, reason) => seen.push([rel, reason]));
  } finally {
    for (const rel of locked) await chmod(join(root, ...rel.split('/')), 0o644);
  }

  for (const rel of locked) {
    assert.equal(await readFile(join(root, ...rel.split('/')), 'utf8'), 'INTACTO\n', `${rel} debe quedar intacto`);
    assert.ok(seen.some(([r, reason]) => r === rel && reason === 'read-failed'), `debe registrar ${rel} como read-failed`);
  }
});
