// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 4 — tests Red de la tercera revisión
// sobre validación de rutas con unidad y hooks de chalc (R2i).
//
// Contratos fijados por estos tests:
// - R2i (rutas con letra de unidad, UNC y absolutas en el registro `equipped.json`):
//   * El helper puro `resolveInsideRoot(root, relPath)` y `validEquippedItems(items, root)` en
//     `catalog/evals/lib/equipped.mjs` rechazan —en cualquier plataforma (macOS, Linux y Windows),
//     sin depender de la semántica local de `path`— cualquier ruta relativa con letra de unidad
//     (`D:secret.txt`, `D:.`, `C:foo`, `d:sub/x`), absoluta con unidad (`c:/x`), UNC
//     (`\\server\share\x`, `//server/share/x`) o absoluta POSIX/Windows (`/abs`, `\abs`).
//   * `readEquipped(root)` descarta esas entradas del archivo en disco conservando las válidas.
// - R2i (hooks gestionados por chalc):
//   * Solo son `managed-hook` (`origin: 'catalog-generic'`, `relevant: false`) los comandos completos
//     que chalc escribe o documenta hoy (ver `lib/guardsettings.mjs` vía `lib/guardemit.mjs` y
//     `catalog/hooks/gate-hook.md` emitido por `targets/claude.mjs`), con `/` o con `\`:
//       - `node .chalc/gate/guard.mjs`     / `node .chalc\gate\guard.mjs`
//       - `node .chalc/gate/record.mjs`    / `node .chalc\gate\record.mjs`
//       - `node .chalc/gate.mjs --fast`    / `node .chalc\gate.mjs --fast`
//       - `node .chalc/live/record.mjs`    / `node .chalc\live\record.mjs`
//   * Cualquier encadenamiento de shell (`&&`, `;`, `|`, `$(...)`), salto fuera de `.chalc/` (`..`)
//     o script desconocido dentro de `.chalc/` (p. ej. `node .chalc/mi-notificador.mjs`) sale
//     `origin: 'own'`, `relevant: true`, `reason: 'own'`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { EQUIPPED_REL, readEquipped, resolveInsideRoot, validEquippedItems } from '../catalog/evals/lib/equipped.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

const HASH_A = 'a'.repeat(64);

const REJECTED_PATHS = [
  'D:secret.txt',
  'D:.',
  'C:foo',
  'c:/x',
  '\\\\server\\share\\x',
  '/abs',
  'd:sub/archivo.md',
  '//server/share/x',
  '\\abs'
];

// Comandos exactos que chalc escribe (`lib/guardsettings.mjs` vía `lib/guardemit.mjs`) o documenta
// (`catalog/hooks/gate-hook.md`, emitido por `targets/claude.mjs`), en sus variantes con `/` y `\`.
const CHALC_HOOK_COMMANDS = [
  'node .chalc/gate/guard.mjs',
  'node .chalc\\gate\\guard.mjs',
  'node .chalc/gate/record.mjs',
  'node .chalc\\gate\\record.mjs',
  'node .chalc/gate.mjs --fast',
  'node .chalc\\gate.mjs --fast',
  'node .chalc/live/record.mjs',
  'node .chalc\\live\\record.mjs'
];

const OWN_HOOK_COMMANDS = [
  'node .chalc/gate/guard.mjs && ./scripts/p.sh',
  'node .chalc/gate/guard.mjs; x',
  'node .chalc/gate/guard.mjs | tee',
  'node .chalc/../scripts/format.mjs',
  'node .chalc/mi-notificador.mjs',
  'node .chalc/gate/guard.mjs $(x)',
  'node .chalc\\..\\scripts\\format.mjs'
];

test('R2i: resolveInsideRoot y validEquippedItems rechazan rutas con letra de unidad, UNC y absolutas en cualquier plataforma', async (t) => {
  const root = await tempDir(t, 'chalc-044-rev3-drive-');

  // Helper puro sin `root` (raíz sintética) y con `root` real: debe rechazar todas las rutas peligrosas.
  for (const badPath of REJECTED_PATHS) {
    assert.equal(
      resolveInsideRoot('', badPath),
      null,
      `resolveInsideRoot('', ${JSON.stringify(badPath)}) debe devolver null`
    );
    assert.equal(
      resolveInsideRoot(root, badPath),
      null,
      `resolveInsideRoot(root, ${JSON.stringify(badPath)}) debe devolver null`
    );
  }

  // Una ruta relativa normal dentro del proyecto sigue aceptándose.
  assert.notEqual(resolveInsideRoot('', '.claude/skills/clean-code'), null);
  assert.notEqual(resolveInsideRoot(root, '.claude/skills/clean-code'), null);

  // `validEquippedItems` descarta todas las entradas con rutas prohibidas y conserva solo las válidas.
  const validEntry = { kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: HASH_A };
  const badEntries = REJECTED_PATHS.map((badPath, idx) => ({
    kind: 'skill',
    id: `mal-${idx}`,
    path: badPath,
    digest: HASH_A
  }));

  assert.deepEqual(validEquippedItems(badEntries), []);
  assert.deepEqual(validEquippedItems(badEntries, root), []);
  assert.deepEqual(validEquippedItems([...badEntries, validEntry], root), [validEntry]);

  // También al leer `.chalc/evals/equipped.json` desde disco vía `readEquipped`.
  await writeFiles(root, {
    [EQUIPPED_REL]: JSON.stringify({ version: 1, items: [...badEntries, validEntry] }, null, 2)
  });
  const loaded = await readEquipped(root);
  assert.ok(loaded);
  assert.deepEqual(loaded.items, [validEntry]);
});

