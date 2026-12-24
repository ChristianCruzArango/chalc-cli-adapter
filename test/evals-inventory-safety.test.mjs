// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de seguridad del inventario,
// saneamiento de salida en terminal y atribución de ubicaciones compartidas (R1b, R27b, R1c).
//
// Contratos fijados por estos tests:
// - R1b (no leer enlaces simbólicos que apunten fuera del proyecto; `skip` en win32 por regla 7):
//   * Enlaces simbólicos que apunten fuera de `root` —skill (`.claude/skills/<id>` → carpeta externa
//     con `SKILL.md`), `.mcp.json`, `.codex/config.toml`, `.claude/settings.json`, `CLAUDE.md`,
//     `.claude/agents/<id>.md`, `.cursor/commands/<id>.md`— se ignoran por completo: no aparecen en
//     `inventory(root)` ni en `inventory --json`, y ni `--json` ni el texto contienen ningún testigo
//     del contenido externo.
//   * Control: los enlaces simbólicos cuyo destino real queda DENTRO del proyecto (caso real:
//     `.claude/skills/x -> ../../.agents/skills/x`, o `.claude/skills -> ../.agents/skills`) siguen
//     escaneándose y clasificándose con normalidad.
// - R27b (caracteres de control escapados en la terminal):
//   * Ante nombres/ids/rutas del repo con caracteres de control (carpeta de skill
//     `x\x1b]0;T\x07\x1b[2J` en POSIX y clave MCP `m\x1b[31mR` en todas las plataformas), la salida
//     de texto de `evals.mjs inventory` (en relevantes y en no relevantes) NO contiene bytes de
//     control raw (`\x1b`, `\x07` ni ningún otro C0/C1 salvo `\n`) y muestra la forma escapada
//     (`\x1b`).
//   * `evals.mjs inventory --json` sigue devolviendo JSON válido con los `id` reales sin alterar.
// - R1c (atribución fiel de ubicaciones compartidas según `equipped.json`):
//   * Con `claude` + `codex` equipados, `chalc-live` (presente en `.claude/skills` y
//     `.agents/skills`) lleva `codex` en `assistants` (`['claude', 'codex']`) y NO `antigravity`.
//   * Con solo `codex` equipado, `chalc-live` en `.agents/skills/chalc-live/SKILL.md` lleva
//     `assistants: ['codex']` (nunca `antigravity`).
//   * Control: con `antigravity` equipado (solo o junto con `codex`), `chalc-live` en
//     `.agents/skills/chalc-live/SKILL.md` sí incluye `antigravity`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { main } from '../catalog/evals/evals.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
// eslint-disable-next-line no-control-regex
const RAW_CONTROL_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/;

const NEXT_PACKAGE_JSON = JSON.stringify({
  name: 'inventory-safety-proj',
  dependencies: { next: '^15.0.0' },
  scripts: { test: 'jest' },
  devDependencies: { jest: '^29.0.0' }
}, null, 2);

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

