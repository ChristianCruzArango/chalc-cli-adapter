// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de la revisión 6: salida sin caracteres engañosos,
// nombre declarado, estado de las decisiones en --json, registro inseguro al equipar, huella de skills enlazadas
// fuera y escritura segura de los resultados de `score` (R27c, R1d, R4i, R2m, R2n, R10b).
//
// Contratos fijados por estos tests:
// - R27c: DEL, C1 (U+0080–U+009F) y los caracteres de dirección y de ancho cero (U+200B–U+200F, U+202A–U+202E,
//   U+2066–U+2069) salen escapados en la terminal (C1/DEL como `\xHH`, los de dirección y ancho cero como `\uHHHH`
//   en minúsculas) y en `--json` como `\u00HH` / `\uHHHH`; el JSON sigue siendo válido y conserva los valores reales.
// - R1d: el listado de texto muestra el nombre declarado del frontmatter cuando difiere del id (saneado).
// - R4i: `inventory --json` lleva `overrides.status` (`none`, `ok`, `invalid`, `unsafe`).
// - R2m: un `.chalc/evals/equipped.json` que no es archivo regular no aborta el equipamiento: se avisa en el idioma
//   del usuario, no se escribe el registro y se termina el resto (`.chalc/integrity.json` existe).
// - R2n: al equipar, una skill cuya carpeta es un enlace que sale del proyecto no se recorre ni se registra.
// - R10b: `score` solo escribe `.chalc/evals-out/results.jsonl` en un archivo regular dentro del proyecto; con un
//   enlace (archivo o carpeta) avisa, sale con error y no escribe fuera.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { expectedForOtherTargets } from '../lib/evalsexpected.mjs';
import { buildEquipped } from '../catalog/evals/lib/equipped.mjs';
import { sanitizeTerminal } from '../catalog/evals/lib/sanitize.mjs';
import { main } from '../catalog/evals/evals.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_DIR = join(ROOT, 'catalog');
const BIN = fileURLToPath(new URL('../bin/chalc.mjs', import.meta.url));

// Lo que no puede salir crudo: C0 (salvo \n), DEL, C1, dirección y ancho cero.
// eslint-disable-next-line no-control-regex
const RAW_DECEPTIVE_RE = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const TRICKY = 'm\x7f\u009b31m\u202eevil\u200b\u2066x';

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

async function equippedProject(t, prefix) {
  const root = await tempDir(t, prefix);
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'r6', scripts: { test: 'node --version' } }));
  await equipForSpec(root, 'lite', 'claude', { specLang: 'es' });
  return root;
}

test('R27c: sanitizeTerminal escapa DEL y C1 como \\xHH y dirección/ancho cero como \\uHHHH', () => {
  assert.equal(sanitizeTerminal('a\x7fb'), 'a\\x7fb');
  assert.equal(sanitizeTerminal('a\u009bb'), 'a\\x9bb');
  assert.equal(sanitizeTerminal('a\u202eb'), 'a\\u202eb');
  assert.equal(sanitizeTerminal('a\u200bb'), 'a\\u200bb');
  assert.equal(sanitizeTerminal('a\u2066b\u2069'), 'a\\u2066b\\u2069');
  assert.equal(sanitizeTerminal('a\u200fb\u202ac'), 'a\\u200fb\\u202ac');
  assert.equal(sanitizeTerminal('ñandú — ok'), 'ñandú — ok');
});

test('R27c: clave MCP engañosa sale escapada en texto y en --json, y el JSON conserva el id real', async (t) => {
  const root = await equippedProject(t, 'chalc-r6-mcp-');
  await writeFile(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { [TRICKY]: { command: 'node', args: ['x.js'] } } }));
  const text = await runCli(root, 'inventory');
  assert.equal(text.code, 0, text.text);
  assert.equal(RAW_DECEPTIVE_RE.test(text.text), false, 'el texto no debe llevar caracteres engañosos crudos');
  assert.ok(text.text.includes('\\u202e'), text.text);
  const json = await runCli(root, 'inventory', '--json');
  assert.equal(json.code, 0, json.text);
  assert.equal(RAW_DECEPTIVE_RE.test(json.text), false, 'el --json no debe llevar caracteres engañosos crudos');
  const parsed = JSON.parse(json.text);
  assert.ok(parsed.items.some((item) => item.kind === 'mcp' && item.id === TRICKY), 'el JSON parseado conserva el id real');
});

