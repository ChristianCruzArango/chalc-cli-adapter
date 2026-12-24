// Spec 044, R50 y R51 (brief 44). Refuerzo de la búsqueda del binario de un asistente y de quién ve cada elemento.
// Los binarios son archivos vacíos en carpetas temporales: nadie los ejecuta.

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, writeFile } from 'node:fs/promises';
import { delimiter, join, relative } from 'node:path';
import { findBinary } from '../catalog/evals/lib/assistantbin.mjs';
import { lookupPlace, visibleTo } from '../catalog/evals/lib/visibility.mjs';
import { IS_WINDOWS, binDir } from './helpers/evals-tools.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

async function dirWith(t, ...names) {
  const dir = await tempDir(t, 'chalc-044-bins-');
  for (const name of names) await writeFile(join(dir, name), '');
  return dir;
}
const onWindows = (bin, env) => findBinary(bin, { env, isWindows: true });

// ── R50: búsqueda del binario ─────────────────────────────────────────────────────────────────────
test('R50: en Windows sin PATHEXT valen las extensiones habituales y ninguna otra', async (t) => {
  const dir = await dirWith(t, 'uno.EXE', 'dos.CMD', 'tres.BAT', 'cuatro.COM', 'cinco.PS1');
  for (const [bin, file] of [['uno', 'uno.EXE'], ['dos', 'dos.CMD'], ['tres', 'tres.BAT'], ['cuatro', 'cuatro.COM']]) {
    assert.equal(await onWindows(bin, { PATH: dir }), join(dir, file));
  }
  assert.equal(await onWindows('cinco', { PATH: dir }), null);
});

test('R50: PATHEXT con espacios y huecos no cuela el script sin extensión', async (t) => {
  const dir = await dirWith(t, 'codex', 'otro.CMD');
  const env = { PATH: dir, PATHEXT: ' .EXE ;; .CMD ;' };
  assert.equal(await onWindows('codex', env), null);
  assert.equal(await onWindows('otro', env), join(dir, 'otro.CMD'));
});

test('R50: un nombre que ya trae una extensión ejecutable se busca tal cual; con otra, se le añade', async (t) => {
  const dir = await dirWith(t, 'codex.cmd', 'app.v2', 'app.v2.EXE');
  const env = { PATH: dir, PATHEXT: '.EXE;.CMD' };
  assert.equal(await onWindows('codex.cmd', env), join(dir, 'codex.cmd'));
  assert.equal(await onWindows('app.v2', env), join(dir, 'app.v2.EXE'));
});

test('R50: en Windows una entrada del PATH entre comillas vale; unas comillas sueltas no se quitan', async (t) => {
  const dir = await dirWith(t, 'codex.CMD');
  const find = (PATH) => onWindows('codex', { PATH, PATHEXT: '.CMD' });
  assert.equal(await find(`"${dir}"`), join(dir, 'codex.CMD'));
  assert.equal(await find(`"${dir}`), null);
});

test('R50: una entrada relativa no cuenta aunque lleve a un binario de verdad y no haya proyecto', async (t) => {
  const dir = await binDir(t, 'claude');
  const PATH = relative(process.cwd(), dir);
  // En Windows el temporal puede estar en otra unidad: entonces no existe una ruta relativa hasta él.
  if (PATH !== dir) assert.equal(await findBinary('claude', { env: { PATH } }), null);
  assert.notEqual(await findBinary('claude', { env: { PATH: dir } }), null);
});

test('R50: un nombre que no es texto, o en blanco, no encuentra nada', async (t) => {
  const dir = await binDir(t, 'claude');
  for (const bin of [undefined, null, 7, '', '   ']) assert.equal(await findBinary(bin, { env: { PATH: dir } }), null);
  const blank = await dirWith(t, '   .EXE');
  assert.equal(await onWindows('   ', { PATH: blank, PATHEXT: '.EXE' }), null);
});

test('R50: un archivo sin permiso de ejecución no es el binario y se sigue buscando', { skip: IS_WINDOWS }, async (t) => {
  const plain = await dirWith(t, 'claude');
  await chmod(join(plain, 'claude'), 0o644);
  const good = await binDir(t, 'claude');
  assert.equal(await findBinary('claude', { env: { PATH: plain } }), null);
  assert.equal(await findBinary('claude', { env: { PATH: [plain, good].join(delimiter) } }), join(good, 'claude'));
});

test('R50: una ruta absoluta vale fuera del proyecto y se rechaza dentro; una raíz que ya no existe no estorba', async (t) => {
  const root = await tempDir(t, 'chalc-044-root-');
  const inside = join(root, 'claude');
  await writeFile(inside, '', { mode: 0o755 });
  const outside = await dirWith(t, 'claude');
  const file = join(outside, 'claude');
  await chmod(file, 0o755);
  assert.equal(await findBinary(inside, { env: {}, root }), null);
  assert.equal(await findBinary(file, { env: {}, root }), file);
  assert.equal(await findBinary(file, { env: {}, root: join(root, 'borrada') }), file);
});

// ── R51: quién ve cada elemento ───────────────────────────────────────────────────────────────────
test('R51: una skill la ve quien lee su carpeta, no quien diga el inventario', () => {
  const seen = (...paths) => visibleTo({ kind: 'skill', id: 'notas', assistants: ['cursor'], paths });
  assert.deepEqual(seen('.github/skills/notas/SKILL.md'), ['copilot']);
  assert.deepEqual(seen('.claude/skills/notas/SKILL.md'), ['claude']);
  assert.deepEqual(seen('.agents/skills/notas/SKILL.md', '.chalc/skills/notas/SKILL.md'), ['antigravity', 'codex', 'copilot', 'cursor']);
  assert.deepEqual(seen('skills/notas/SKILL.md'), []);
});

test('R51: las instrucciones propias de un asistente y los demás tipos conservan los suyos', () => {
  const own = { kind: 'instructions', id: '.cursor/rules/estilo.mdc', assistants: ['cursor'], paths: ['.cursor/rules/estilo.mdc'] };
  assert.deepEqual(visibleTo(own), ['cursor']);
  assert.deepEqual(visibleTo({ ...own, id: 'CLAUDE.md', assistants: ['codex'] }), ['claude']);
  assert.deepEqual(visibleTo({ kind: 'command', id: 'AGENTS.md', assistants: ['cursor', 'claude', 'cursor'], paths: [] }), ['claude', 'cursor']);
  assert.deepEqual(visibleTo({ kind: 'mcp', id: 'db', paths: [] }), []);
});

test('R51: lookupPlace dice la carpeta o el archivo donde busca cada asistente, o nada si no admite el tipo', () => {
  const places = (kind) => ['claude', 'codex', 'copilot', 'cursor', 'antigravity'].map((id) => lookupPlace(id, kind));
  assert.deepEqual(places('skill'), ['.claude/skills', '.chalc/skills', '.chalc/skills', '.chalc/skills', '.agents/skills']);
  assert.deepEqual(places('mcp'), ['.mcp.json', '.codex/config.toml', '.vscode/mcp.json', '.cursor/mcp.json', '.agents/mcp_config.json']);
  assert.deepEqual(places('instructions'), ['CLAUDE.md', 'AGENTS.md', 'AGENTS.md', 'AGENTS.md', 'AGENTS.md']);
  assert.deepEqual(places('hook'), ['.claude/settings.json', '', '', '.cursor/hooks.json', '']);
  assert.deepEqual(places('agent'), ['.claude/agents', '', '.github/agents', '', '']);
  assert.deepEqual(places('command'), ['.claude/commands', '', '.github/prompts', '.cursor/commands', '']);
});