test('R1b: enlaces simbólicos que apuntan fuera del proyecto se ignoran sin filtrar testigos; enlaces internos (caso real) siguen funcionando', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-r1b-');
  const outside = join(sandbox, 'outside');
  const proj = join(sandbox, 'proj');

  const witnesses = [
    'SECRET-SKILL-NAME-OUTSIDE',
    'SECRET-SKILL-DESC-OUTSIDE',
    'SECRET-OUTSIDE-MCP',
    'SECRET-OUTSIDE-TOML-MCP',
    'SecretOutsideHook',
    'SECRET-OUTSIDE-INSTRUCTIONS',
    'SECRET-OUTSIDE-AGENT-NAME',
    'SECRET-OUTSIDE-CMD-DESC',
    'outside-skill',
    'outside-agent',
    'outside-cmd'
  ];

  await writeFiles(outside, {
    'secretskill/SKILL.md': [
      '---',
      'name: SECRET-SKILL-NAME-OUTSIDE',
      'description: SECRET-SKILL-DESC-OUTSIDE',
      '---',
      '# Secreto fuera del proyecto'
    ].join('\n'),
    'mcp.json': JSON.stringify({
      mcpServers: { 'SECRET-OUTSIDE-MCP': { command: 'node', args: ['secret.js'] } }
    }),
    'config.toml': '[mcp_servers.SECRET-OUTSIDE-TOML-MCP]\ncommand = "node"\nargs = ["secret.js"]\n',
    'settings.json': JSON.stringify({
      hooks: {
        SecretOutsideHook: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo secret' }] }]
      }
    }),
    'CLAUDE.md': '# SECRET-OUTSIDE-INSTRUCTIONS\n',
    'agent.md': '---\nname: SECRET-OUTSIDE-AGENT-NAME\ndescription: fuera\n---\n# Agente externo\n',
    'cmd.md': '---\ndescription: SECRET-OUTSIDE-CMD-DESC\n---\n# Comando externo\n'
  });

  // Proyecto con el caso real dentro del proyecto: `.claude/skills/x -> ../../.agents/skills/x`.
  await writeFiles(proj, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.agents/skills/x/SKILL.md': [
      '---',
      'name: Ejemplo Interna',
      'description: Enlace simbólico dentro del proyecto',
      '---',
      '# Skill interna'
    ].join('\n')
  });

  await mkdir(join(proj, '.claude', 'skills'), { recursive: true });
  await mkdir(join(proj, '.claude', 'agents'), { recursive: true });
  await mkdir(join(proj, '.cursor', 'commands'), { recursive: true });
  await mkdir(join(proj, '.codex'), { recursive: true });

  // Control interno (caso real).
  await symlink('../../.agents/skills/x', join(proj, '.claude', 'skills', 'x'));

  // Enlaces simbólicos que apuntan FUERA del proyecto.
  await symlink(join(outside, 'secretskill'), join(proj, '.claude', 'skills', 'outside-skill'));
  await symlink(join(outside, 'mcp.json'), join(proj, '.mcp.json'));
  await symlink(join(outside, 'config.toml'), join(proj, '.codex', 'config.toml'));
  await symlink(join(outside, 'settings.json'), join(proj, '.claude', 'settings.json'));
  await symlink(join(outside, 'CLAUDE.md'), join(proj, 'CLAUDE.md'));
  await symlink(join(outside, 'agent.md'), join(proj, '.claude', 'agents', 'outside-agent.md'));
  await symlink(join(outside, 'cmd.md'), join(proj, '.cursor', 'commands', 'outside-cmd.md'));

  // 1) `inventory(proj)` solo debe contener la skill interna `x` y ninguno de los elementos enlazados fuera.
  const rawItems = await inventory(proj);
  assert.deepEqual(
    rawItems.map((item) => `${item.kind}:${item.id}`),
    ['skill:x'],
    `solo debe aparecer la skill interna x; recibido: ${JSON.stringify(rawItems.map((i) => `${i.kind}:${i.id}`))}`
  );
  assert.equal(rawItems[0].name, 'Ejemplo Interna');
  assert.equal(rawItems[0].description, 'Enlace simbólico dentro del proyecto');
  assert.equal(rawItems[0].path, '.claude/skills/x/SKILL.md');
  assert.deepEqual(rawItems[0].assistants, ['antigravity', 'claude']);

  // 2) `inventory --json`: sin testigos de fuera y con el control interno intacto.
  const jsonOut = await runCli(proj, 'inventory', '--json');
  assert.equal(jsonOut.code, 0, jsonOut.text);
  for (const witness of witnesses) {
    assert.equal(jsonOut.text.includes(witness), false, `inventory --json no debe filtrar el testigo ${witness}`);
  }
  assert.equal(jsonOut.text.includes('CLAUDE.md'), false, 'CLAUDE.md enlazado fuera no debe aparecer en --json');
  const parsed = JSON.parse(jsonOut.text);
  assert.deepEqual(parsed.items.map((item) => `${item.kind}:${item.id}`), ['skill:x']);
  assert.deepEqual([parsed.items[0].origin, parsed.items[0].relevant], ['own', true]);

  // 3) `inventory` (texto): sin testigos de fuera ni elementos enlazados fuera, pero mostrando `x`.
  const textOut = await runCli(proj, 'inventory');
  assert.equal(textOut.code, 0, textOut.text);
  for (const witness of witnesses) {
    assert.equal(textOut.text.includes(witness), false, `inventory (texto) no debe filtrar el testigo ${witness}`);
  }
  assert.equal(textOut.text.includes('CLAUDE.md'), false, 'CLAUDE.md enlazado fuera no debe aparecer en texto');
  assert.ok(textOut.text.includes('x (.claude/skills/x/SKILL.md)'), textOut.text);

  // 4) Control adicional: carpeta completa `.claude/skills -> ../.agents/skills` DENTRO del proyecto sigue funcionando.
  const folderLinkProj = join(sandbox, 'proj-folder-link');
  await writeFiles(folderLinkProj, {
    '.agents/skills/interna/SKILL.md': '---\nname: Interna\ndescription: Carpeta enlazada dentro\n---\n# Interna\n'
  });
  await mkdir(join(folderLinkProj, '.claude'), { recursive: true });
  await symlink('../.agents/skills', join(folderLinkProj, '.claude', 'skills'));
  const folderItems = await inventory(folderLinkProj);
  assert.deepEqual(folderItems.map((item) => `${item.kind}:${item.id}`), ['skill:interna']);
  assert.deepEqual(folderItems[0].assistants, ['antigravity', 'claude']);
});

