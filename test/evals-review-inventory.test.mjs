// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de los hallazgos de revisión
// sobre inventario, ciclos de enlaces simbólicos y TOML no entendido (R1, R2, R2e).
//
// Contratos fijados por estos tests:
// - R2e (ciclos de enlaces simbólicos):
//   * `treeDigest(dir)` e `inventory(root)` + `classify(...)` terminan sin colgarse cuando una carpeta
//     de skill contiene enlaces simbólicos en ciclo (`a -> .`, `b -> .`), devolviendo una huella sha256
//     determinista y estable.
// - R1 (ubicaciones ampliadas):
//   * `.claude/commands/*.md` → `kind: 'command'`, `id`: nombre sin `.md`, `assistants: ['claude']`.
//   * `.cursor/rules/*.mdc` → `kind: 'instructions'`, `id: path`, `assistants: ['cursor']`.
//   * `GEMINI.md` → `kind: 'instructions'`, `id: 'GEMINI.md'`, `assistants: ['antigravity']`.
//     Nota de verificación (grep en `lib/`, `targets/`, `catalog/`): ningún target actual escribe
//     `GEMINI.md`; `targets/antigravity.mjs` solo lo declara en `legacyFiles` para retirar el bloque
//     `<!-- chalc:start -->…<!-- chalc:end -->` del target `gemini` retirado. Por ello el caso genérico
//     de `GEMINI.md` es contener únicamente ese bloque HTML (`instructions-managed`).
//   * Hooks de `.claude/settings.local.json` → `kind: 'hook'`, `assistants: ['claude']`; si el mismo
//     evento existe en `.claude/settings.json` y `.claude/settings.local.json`, produce un único item
//     con `path: '.claude/settings.json'`.
// - R2 (TOML no entendido en `.codex/config.toml`):
//   * En `[mcp_servers.<id>]`, las construcciones que el lector mínimo no parseaba como escalares simples
//     (tablas en línea como `env = { A = "1" }` y arrays multilínea como `args = [\n...\n]`) no pueden
//     ignorarse en silencio: cambiar su valor debe cambiar la huella del servidor (`configDigest`) y hacer
//     que `classify` lo marque como `catalog-modified`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { START, END } from '../lib/targetkit/formats.mjs';
import { configDigest, treeDigest } from '../catalog/evals/lib/digest.mjs';
import { inventory, readMcpServersFromFile } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SHA256_RE = /^[0-9a-f]{64}$/;

// Ejecuta un script Node temporal con límite propio de tiempo y limpia el temporizador en `finally` (regla 5).
// Se corre en proceso hijo para que, en fase Red, un bucle exponencial sobre symlinks no deje el proceso de
// `node --test` colgado indefinidamente tras fallar por tiempo límite.
async function runScriptWithTimeout(scriptPath, args, timeoutMs = 4000) {
  let timer;
  const child = spawn(process.execPath, [scriptPath, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
  child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });

  try {
    return await new Promise((resolvePromise, rejectPromise) => {
      let settled = false;
      const done = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };
      timer = setTimeout(() => {
        child.kill('SIGKILL');
        done(rejectPromise, new Error(`tiempo límite excedido (${timeoutMs} ms): posible ciclo infinito en enlaces simbólicos`));
      }, timeoutMs);
      child.once('error', (err) => done(rejectPromise, err));
      child.once('close', (code) => done(resolvePromise, { code, stdout, stderr }));
    });
  } finally {
    clearTimeout(timer);
  }
}