test('R2i: hooks con encadenamiento, escape de .chalc/ o scripts desconocidos salen own; solo los comandos exactos de chalc (con / y \\) son managed-hook', async (t) => {
  // 1) Comandos con encadenamiento, traversal, sustitución o script no oficial bajo `.chalc/` → `own`.
  const ownHooksObj = {};
  const ownItems = [];
  for (const [idx, command] of OWN_HOOK_COMMANDS.entries()) {
    const id = `OwnEvent${idx}`;
    ownHooksObj[id] = [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }];
    ownItems.push({ kind: 'hook', id, name: id, description: '', path: '.claude/settings.local.json', assistants: ['claude'] });
  }
  const ownSettings = JSON.stringify({ hooks: ownHooksObj });
  const ownClassified = await classify(ownItems, {
    readText: async (rel) => (rel === '.claude/settings.local.json' ? ownSettings : '')
  });

  for (const [idx, command] of OWN_HOOK_COMMANDS.entries()) {
    const res = ownClassified[idx];
    assert.deepEqual(
      [res.origin, res.relevant, res.reason],
      ['own', true, 'own'],
      `el comando de hook ${JSON.stringify(command)} debe clasificarse como own`
    );
  }

  // 2) Los comandos exactos de chalc (con `/` y con `\`) siguen siendo `managed-hook`.
  const chalcHooksObj = {};
  const chalcItems = [];
  for (const [idx, command] of CHALC_HOOK_COMMANDS.entries()) {
    const id = `ChalcEvent${idx}`;
    chalcHooksObj[id] = [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }];
    chalcItems.push({ kind: 'hook', id, name: id, description: '', path: '.claude/settings.local.json', assistants: ['claude'] });
  }
  const chalcSettings = JSON.stringify({ hooks: chalcHooksObj });
  const chalcClassified = await classify(chalcItems, {
    readText: async (rel) => (rel === '.claude/settings.local.json' ? chalcSettings : '')
  });

  for (const [idx, command] of CHALC_HOOK_COMMANDS.entries()) {
    const res = chalcClassified[idx];
    assert.deepEqual(
      [res.origin, res.relevant, res.reason],
      ['catalog-generic', false, 'managed-hook'],
      `el comando oficial de chalc ${JSON.stringify(command)} debe seguir siendo managed-hook`
    );
  }

  // 3) Flujo completo en disco (`inventory` + `classify`) mezclando eventos propios y de chalc.
  const root = await tempDir(t, 'chalc-044-rev3-hooks-');
  await writeFiles(root, {
    '.claude/settings.local.json': JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node .chalc/gate/guard.mjs && ./scripts/p.sh' }] }],
        PostToolUse: [{ hooks: [{ type: 'command', command: 'node .chalc/gate/record.mjs' }] }],
        Stop: [{ hooks: [{ type: 'command', command: 'node .chalc\\gate.mjs --fast' }] }],
        Notification: [{ hooks: [{ type: 'command', command: 'node .chalc/mi-notificador.mjs' }] }]
      }
    }, null, 2)
  });

  const classifiedDisk = await classify(await inventory(root), { root, equipped: null });
  const byId = Object.fromEntries(classifiedDisk.map((entry) => [entry.id, entry]));

  assert.deepEqual([byId.PreToolUse.origin, byId.PreToolUse.relevant, byId.PreToolUse.reason], ['own', true, 'own']);
  assert.deepEqual([byId.Notification.origin, byId.Notification.relevant, byId.Notification.reason], ['own', true, 'own']);
  assert.deepEqual([byId.PostToolUse.origin, byId.PostToolUse.relevant, byId.PostToolUse.reason], ['catalog-generic', false, 'managed-hook']);
  assert.deepEqual([byId.Stop.origin, byId.Stop.relevant, byId.Stop.reason], ['catalog-generic', false, 'managed-hook']);
});