test('R27b: caracteres de control en carpeta de skill y clave MCP salen escapados en la salida de texto de inventory y reales en --json', POSIX_ONLY, async (t) => {
  const root = await tempDir(t, 'chalc-044-r27b-posix-');
  const evilSkillId = 'x\x1b]0;T\x07\x1b[2J';
  const evilMcpId = 'm\x1b[31mR';
  const excludedMcpId = 'g\x1b[32mG';

  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.mcp.json': JSON.stringify({
      mcpServers: {
        [evilMcpId]: { command: 'node', args: ['mcp.js'] },
        [excludedMcpId]: { command: 'node', args: ['excluded.js'] }
      }
    }),
    'evals/relevance.json': JSON.stringify({ include: [], exclude: [`mcp:${excludedMcpId}`] })
  });
  await writeFiles(root, {
    [`.claude/skills/${evilSkillId}/SKILL.md`]: '---\nname: Evil\ndescription: Con secuencias ANSI\n---\n# Evil\n'
  });

  // 1) Salida de texto: sin bytes `\x1b` ni `\x07` (ni otros caracteres de control) y con forma escapada `\x1b`.
  const textOut = await runCli(root, 'inventory');
  assert.equal(textOut.code, 0, textOut.text);
  assert.equal(textOut.text.includes('\x1b'), false, 'la salida de texto no debe contener el byte ESC (\\x1b)');
  assert.equal(textOut.text.includes('\x07'), false, 'la salida de texto no debe contener el byte BEL (\\x07)');
  assert.equal(RAW_CONTROL_RE.test(textOut.text), false, 'la salida de texto no debe contener ningún carácter de control sin escapar');
  assert.ok(textOut.text.includes('\\x1b'), `la salida de texto debe mostrar la forma escapada \\x1b:\n${textOut.text}`);
  assert.ok(textOut.text.includes('m\\x1b[31mR'), `debe mostrar la clave MCP escapada:\n${textOut.text}`);
  assert.ok(textOut.text.includes('g\\x1b[32mG'), `debe escapar también elementos en la sección no relevante:\n${textOut.text}`);
  assert.ok(textOut.text.includes('x\\x1b]0;T') && textOut.text.includes('\\x1b[2J'), `debe mostrar la skill escapada:\n${textOut.text}`);

  // 2) `--json`: sigue siendo JSON válido con los ids reales sin escapar a doble barra.
  const jsonOut = await runCli(root, 'inventory', '--json');
  assert.equal(jsonOut.code, 0, jsonOut.text);
  const parsed = JSON.parse(jsonOut.text);
  const byKey = new Map(parsed.items.map((item) => [`${item.kind}:${item.id}`, item]));
  assert.ok(byKey.has(`skill:${evilSkillId}`), 'inventory --json debe conservar el id real de la skill');
  assert.ok(byKey.has(`mcp:${evilMcpId}`), 'inventory --json debe conservar el id real del MCP');
  assert.ok(byKey.has(`mcp:${excludedMcpId}`), 'inventory --json debe conservar el id real del MCP excluido');
});