test('R2e: carpeta de skill con enlaces simbólicos en ciclo (a -> ., b -> .) termina en treeDigest e inventory+classify con resultado estable', { skip: process.platform === 'win32' }, async (t) => {
  const root = await tempDir(t, 'chalc-044-rev-cycle-');
  const cleanDir = await tempDir(t, 'chalc-044-rev-cycle-clean-');
  const scriptDir = await tempDir(t, 'chalc-044-rev-cycle-probe-');

  const skillContent = '---\nname: Ciclo\ndescription: Skill con enlaces en ciclo\n---\n# Ciclo\n';
  await writeFiles(root, { '.claude/skills/ciclo/SKILL.md': skillContent });
  await writeFiles(cleanDir, { 'SKILL.md': skillContent });

  const skillDir = join(root, '.claude', 'skills', 'ciclo');
  await symlink('.', join(skillDir, 'a'));
  await symlink('.', join(skillDir, 'b'));

  // Script temporal (regla 3) que importa los módulos por URL (regla 2).
  const probeScript = join(scriptDir, 'probe-cycle.mjs');
  await writeFile(probeScript, [
    'const [digestUrl, invUrl, relUrl, rootDir, cyclicSkillDir] = process.argv.slice(2);',
    'const { treeDigest } = await import(digestUrl);',
    'const { inventory } = await import(invUrl);',
    'const { classify } = await import(relUrl);',
    'const first = await treeDigest(cyclicSkillDir);',
    'const second = await treeDigest(cyclicSkillDir);',
    'const items = await inventory(rootDir);',
    'const equipped = { version: 1, items: [{ kind: "skill", id: "ciclo", path: ".claude/skills/ciclo", digest: first }] };',
    'const classified = await classify(items, { root: rootDir, equipped });',
    'process.stdout.write(JSON.stringify({ first, second, classified }));'
  ].join('\n'), 'utf8');

  const result = await runScriptWithTimeout(
    probeScript,
    [
      pathToFileURL(join(ROOT, 'catalog', 'evals', 'lib', 'digest.mjs')).href,
      pathToFileURL(join(ROOT, 'catalog', 'evals', 'lib', 'inventory.mjs')).href,
      pathToFileURL(join(ROOT, 'catalog', 'evals', 'lib', 'relevance.mjs')).href,
      root,
      skillDir
    ],
    4000
  );

  assert.equal(result.code, 0, result.stderr || 'el script de ciclo debe salir con código 0');
  const { first, second, classified } = JSON.parse(result.stdout);

  assert.match(first, SHA256_RE, 'treeDigest debe devolver un sha256 válido');
  assert.equal(second, first, 'treeDigest debe dar un resultado estable entre llamadas');
  assert.equal(first, await treeDigest(cleanDir), 'los enlaces en ciclo no deben alterar la huella del contenido real');

  const ciclo = classified.find((entry) => entry.kind === 'skill' && entry.id === 'ciclo');
  assert.ok(ciclo, 'inventory + classify debe incluir la skill con ciclo');
  assert.deepEqual([ciclo.origin, ciclo.relevant], ['catalog-generic', false]);
});

