// lib/guardhooks.mjs — la guarda en los archivos de hooks de Codex y Antigravity (spec 050, R16). Responsabilidad
// ÚNICA: el objeto (y la línea del agente) con o sin lo que chalc añade. Razón de cambio: cómo declara un hook cada
// uno. Puro, como `guardsettings.mjs`: el disco es de `guardtargets.mjs`.
//
// Formatos de su documentación oficial (2026-12-23). El de Antigravity, además, probado en vivo con su CLI 1.6.4
// (2026-12-24); el de Codex sigue sin probar.
//
// Lo de chalc se reconoce por el COMANDO exacto que lanza la guarda. El comando es fijo: no lleva nada del proyecto
// salvo el rol, que tiene que ser un identificador simple.

import { isPlainObject } from '../catalog/gate/lib/data.mjs';
import { assertSafeId } from './ids.mjs';
import { GUARD_COMMAND, listOrMissing, objectOrMissing, replaceList } from './guardsettings.mjs';

export const CODEX_HOOKS = '.codex/hooks.json';
/** La carpeta de los hooks por rol de Antigravity, tal como se nombra al usuario. */
export const ROLE_HOOKS_DIR = '.agents/hooks/';

/** El comando que lanza la guarda para el asistente `from`, con el rol si el evento no lo dice. */
export const guardCommand = (from, role) => `${GUARD_COMMAND} --from ${from}${role === undefined ? '' : ` --role ${assertSafeId(role, 'role id')}`}`;

const runs = (command) => (hook) => isPlainObject(hook) && hook.type === 'command' && hook.command === command;
const hooksOf = (group) => (Array.isArray(group?.hooks) ? group.hooks : []);
const someGroupRuns = (list, command) => list.some((group) => hooksOf(group).some(runs(command)));

// ── Codex: `.codex/hooks.json`, la misma forma que Claude Code ──────────────────────────────────────

const CODEX_COMMAND = guardCommand('codex');
const codexGroup = () => ({ matcher: 'Bash|apply_patch', hooks: [{ type: 'command', command: CODEX_COMMAND }] });
const extensible = (file) => isPlainObject(file) && objectOrMissing(file.hooks) && listOrMissing(file.hooks?.PreToolUse);

/** El archivo de Codex con la guarda: `{ settings, changed }`, o null si su forma no se puede extender. */
export function withCodexHook(file) {
  if (!extensible(file)) return null;
  const list = file.hooks?.PreToolUse ?? [];
  if (someGroupRuns(list, CODEX_COMMAND)) return { settings: file, changed: false };
  return { settings: { ...file, hooks: { ...file.hooks, PreToolUse: [...list, codexGroup()] } }, changed: true };
}

// El grupo pierde solo el hook de chalc; si no le queda ninguno, desaparece.
function withoutCommand(group, command) {
  const hooks = hooksOf(group);
  const kept = hooks.filter((hook) => !runs(command)(hook));
  if (kept.length === hooks.length) return [group];
  return kept.length ? [{ ...group, hooks: kept }] : [];
}

/** El archivo de Codex sin la guarda: `{ settings, changed }`, o null si su forma no se puede leer. */
export function withoutCodexHook(file) {
  if (!extensible(file)) return null;
  const list = file.hooks?.PreToolUse ?? [];
  if (!someGroupRuns(list, CODEX_COMMAND)) return { settings: file, changed: false };
  const settings = structuredClone(file);
  replaceList(settings, 'hooks', 'PreToolUse', list.flatMap((group) => withoutCommand(group, CODEX_COMMAND)));
  return { settings, changed: true };
}

// ── Antigravity: un archivo por rol, que nombra el frontmatter de su agente ─────────────────────────

const ENTRY = 'chalc-guard';

