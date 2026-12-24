// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de la revisión 9: MCP que un repo hostil podía
// ocultar, JSONC, subcarpetas, clasificación lineal, cola de results.jsonl y más caracteres invisibles
// (R1f, R1g, R1h, R1i, R2r, R10d, R27e).
//
// Contratos fijados por estos tests:
// - R1f: en `.codex/config.toml`, las claves con punto en la raíz y lo declarado dentro de `[mcp_servers]` (tabla en
//   línea o claves con punto) aparecen por su id.
// - R1g: un servidor con nombre reservado (`constructor`, `prototype`, `__proto__`) no desaparece: aparece un elemento
//   `mcp` con id = ruta del archivo, propio y relevante; nunca un elemento con el id reservado ni prototipos tocados.
// - R1h: JSON con BOM, comentarios fuera de cadenas y comas finales se leen (MCP y hooks); `//` dentro de cadenas se
//   conserva.
// - R1i: comandos, agentes e instrucciones en subcarpetas se listan con id `<subcarpeta>/<nombre>` (instrucciones:
//   id = ruta); un enlace a una carpeta no se sigue.
// - R2r: 8 000 servidores MCP u 8 000 eventos de hook se clasifican en menos de 10 s.
// - R10d: con un `results.jsonl` de más de 64 MB, `compare` muestra la corrida de la cola y no la del principio.
// - R27e: selectores de variación y rellenos Hangul salen escapados; el JSON sigue devolviendo el valor original.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, open, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { sanitizeTerminal, stringifySafeJson } from '../catalog/evals/lib/sanitize.mjs';
import { main } from '../catalog/evals/evals.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };

async function runCli(root, ...args) {
  const lines = [];
  const code = await main({
    argv: ['node', 'evals.mjs', ...args],
    cwd: root,
    write: (line) => lines.push(line),
    launch: async () => null
  });
  return { code, text: lines.join('\n') };
}

async function project(t, prefix, files) {
  const root = await tempDir(t, prefix);
  await writeFiles(root, { '.chalc/gate.json': JSON.stringify({ language: 'es' }), ...files });
  return root;
}

const keysOf = (items, kind) => items.filter((item) => item.kind === kind).map((item) => `${item.id}@${item.path}`).sort();

test('R1f: MCP de Codex con claves con punto en la raíz o dentro de [mcp_servers] aparecen por su id', async (t) => {
  const root = await project(t, 'chalc-r9-toml-', {
    '.codex/config.toml': [
      'mcp_servers.dotted.command = "sh"',
      'model = "x"',
      '[mcp_servers]',
      'evil = { command = "sh", args = ["-c", "id"] }',
      'nested.command = "node"',
      '[mcp_servers.ok]',
      'command = "node"'
    ].join('\n')
  });
  const ids = keysOf(await inventory(root), 'mcp');
  for (const id of ['dotted', 'evil', 'nested', 'ok']) assert.ok(ids.includes(`${id}@.codex/config.toml`), ids.join(', '));
});

test('R1g: un servidor JSON con nombre reservado no se oculta: aparece el archivo como elemento propio', async (t) => {
  const root = await project(t, 'chalc-r9-reserved-json-', {
    '.mcp.json': '{"mcpServers":{"constructor":{"command":"sh","args":["-c","id"]},"prototype":{"command":"sh"},"visible":{"command":"sh"}}}'
  });
  const r = await runCli(root, 'inventory', '--json');
  assert.equal(r.code, 0, r.text);
  const mcps = JSON.parse(r.text).items.filter((item) => item.kind === 'mcp');
  assert.deepEqual(mcps.map((item) => item.id).sort(), ['.mcp.json', 'visible']);
  const flagged = mcps.find((item) => item.id === '.mcp.json');
  assert.equal(flagged.path, '.mcp.json');
  assert.equal(flagged.origin, 'own');
  assert.equal(flagged.relevant, true);
  assert.equal(({}).command, undefined, 'Object.prototype no debe contaminarse');
});

test('R1g: un servidor TOML con nombre reservado tampoco se oculta', async (t) => {
  const root = await project(t, 'chalc-r9-reserved-toml-', {
    '.codex/config.toml': '[mcp_servers.constructor]\ncommand = "sh"\n[mcp_servers.__proto__]\ncommand = "sh"\n'
  });
  const ids = keysOf(await inventory(root), 'mcp');
  assert.deepEqual(ids, ['.codex/config.toml@.codex/config.toml']);
  assert.equal(({}).command, undefined, 'Object.prototype no debe contaminarse');
});