test('R27c: descripción del frontmatter con C1/DEL no sale cruda en --json', async (t) => {
  const root = await equippedProject(t, 'chalc-r6-desc-');
  await writeFiles(root, { '.claude/skills/propia/SKILL.md': `---\nname: propia\ndescription: desc${TRICKY}\n---\nhola\n` });
  const json = await runCli(root, 'inventory', '--json');
  assert.equal(RAW_DECEPTIVE_RE.test(json.text), false, json.text);
  const item = JSON.parse(json.text).items.find((entry) => entry.id === 'propia');
  assert.ok(item, 'la skill propia aparece');
  assert.equal(item.description, `desc${TRICKY}`);
});

test('R1d: el listado de texto muestra el nombre declarado cuando difiere del id, saneado', async (t) => {
  const root = await equippedProject(t, 'chalc-r6-name-');
  await writeFiles(root, {
    '.claude/skills/mi-skill/SKILL.md': '---\nname: Mi Skill\x1b[2J\ndescription: d\n---\nx\n',
    '.claude/skills/igual/SKILL.md': '---\nname: igual\ndescription: d\n---\nx\n'
  });
  const { text } = await runCli(root, 'inventory');
  const line = text.split('\n').find((l) => l.includes('mi-skill'));
  assert.ok(line, text);
  assert.ok(line.includes('Mi Skill\\x1b[2J'), line);
  const same = text.split('\n').find((l) => l.includes('.claude/skills/igual/'));
  assert.ok(same, text);
  assert.equal(same.split('igual').length - 1, 2, `el nombre igual al id no se repite: ${same}`);
});

test('R4i: inventory --json informa overrides.status none / ok / invalid', async (t) => {
  const root = await equippedProject(t, 'chalc-r6-ovr-');
  const none = JSON.parse((await runCli(root, 'inventory', '--json')).text);
  assert.deepEqual(none.overrides, { status: 'none' });
  await writeFiles(root, { 'evals/relevance.json': JSON.stringify({ include: [], exclude: ['skill:clean-code'] }) });
  const ok = JSON.parse((await runCli(root, 'inventory', '--json')).text);
  assert.deepEqual(ok.overrides, { status: 'ok' });
  await writeFiles(root, { 'evals/relevance.json': '{ roto' });
  const invalid = JSON.parse((await runCli(root, 'inventory', '--json')).text);
  assert.deepEqual(invalid.overrides, { status: 'invalid' });
});

test('R4i: inventory --json informa overrides.status unsafe con relevance.json enlazado fuera', POSIX_ONLY, async (t) => {
  const root = await equippedProject(t, 'chalc-r6-ovru-');
  const outside = await tempDir(t, 'chalc-r6-ovru-out-');
  await writeFile(join(outside, 'r.json'), JSON.stringify({ include: [], exclude: [] }));
  await mkdir(join(root, 'evals'), { recursive: true });
  await symlink(join(outside, 'r.json'), join(root, 'evals', 'relevance.json'));
  const parsed = JSON.parse((await runCli(root, 'inventory', '--json')).text);
  assert.deepEqual(parsed.overrides, { status: 'unsafe' });
});

test('R2m: equipped.json que es carpeta no aborta el equipamiento y se avisa en el idioma del usuario', async (t) => {
  const lines = {};
  for (const lang of ['es', 'en']) {
    const dir = await tempDir(t, `chalc-r6-reg-${lang}-`);
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'node --version' } }));
    await mkdir(join(dir, '.chalc', 'evals', 'equipped.json'), { recursive: true });
    const r = spawnSync(process.execPath, [BIN, dir, '--yes', '--target', 'claude'], { cwd: dir, encoding: 'utf8', input: '', timeout: 120000, env: { ...process.env, CHALC_LANG: lang } });
    const out = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 0, out);
    assert.ok(existsSync(join(dir, '.chalc', 'integrity.json')), `el equipamiento termina (integridad escrita): ${out}`);
    const warning = out.split('\n').find((l) => l.includes('equipped.json'));
    assert.ok(warning, `avisa del registro inseguro: ${out}`);
    lines[lang] = warning;
  }
  assert.notEqual(lines.es, lines.en, 'el aviso va traducido');
});

