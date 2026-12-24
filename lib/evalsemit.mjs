// lib/evalsemit.mjs — emisión de los evals activos y del registro de equipamiento (spec 042, R1; spec 044, R2, R25).
// Responsabilidad ÚNICA: decir QUÉ se emite de los evals y congelar en `.chalc/evals/equipped.json` las huellas
// de lo que chalc escribió en el proyecto. Razón de cambio: qué archivos componen los evals. La mecánica
// de copiar vive en `emittree.mjs`.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitTree, launcherFor } from './emittree.mjs';
import { DICT, t } from './i18n.mjs';
import { contentLang } from './contentlang.mjs';
import { recordProjectSkip, writeProjectFile } from './projectfs.mjs';
import { loadMcp } from './commands/catalogstore.mjs';
import { commandEntries } from './targetkit/commands.mjs';
import { expectedForOtherTargets } from './evalsexpected.mjs';
import { TARGET_LAYOUT } from './targetfiles.mjs';
import { saveEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inspectRegularDir } from '../catalog/evals/lib/fsutil.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_DIR = join(ROOT, 'catalog');

export const EVALS_DIR = join(ROOT, 'catalog', 'evals');   // origen por defecto
export const EVALS_REL = '.chalc/evals.mjs';               // entrada

// Resuelve `mcpKind` desde `catalog/mcp/<id>.json` cuando no viene ya en el objeto MCP,
// conservando `server` (config del catálogo) para la huella de R2c.
async function withMcpKinds(mcps) {
  return Promise.all((mcps || []).map(async (mcp) => {
    const server = mcp.server ? { server: mcp.server } : {};
    if (mcp.mcpKind || mcp.kind) return { id: mcp.id, mcpKind: mcp.mcpKind || mcp.kind, ...server };
    try {
      const def = await loadMcp(mcp.id);
      return { id: mcp.id, ...(def.kind ? { mcpKind: def.kind } : {}), ...server };
    } catch {
      return { id: mcp.id, ...server };
    }
  }));
}

async function recordEquipped(projectPath, equipped) {
  const targetName = TARGET_LAYOUT[equipped.targetName] ? equipped.targetName : 'claude';
  const skills = equipped.skills || [];
  const roles = equipped.roles || [];
  const mcps = await withMcpKinds(equipped.mcps);
  const specLang = equipped.specLang || '';
  const agents = targetName === 'claude'
    ? roles.map((role) => ({ id: role.id, path: `.claude/agents/${role.id}.md` }))
    : [];
  // R2f: Cursor escribe una regla `.cursor/rules/chalc-skill-<id>.mdc` por cada skill equipada.
  const instructions = targetName === 'cursor'
    ? [...new Set(skills)].map((id) => {
      const path = `.cursor/rules/chalc-skill-${id}.mdc`;
      return { id: path, path };
    })
    : [];
  const expected = await expectedForOtherTargets(projectPath, {
    targetName, skills, mcps, roles, specLang, catalogDir: CATALOG_DIR
  });
  const saved = await saveEquipped(projectPath, {
    targetName, skills, mcps, agents, commands: commandEntries(targetName), instructions, expected
  });
  if (saved.status !== 'ok') console.warn(`  ! ${t('evalsEquippedUnsafe', saved.rel)}`);
}

// R25: evals/ pertenece al usuario. Como en `new`, se rechazan incluso enlaces internos.
async function ensureEvalsReadme(root, specLang) {
  const dir = join(root, 'evals');
  if ((await inspectRegularDir(root, dir)).status === 'unsafe') {
    recordProjectSkip('evals/README.md', 'unsafe');
    return;
  }
  const text = DICT[contentLang(specLang)].evalsReadme;
  await writeProjectFile(root, join(dir, 'README.md'), text, { overwrite: false });
}

/** Emite los evals y, al equipar, actualiza el registro y crea la guía del proyecto si falta. */
export async function emitEvals(projectPath, { sourceDir = EVALS_DIR, equipped = null } = {}) {
  const written = await emitTree(projectPath, {
    sourceDir,
    subdir: 'evals',
    launcherRel: EVALS_REL,
    launcher: launcherFor('evals', 'evals.mjs', 'Evals activos: casos con trampa que se puntúan sin juez, para comparar roles, instrucciones o modelos.')
  });
  // El registro y la guía editable quedan fuera del manifiesto de integridad.
  if (equipped) {
    await recordEquipped(projectPath, equipped);
    await ensureEvalsReadme(projectPath, equipped.specLang);
  }
  return { written };
}