test('R27b: clave MCP con caracteres de control (compatible con Windows) sale escapada en inventory texto y real en --json', async (t) => {
  const root = await tempDir(t, 'chalc-044-r27b-mcp-');
  const evilMcpId = 'm\x1b[31mR\x07';

  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'en' }),
    '.mcp.json': JSON.stringify({
      mcpServers: { [evilMcpId]: { command: 'node', args: ['mcp.js'] } }
    })
  });

  const textOut = await runCli(root, 'inventory');
  assert.equal(textOut.code, 0, textOut.text);
  assert.equal(textOut.text.includes('\x1b'), false, 'la salida de texto no debe contener ESC sin escapar');
  assert.equal(textOut.text.includes('\x07'), false, 'la salida de texto no debe contener BEL sin escapar');
  assert.equal(RAW_CONTROL_RE.test(textOut.text), false, 'la salida de texto no debe contener caracteres de control raw');
  assert.ok(textOut.text.includes('\\x1b'), `debe mostrar \\x1b escapado:\n${textOut.text}`);

  const jsonOut = await runCli(root, 'inventory', '--json');
  assert.equal(jsonOut.code, 0, jsonOut.text);
  const parsed = JSON.parse(jsonOut.text);
  assert.deepEqual(parsed.items.map((item) => `${item.kind}:${item.id}`), [`mcp:${evilMcpId}`]);
});

test('R1c: equipado claude + codex atribuye chalc-live de .agents/skills a codex y no a antigravity', async (t) => {
  // 1) Equipado claude + codex → chalc-live, chalc-spec y chalc-teams llevan codex (y claude), nunca antigravity.
  const dualDir = await tempDir(t, 'chalc-044-r1c-claude-codex-');
  await writeFiles(dualDir, { 'package.json': NEXT_PACKAGE_JSON });
  await equipForSpec(dualDir, 'lite', 'claude', { specLang: 'es' });
  await equipForSpec(dualDir, 'lite', 'codex', { specLang: 'es' });

  const dualItems = await inventory(dualDir);
  for (const id of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
    const cmd = dualItems.find((item) => item.kind === 'skill' && item.id === id);
    assert.ok(cmd, `debe aparecer ${id} en el inventario`);
    assert.ok(cmd.assistants.includes('codex'), `${id} debe llevar codex en assistants (recibido: ${JSON.stringify(cmd.assistants)})`);
    assert.equal(cmd.assistants.includes('antigravity'), false, `${id} NO debe llevar antigravity cuando solo se equiparon claude y codex`);
    assert.deepEqual(cmd.assistants, ['claude', 'codex']);
  }

  // 2) Equipado SOLO codex → chalc-live vive únicamente en `.agents/skills/chalc-live/SKILL.md` y lleva `['codex']`, no `antigravity`.
  const codexOnlyDir = await tempDir(t, 'chalc-044-r1c-codex-only-');
  await writeFiles(codexOnlyDir, { 'package.json': NEXT_PACKAGE_JSON });
  await equipForSpec(codexOnlyDir, 'lite', 'codex', { specLang: 'es' });

  const codexItems = await inventory(codexOnlyDir);
  const codexLive = codexItems.find((item) => item.kind === 'skill' && item.id === 'chalc-live');
  assert.ok(codexLive, 'chalc-live debe aparecer al equipar solo codex');
  assert.equal(codexLive.path, '.agents/skills/chalc-live/SKILL.md');
  assert.deepEqual(codexLive.assistants, ['codex']);

  // 3) Control: equipado antigravity (y codex + antigravity) sí atribuye antigravity a `.agents/skills/chalc-live`.
  const agDir = await tempDir(t, 'chalc-044-r1c-antigravity-');
  await writeFiles(agDir, { 'package.json': NEXT_PACKAGE_JSON });
  await equipForSpec(agDir, 'lite', 'antigravity', { specLang: 'es' });

  const agLive = (await inventory(agDir)).find((item) => item.kind === 'skill' && item.id === 'chalc-live');
  assert.ok(agLive);
  assert.equal(agLive.path, '.agents/skills/chalc-live/SKILL.md');
  assert.deepEqual(agLive.assistants, ['antigravity']);

  await equipForSpec(agDir, 'lite', 'codex', { specLang: 'es' });
  const bothLive = (await inventory(agDir)).find((item) => item.kind === 'skill' && item.id === 'chalc-live');
  assert.deepEqual(bothLive.assistants, ['antigravity', 'codex']);
});
