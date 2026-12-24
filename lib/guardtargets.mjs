// lib/guardtargets.mjs — la guarda en disco para Codex y Antigravity (spec 050, R16). Responsabilidad ÚNICA: activar
// y quitar en el proyecto los hooks de `guardhooks.mjs`. Razón de cambio: qué archivos la activan en cada asistente.
// El de Claude Code es `guardemit.mjs`.
//
// Son archivos del proyecto, no locales como el de Claude Code: chalc no los añade al `.gitignore`.
//
// Antigravity no dice en el evento qué rol actúa. Un solo `.agents/hooks.json` no bloquearía nunca nada, así que cada
// rol cerrado lleva su archivo de hooks, con el rol en el comando, y su agente lo nombra. EXPERIMENTAL: sin probar.

import { join } from 'node:path';
import { CODEX_HOOKS, ROLE_HOOKS_DIR, roleHookFile, withCodexHook, withHookLine, withoutCodexHook, withoutHookLine, withoutRoleHook, withRoleHook } from './guardhooks.mjs';
import { UPDATE, updateJson } from './guardfile.mjs';
import { GUARD_STATUS } from './guardstatus.mjs';
import { readProjectRegularFile, writeProjectFile } from './projectfs.mjs';
import { isClosedRole, loadRoles } from './roles.mjs';
import { agentFile, ownsAgentFile } from './targetkit/agentfiles.mjs';

const ENABLED = Object.freeze({ [UPDATE.changed]: GUARD_STATUS.added, [UPDATE.same]: GUARD_STATUS.unchanged, [UPDATE.invalid]: GUARD_STATUS.invalid });
const DISABLED = Object.freeze({ [UPDATE.changed]: GUARD_STATUS.removed, [UPDATE.same]: GUARD_STATUS.absent, [UPDATE.invalid]: GUARD_STATUS.invalid });

async function changeCodex(projectPath, change, options) {
  const update = await updateJson(projectPath, CODEX_HOOKS, change, options);
  return { update, file: CODEX_HOOKS, kept: update === UPDATE.invalid ? [CODEX_HOOKS] : [] };
}

const closedRoleIds = async () => (await loadRoles()).filter(isClosedRole).map((role) => role.id);

// El agente del rol `id` si lo escribió chalc: `{ path, content }`, o null.
async function ownAgent(projectPath, id) {
  const rel = agentFile('antigravity', id);
  if (!await ownsAgentFile(projectPath, 'antigravity', id)) return null;
  const path = join(projectPath, ...rel.split('/'));
  const file = await readProjectRegularFile(projectPath, path);
  return file.status === 'ok' ? { path, content: file.text } : null;
}

// Cada paso devuelve { update, kept }: qué cambió en ese rol y qué archivo no se pudo tocar.
const refused = (file) => ({ update: UPDATE.invalid, kept: [file] });

// Primero el archivo de hooks y después la línea que lo nombra: el agente nunca apunta a algo que no existe.
async function guardRole(projectPath, id) {
  const agent = await ownAgent(projectPath, id);
  const guarded = agent && withHookLine(agent.content, id);
  if (!guarded) return refused(agentFile('antigravity', id));
  const update = await updateJson(projectPath, roleHookFile(id), (file) => withRoleHook(file, id));
  if (update === UPDATE.invalid) return refused(roleHookFile(id));
  if (guarded === agent.content) return { update, kept: [] };
  const written = await writeProjectFile(projectPath, agent.path, guarded);
  return written.ok ? { update: UPDATE.changed, kept: [] } : refused(agentFile('antigravity', id));
}

// Al quitar, al revés: primero deja de nombrarlo.
async function unguardRole(projectPath, id, { dryRun = false } = {}) {
  const agent = await ownAgent(projectPath, id);
  const plain = agent && withoutHookLine(agent.content, id);
  const unlinks = Boolean(agent) && plain !== agent.content;
  if (unlinks && !dryRun && !(await writeProjectFile(projectPath, agent.path, plain)).ok) return refused(agentFile('antigravity', id));
  const update = await updateJson(projectPath, roleHookFile(id), (file) => withoutRoleHook(file, id), { dryRun });
  return { update: unlinks ? UPDATE.changed : update, kept: update === UPDATE.invalid ? [roleHookFile(id)] : [] };
}

// Lo que cambió en algún rol manda sobre lo que ya estaba, y eso sobre lo que no se pudo tocar.
async function changeRoles(projectPath, step, options) {
  const results = [];
  for (const id of await closedRoleIds()) results.push(await step(projectPath, id, options));
  const update = [UPDATE.changed, UPDATE.same].find((state) => results.some((result) => result.update === state)) ?? UPDATE.invalid;
  return { update, file: ROLE_HOOKS_DIR, kept: results.flatMap((result) => result.kept) };
}

const TARGETS = Object.freeze({
  codex: {
    enable: (projectPath) => changeCodex(projectPath, withCodexHook),
    disable: (projectPath, options) => changeCodex(projectPath, withoutCodexHook, options)
  },
  antigravity: {
    enable: (projectPath) => changeRoles(projectPath, guardRole),
    disable: (projectPath, options) => changeRoles(projectPath, unguardRole, options)
  }
});

/** Los asistentes, aparte de Claude Code, en los que chalc instala la guarda. */
export const HOOK_TARGETS = Object.freeze(Object.keys(TARGETS));
/** Dónde queda en cada uno, tal como se nombra al usuario. */
export const HOOK_PLACE = Object.freeze({ codex: CODEX_HOOKS, antigravity: ROLE_HOOKS_DIR });

/** Activa la guarda de `target`: `{ status, file, kept }`, con `kept` los archivos que se dejaron como estaban. */
export async function enableHooks(projectPath, target) {
  const { update, file, kept } = await TARGETS[target].enable(projectPath);
  return { status: ENABLED[update], file, kept };
}

/** Quita lo que chalc añadió para `target`; con `dryRun` solo dice qué pasaría. */
export async function disableHooks(projectPath, target, { dryRun = false } = {}) {
  const { update, file, kept } = await TARGETS[target].disable(projectPath, { dryRun });
  return { status: DISABLED[update], file, kept };
}