test('R2m: equipForSpec no lanza con equipped.json como carpeta', async (t) => {
  const dir = await tempDir(t, 'chalc-r6-reg-inproc-');
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x' }));
  await mkdir(join(dir, '.chalc', 'evals', 'equipped.json'), { recursive: true });
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  assert.ok(existsSync(join(dir, '.chalc', 'integrity.json')));
});

test('R2n: una skill cuya carpeta enlaza fuera del proyecto no se recorre ni se registra al equipar', POSIX_ONLY, async (t) => {
  const root = await tempDir(t, 'chalc-r6-skl-');
  const outside = await tempDir(t, 'chalc-r6-skl-out-');
  await writeFiles(outside, { 'fuera/SKILL.md': '---\nname: fuera\ndescription: secreto\n---\nx\n' });
  await mkdir(join(root, '.claude', 'skills'), { recursive: true });
  await symlink(join(outside, 'fuera'), join(root, '.claude', 'skills', 'fuera'));
  const built = await buildEquipped(root, { targetName: 'claude', skills: ['fuera'] });
  assert.equal(built.items.some((item) => item.id === 'fuera'), false, 'buildEquipped no registra la skill enlazada fuera');
  const expected = await expectedForOtherTargets(root, { targetName: 'claude', skills: ['fuera'], catalogDir: CATALOG_DIR });
  assert.equal(expected.some((item) => item.kind === 'skill' && item.id === 'fuera'), false, 'expectedForOtherTargets no la registra');
});

test('R2n: control — una skill enlazada DENTRO del proyecto sí se registra', POSIX_ONLY, async (t) => {
  const root = await tempDir(t, 'chalc-r6-skl-in-');
  await writeFiles(root, { '.agents/skills/dentro/SKILL.md': '---\nname: dentro\ndescription: d\n---\nx\n' });
  await mkdir(join(root, '.claude', 'skills'), { recursive: true });
  await symlink(join('..', '..', '.agents', 'skills', 'dentro'), join(root, '.claude', 'skills', 'dentro'));
  const built = await buildEquipped(root, { targetName: 'claude', skills: ['dentro'] });
  assert.ok(built.items.some((item) => item.kind === 'skill' && item.id === 'dentro'));
});

async function scoreProject(t, prefix) {
  const root = await equippedProject(t, prefix);
  await mkdir(join(root, 'work'), { recursive: true });
  return root;
}

test('R10b: control — score escribe results.jsonl dentro del proyecto', async (t) => {
  const root = await scoreProject(t, 'chalc-r6-score-ok-');
  const r = await runCli(root, 'score', 'botones-juntos', '--dir', 'work');
  assert.equal(r.code, 0, r.text);
  const saved = readFileSync(join(root, '.chalc', 'evals-out', 'results.jsonl'), 'utf8');
  assert.equal(JSON.parse(saved.trim().split('\n').pop()).case, 'botones-juntos');
});

test('R10b: score no escribe a través de results.jsonl enlazado fuera', POSIX_ONLY, async (t) => {
  const root = await scoreProject(t, 'chalc-r6-score-file-');
  const outside = await tempDir(t, 'chalc-r6-score-file-out-');
  const victim = join(outside, 'victim.conf');
  await writeFile(victim, 'ORIGINAL\n');
  await mkdir(join(root, '.chalc', 'evals-out'), { recursive: true });
  await symlink(victim, join(root, '.chalc', 'evals-out', 'results.jsonl'));
  const r = await runCli(root, 'score', 'botones-juntos', '--dir', 'work');
  assert.notEqual(r.code, 0, 'sale con error');
  assert.ok(r.text.includes('results.jsonl'), `avisa: ${r.text}`);
  assert.equal(await readFile(victim, 'utf8'), 'ORIGINAL\n', 'el archivo de fuera queda intacto');
});

test('R10b: score no escribe dentro de una carpeta evals-out enlazada fuera', POSIX_ONLY, async (t) => {
  const root = await scoreProject(t, 'chalc-r6-score-dir-');
  const outside = await tempDir(t, 'chalc-r6-score-dir-out-');
  await symlink(outside, join(root, '.chalc', 'evals-out'));
  const r = await runCli(root, 'score', 'botones-juntos', '--dir', 'work');
  assert.notEqual(r.code, 0, 'sale con error');
  assert.equal(existsSync(join(outside, 'results.jsonl')), false, 'no crea nada fuera');
});