// Antigravity lanza el comando desde la carpeta del archivo de hooks (`.agents/hooks/`), no desde la raíz: con la
// ruta de la raíz no encontraba la guarda y, como un hook que falla deja pasar, no bloqueaba nada.
const FROM_HOOKS_DIR = ROLE_HOOKS_DIR.split('/').filter(Boolean).map(() => '..').join('/');
/** El comando que lanza la guarda del rol `id` desde la carpeta de sus hooks. Lanza si no es un identificador simple. */
export const roleGuardCommand = (id) => guardCommand('antigravity', id).replace(GUARD_COMMAND, GUARD_COMMAND.replace(' ', ` ${FROM_HOOKS_DIR}/`));
const roleEntry = (id) => ({ PreToolUse: [{ matcher: 'write_file|edit_file', hooks: [{ type: 'command', command: roleGuardCommand(id), timeout: 10 }] }] });

/** El archivo de hooks del rol `id`, con '/'. Lanza si no es un identificador simple. */
export const roleHookFile = (id) => `${ROLE_HOOKS_DIR}${assertSafeId(id, 'role id')}.json`;
// Antigravity resuelve las rutas del frontmatter desde la carpeta DEL AGENTE (`.agents/agents/`).
/** La línea del frontmatter del agente que lo activa. */
export const roleHookLine = (id) => `hooks: [../hooks/${assertSafeId(id, 'role id')}.json]`;

// Lo que chalc emitía antes de probarlo en vivo: la ruta y el comando desde la raíz. No protegía; se reconoce solo
// para cambiarlo por lo bueno o quitarlo, nunca como guarda puesta.
const legacyLine = (id) => `hooks: [${roleHookFile(id)}]`;
const ranLegacy = (file, id) => Array.isArray(file[ENTRY]?.PreToolUse) && someGroupRuns(file[ENTRY].PreToolUse, guardCommand('antigravity', id));

/** ¿Lanza este archivo de hooks la guarda del rol `id`? */
export function runsRoleGuard(file, id) {
  const groups = isPlainObject(file) ? file[ENTRY]?.PreToolUse : null;
  return Array.isArray(groups) && someGroupRuns(groups, roleGuardCommand(id));
}

/** El archivo de hooks de un rol con la guarda, o null si no se puede extender (también si `chalc-guard` es de otro). */
export function withRoleHook(file, id) {
  if (!isPlainObject(file)) return null;
  if (runsRoleGuard(file, id)) return { settings: file, changed: false };
  return Object.hasOwn(file, ENTRY) && !ranLegacy(file, id) ? null : { settings: { ...file, [ENTRY]: roleEntry(id) }, changed: true };
}

/** El archivo de hooks de un rol sin la guarda, o null si no se puede leer. */
export function withoutRoleHook(file, id) {
  if (!isPlainObject(file)) return null;
  if (!runsRoleGuard(file, id) && !ranLegacy(file, id)) return { settings: file, changed: false };
  const { [ENTRY]: _, ...settings } = file;
  return { settings, changed: true };
}

// Las líneas (sin su `\r`) y dónde cierra el frontmatter; -1 si no hay.
function frontmatter(content) {
  const lines = content.split('\n');
  const bare = lines.map((line) => line.replace(/\r$/, ''));
  return { lines, bare, end: bare[0] === '---' ? bare.indexOf('---', 1) : -1 };
}

/** El agente con la línea que activa la guarda del rol `id`, o null si no tiene frontmatter o ya declara otros hooks. */
export function withHookLine(content, id) {
  const { lines, bare, end } = frontmatter(content);
  if (end < 0) return null;
  const front = bare.slice(0, end);
  if (front.includes(roleHookLine(id))) return content;
  const old = front.indexOf(legacyLine(id));
  if (old >= 0) return lines.toSpliced(old, 1, lines[old].replace(legacyLine(id), roleHookLine(id))).join('\n');
  if (front.some((line) => line.startsWith('hooks:'))) return null;
  // El fin de línea es el del propio archivo: el de su primera línea.
  return lines.toSpliced(end, 0, lines[0].replace('---', roleHookLine(id))).join('\n');
}

/** El agente sin esa línea; igual si no la tenía. */
export function withoutHookLine(content, id) {
  const { lines, bare, end } = frontmatter(content);
  return lines.filter((_, i) => i >= end || (bare[i] !== roleHookLine(id) && bare[i] !== legacyLine(id))).join('\n');
}