test('R1: escanea .claude/commands/*.md, .cursor/rules/*.mdc, GEMINI.md y hooks de .claude/settings.local.json', async (t) => {
  const root = await tempDir(t, 'chalc-044-rev-r1-locs-');
  await writeFiles(root, {
    '.claude/commands/desplegar.md': '---\nname: Desplegar\ndescription: Publica una versión\n---\n# Desplegar\n',
    '.claude/commands/simple.md': '# Comando sin frontmatter\n',
    '.claude/commands/notas.txt': 'ignorar\n',
    '.cursor/rules/estilo.mdc': '---\ndescription: Convenciones de estilo\nalwaysApply: true\n---\nUsa ESM.\n',
    '.cursor/rules/ignorar.md': '# No es .mdc\n',
    'GEMINI.md': '# Instrucciones propias de Antigravity\n',
    '.claude/settings.json': JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo global' }] }]
      }
    }),
    '.claude/settings.local.json': JSON.stringify({
      hooks: {
        // Mismo evento que settings.json: debe quedar un solo item con path `.claude/settings.json`.
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo local' }] }],
        PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'echo post' }] }],
        Vacio: []
      }
    })
  });
  // Regla Windows 6: directorios con extensión válida deben ignorarse.
  await mkdir(join(root, '.claude', 'commands', 'carpeta.md'), { recursive: true });
  await mkdir(join(root, '.cursor', 'rules', 'carpeta.mdc'), { recursive: true });

  const items = await inventory(root);
  const byKey = Object.fromEntries(items.map((entry) => [`${entry.kind}:${entry.id}`, entry]));

  assert.deepEqual(
    items.map((entry) => `${entry.kind}:${entry.id}`),
    [
      'command:desplegar',
      'command:simple',
      'hook:PostToolUse',
      'hook:PreToolUse',
      'instructions:.cursor/rules/estilo.mdc',
      'instructions:GEMINI.md'
    ]
  );

  // `.claude/commands/*.md`
  assert.equal(byKey['command:desplegar'].name, 'Desplegar');
  assert.equal(byKey['command:desplegar'].description, 'Publica una versión');
  assert.equal(byKey['command:desplegar'].path, '.claude/commands/desplegar.md');
  assert.deepEqual(byKey['command:desplegar'].assistants, ['claude']);

  assert.equal(byKey['command:simple'].name, 'simple');
  assert.equal(byKey['command:simple'].path, '.claude/commands/simple.md');
  assert.deepEqual(byKey['command:simple'].assistants, ['claude']);

  // `.cursor/rules/*.mdc`
  assert.equal(byKey['instructions:.cursor/rules/estilo.mdc'].path, '.cursor/rules/estilo.mdc');
  assert.deepEqual(byKey['instructions:.cursor/rules/estilo.mdc'].assistants, ['cursor']);

  // `GEMINI.md`
  assert.equal(byKey['instructions:GEMINI.md'].path, 'GEMINI.md');
  assert.deepEqual(byKey['instructions:GEMINI.md'].assistants, ['antigravity']);

  // Hooks de `.claude/settings.json` + `.claude/settings.local.json`
  assert.equal(items.filter((entry) => entry.kind === 'hook' && entry.id === 'PreToolUse').length, 1);
  assert.equal(byKey['hook:PreToolUse'].path, '.claude/settings.json');
  assert.deepEqual(byKey['hook:PreToolUse'].assistants, ['claude']);

  assert.equal(byKey['hook:PostToolUse'].path, '.claude/settings.local.json');
  assert.deepEqual(byKey['hook:PostToolUse'].assistants, ['claude']);

  // JSON corrupto en settings.local.json o directorio llamado GEMINI.md no deben romper el inventario.
  const brokenRoot = await tempDir(t, 'chalc-044-rev-r1-broken-');
  await writeFiles(brokenRoot, { '.claude/settings.local.json': '{ roto' });
  await mkdir(join(brokenRoot, 'GEMINI.md'), { recursive: true });
  assert.deepEqual(await inventory(brokenRoot), []);
});

test('R1, R2: GEMINI.md con solo bloque gestionado de chalc es catalog-generic; con texto propio es own', async (t) => {
  const managedOnly = `${START}\n## Chalc\n- clean-code\n${END}\n`;
  const withOwn = `# Reglas del equipo\n\n${managedOnly}`;

  for (const content of [managedOnly, flipEol(managedOnly)]) {
    const dir = await tempDir(t, 'chalc-044-rev-gemini-gen-');
    await writeFiles(dir, { 'GEMINI.md': content });
    const items = await inventory(dir);
    assert.equal(items.length, 1, 'GEMINI.md debe aparecer en el inventario');
    assert.deepEqual(items[0].assistants, ['antigravity']);
    const [res] = await classify(items, { root: dir, equipped: { version: 1, items: [] } });
    assert.deepEqual([res.origin, res.relevant, res.reason], ['catalog-generic', false, 'instructions-managed']);
  }

  const ownDir = await tempDir(t, 'chalc-044-rev-gemini-own-');
  await writeFiles(ownDir, { 'GEMINI.md': flipEol(withOwn) });
  const [ownRes] = await classify(await inventory(ownDir), { root: ownDir, equipped: { version: 1, items: [] } });
  assert.deepEqual([ownRes.origin, ownRes.relevant, ownRes.reason], ['own', true, 'instructions-own']);
});