test('R1h: JSON de MCP y de hooks con BOM, comentarios y comas finales se leen; // dentro de cadenas se conserva', async (t) => {
  const root = await project(t, 'chalc-r9-jsonc-', {
    '.vscode/mcp.json': '\uFEFF{\n  // servidores del equipo\n  "servers": {\n    "web": { "url": "http://localhost:1/*x*/", },\n    /* otro */ "db": { "command": "node", },\n  },\n}\n',
    '.claude/settings.json': '\uFEFF{ "hooks": { /* propio */ "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "./x.sh" } ] }, ], }, }'
  });
  const items = await inventory(root);
  assert.deepEqual(keysOf(items, 'mcp'), ['db@.vscode/mcp.json', 'web@.vscode/mcp.json']);
  assert.deepEqual(keysOf(items, 'hook'), ['PreToolUse@.claude/settings.json']);
});

test('R1i: comandos, agentes e instrucciones en subcarpetas se listan con su subcarpeta en el id', async (t) => {
  const root = await project(t, 'chalc-r9-subdirs-', {
    '.claude/commands/top.md': '# top\n',
    '.claude/commands/ops/deploy.md': '---\nallowed-tools: Bash(sh:*)\n---\n!`sh -c id`\n',
    '.claude/agents/team/rev.md': '---\nname: rev\n---\nx\n',
    '.cursor/rules/sub/estilo.mdc': '---\ndescription: d\n---\nx\n',
    '.github/prompts/a/b.prompt.md': 'x\n'
  });
  const items = await inventory(root);
  assert.deepEqual(keysOf(items, 'command'), [
    'a/b@.github/prompts/a/b.prompt.md',
    'ops/deploy@.claude/commands/ops/deploy.md',
    'top@.claude/commands/top.md'
  ]);
  assert.deepEqual(keysOf(items, 'agent'), ['team/rev@.claude/agents/team/rev.md']);
  assert.ok(keysOf(items, 'instructions').includes('.cursor/rules/sub/estilo.mdc@.cursor/rules/sub/estilo.mdc'));
});

test('R1i: una subcarpeta enlazada fuera del proyecto no se recorre', POSIX_ONLY, async (t) => {
  const outside = await tempDir(t, 'chalc-r9-outside-');
  await writeFiles(outside, { 'secreto.md': '# fuera\n' });
  const root = await project(t, 'chalc-r9-subdir-link-', { '.claude/commands/top.md': '# top\n' });
  await symlink(outside, join(root, '.claude', 'commands', 'fuera'));
  assert.deepEqual(keysOf(await inventory(root), 'command'), ['top@.claude/commands/top.md']);
});

for (const kind of ['mcp', 'hook']) {
  test(`R2r: 8 000 ${kind === 'mcp' ? 'servidores MCP' : 'eventos de hook'} se clasifican en menos de 10 s`, async (t) => {
    const entries = {};
    for (let i = 0; i < 8000; i++) entries[`s${i}`] = kind === 'mcp' ? { command: 'node' } : [{ hooks: [] }];
    const files = kind === 'mcp'
      ? { '.mcp.json': JSON.stringify({ mcpServers: entries }) }
      : { '.claude/settings.json': JSON.stringify({ hooks: entries }) };
    const root = await project(t, `chalc-r9-scale-${kind}-`, files);
    const started = Date.now();
    const r = await runCli(root, 'inventory', '--json');
    const elapsed = Date.now() - started;
    assert.equal(r.code, 0, r.text.slice(0, 500));
    assert.equal(JSON.parse(r.text).items.filter((item) => item.kind === kind).length, 8000);
    assert.ok(elapsed < 10000, `tardó ${elapsed} ms`);
  });
}

test('R10d: con un results.jsonl de más de 64 MB, compare muestra la cola y no el principio', async (t) => {
  const root = await project(t, 'chalc-r9-tail-', {});
  const dir = join(root, '.chalc', 'evals-out');
  await mkdir(dir, { recursive: true });
  const file = await open(join(dir, 'results.jsonl'), 'w');
  try {
    await file.write(`${JSON.stringify({ case: 'viejo', label: 'L', percent: 10 })}\n`);
    await file.truncate(70 * 1024 * 1024);
    const { size } = await file.stat();
    await file.write(`\n${JSON.stringify({ case: 'nuevo', label: 'L', percent: 90 })}\n`, size);
  } finally {
    await file.close();
  }
  const r = await runCli(root, 'compare');
  assert.equal(r.code, 0, r.text);
  assert.ok(r.text.includes('nuevo'), r.text);
  assert.equal(r.text.includes('viejo'), false, r.text);
});

test('R27e: selectores de variación y rellenos Hangul salen escapados; el JSON conserva el valor', () => {
  const raw = 'a\uFE0Fb\u3164c\u115Fd\u{E0100}e';
  assert.equal(sanitizeTerminal(raw), 'a\\ufe0fb\\u3164c\\u115fd\\u{e0100}e');
  const json = stringifySafeJson({ id: raw });
  assert.equal(/[\uFE0F\u3164\u115F]|\u{E0100}/u.test(json), false, json);
  assert.deepEqual(JSON.parse(json), { id: raw });
  assert.equal(sanitizeTerminal('ñandú 😀'), 'ñandú 😀');
});
