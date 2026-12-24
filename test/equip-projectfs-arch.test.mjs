// Spec 045 (T2, R1–R4) — test de arquitectura: ningún módulo del alcance de equipamiento puede usar
// escrituras, creaciones de carpetas, copias ni borrados directos de `node:fs` / `node:fs/promises`.
// Todas las operaciones sobre el proyecto pasan por `lib/projectfs.mjs`. Lo que escribe en `~/.chalc`
// (userdata, catalogstore, install, update, tokenlog, aitrace, securefile, skillsource) queda fuera.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// Módulos fuera del alcance de proyecto: escriben en `~/.chalc`, temporales externos o son la propia puerta.
const EXCLUDED_FILES = new Set([
  'lib/projectfs.mjs',
  'lib/userdata.mjs',
  'lib/commands/catalogstore.mjs',
  'lib/install.mjs',
  'lib/update.mjs',
  'lib/tokenlog.mjs',
  'lib/aitrace.mjs',
  'lib/securefile.mjs',
  'lib/docread/external.mjs',
  'lib/qa.mjs'
]);

const isExcluded = (rel) => EXCLUDED_FILES.has(rel) || rel.startsWith('lib/skillsource/') || rel.startsWith('catalog/');

const FS_IMPORT_RE = /import\s+([^;]*?)\s+from\s+['"]node:fs(?:\/promises)?['"]/g;
const DYNAMIC_FS_RE = /import\(\s*['"]node:fs(?:\/promises)?['"]\s*\)/;
const LOCAL_IMPORT_RE = /(?:from|import)\s+['"](\.[^'"]+)['"]/g;
const BANNED_METHODS = /\b(writeFile|writeFileSync|appendFile|appendFileSync|mkdir|mkdirSync|rm|rmSync|cp|cpSync|copyFile|copyFileSync|rename|renameSync|unlink|unlinkSync)\b/;

function collectEquipScope() {
  const queue = [
    'lib/commands/equip.mjs',
    'lib/commands/init.mjs',
    'lib/commands/mutationstep.mjs',
    'lib/targetkit.mjs',
    'lib/emittree.mjs',
    'lib/githooks.mjs',
    'lib/gitignore-local.mjs',
    'lib/init-gitignore.mjs',
    'lib/init-scaffold.mjs',
    'lib/specfolder.mjs',
    'lib/teamconfig.mjs',
    'lib/workspace.mjs',
    'lib/sidesemit.mjs',
    'lib/guardemit.mjs',
    ...readdirSync(join(ROOT, 'targets')).filter((f) => f.endsWith('.mjs')).map((f) => `targets/${f}`),
    ...readdirSync(join(ROOT, 'lib')).filter((f) => f.endsWith('emit.mjs')).map((f) => `lib/${f}`),
    ...readdirSync(join(ROOT, 'lib', 'targetkit')).filter((f) => f.endsWith('.mjs')).map((f) => `lib/targetkit/${f}`)
  ];
  const visited = new Set();
  while (queue.length) {
    const rel = queue.shift();
    if (visited.has(rel)) continue;
    visited.add(rel);
    const abs = join(ROOT, ...rel.split('/'));
    if (!existsSync(abs)) continue;
    const src = readFileSync(abs, 'utf8');
    for (const match of src.matchAll(LOCAL_IMPORT_RE)) {
      const next = relative(ROOT, resolve(dirname(abs), match[1])).replace(/\\/g, '/');
      if (!visited.has(next)) queue.push(next);
    }
  }
  return [...visited].filter((rel) => !isExcluded(rel) && existsSync(join(ROOT, ...rel.split('/')))).sort();
}

test('R1–R4: ningún archivo del alcance de equipamiento usa escrituras/borrados directos de node:fs', () => {
  const scope = collectEquipScope();
  assert.ok(scope.includes('lib/targetkit.mjs'), 'el alcance incluye lib/targetkit.mjs');
  assert.ok(scope.includes('lib/commands/equip.mjs'), 'el alcance incluye lib/commands/equip.mjs');
  assert.ok(scope.includes('targets/claude.mjs'), 'el alcance incluye targets/claude.mjs');
  assert.ok(scope.includes('lib/emittree.mjs'), 'el alcance incluye lib/emittree.mjs');

  const offenders = [];
  for (const rel of scope) {
    const src = readFileSync(join(ROOT, ...rel.split('/')), 'utf8');
    for (const match of src.matchAll(FS_IMPORT_RE)) {
      const clause = match[1].trim();
      const isNamespaceOrDefault = !clause.startsWith('{');
      if (isNamespaceOrDefault || BANNED_METHODS.test(clause)) offenders.push(`${rel}: ${match[0]}`);
    }
    if (DYNAMIC_FS_RE.test(src)) offenders.push(`${rel}: import('node:fs') dinámico`);
  }
  assert.deepEqual(offenders, [], `archivos que saltan lib/projectfs.mjs:\n${offenders.join('\n')}`);
});