test('R2: TOML con tabla en línea (`env = { A = "1" }`) o `args` multilínea cambia la huella del servidor al modificarse', async (t) => {
  const digestOfToml = async (content, prefix) => {
    const dir = await tempDir(t, prefix);
    await writeFiles(dir, { '.codex/config.toml': content });
    const servers = await readMcpServersFromFile(dir, '.codex/config.toml');
    assert.ok(Object.hasOwn(servers, 'x'), 'el servidor x debe leerse del TOML');
    return { dir, digest: configDigest(servers.x) };
  };

  // Caso 1: tabla en línea `env = { A = "1" }` vs `env = { A = "2" }`.
  const inlineV1 = '[mcp_servers.x]\ncommand = "node"\nenv = { A = "1" }\n';
  const inlineV2 = '[mcp_servers.x]\ncommand = "node"\nenv = { A = "2" }\n';
  const rInline1 = await digestOfToml(inlineV1, 'chalc-044-rev-toml-in1-');
  const rInline1Crlf = await digestOfToml(flipEol(inlineV1), 'chalc-044-rev-toml-in1-crlf-');
  const rInline2 = await digestOfToml(inlineV2, 'chalc-044-rev-toml-in2-');

  assert.equal(rInline1Crlf.digest, rInline1.digest, 'CRLF y LF del mismo TOML deben dar la misma huella');
  assert.notEqual(
    rInline2.digest,
    rInline1.digest,
    'cambiar un valor dentro de `env = { A = "1" }` en línea debe cambiar la huella del servidor'
  );

  // Clasificar contra la huella original detecta la edición como catalog-modified.
  const [inlineClassified] = await classify(await inventory(rInline2.dir), {
    root: rInline2.dir,
    equipped: { version: 1, items: [{ kind: 'mcp', id: 'x', path: '.codex/config.toml', digest: rInline1.digest }] }
  });
  assert.deepEqual([inlineClassified.origin, inlineClassified.relevant], ['catalog-modified', true]);

  // Caso 2: array `args` multilínea.
  const multiV1 = [
    '[mcp_servers.x]',
    'command = "npx"',
    'args = [',
    '  "-y",',
    '  "mi-mcp@1.0.0"',
    ']',
    ''
  ].join('\n');
  const multiV2 = [
    '[mcp_servers.x]',
    'command = "npx"',
    'args = [',
    '  "-y",',
    '  "mi-mcp@2.0.0"',
    ']',
    ''
  ].join('\n');
  const rMulti1 = await digestOfToml(multiV1, 'chalc-044-rev-toml-ml1-');
  const rMulti1Crlf = await digestOfToml(flipEol(multiV1), 'chalc-044-rev-toml-ml1-crlf-');
  const rMulti2 = await digestOfToml(multiV2, 'chalc-044-rev-toml-ml2-');

  assert.equal(rMulti1Crlf.digest, rMulti1.digest, 'CRLF y LF de args multilínea deben dar la misma huella');
  assert.notEqual(
    rMulti2.digest,
    rMulti1.digest,
    'cambiar un elemento dentro de `args` multilínea debe cambiar la huella del servidor'
  );

  const [multiClassified] = await classify(await inventory(rMulti2.dir), {
    root: rMulti2.dir,
    equipped: { version: 1, items: [{ kind: 'mcp', id: 'x', path: '.codex/config.toml', digest: rMulti1.digest }] }
  });
  assert.deepEqual([multiClassified.origin, multiClassified.relevant], ['catalog-modified', true]);
});
