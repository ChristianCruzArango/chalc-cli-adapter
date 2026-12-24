// lib/guardemit.mjs — la guarda en disco: `.claude/settings.local.json` (spec 023, R1, R3, R4, R6, R7, R15).
// Responsabilidad ÚNICA: leer el archivo local del asistente, aplicarle la fusión pura de `guardsettings.mjs`
// y escribirlo. Razón de cambio: dónde y cómo se guarda la guarda. No decide si toca ni imprime nada: eso es
// `commands/guardstep.mjs`.
//
// Solo el archivo LOCAL: `.claude/settings.json` va commiteado, y activar ahí un hook se lo impondría a todo
// el que clone el repo (R6). Claude Code saca el local de git solo cuando lo crea él; si lo crea chalc, lo
// nombra el `.gitignore` (R7). Lo que no se entiende —JSON inválido, otra forma, una carpeta o un enlace en
// su lugar, o en el de su carpeta— se deja tal cual (R4, `guardfile.mjs`): nunca se sobrescribe configuración del usuario que no se pudo leer.

import { withGuard, withoutGuard } from './guardsettings.mjs';
import { UPDATE, updateJson } from './guardfile.mjs';
import { GUARD_STATUS } from './guardstatus.mjs';
import { ensureIgnored } from './gitignore-local.mjs';
import { t } from './i18n.mjs';

/** El archivo local tal como lo nombra el `.gitignore` (siempre con `/`). */
export const GUARD_IGNORE = '.claude/settings.local.json';

const REMOVED = Object.freeze({ [UPDATE.changed]: GUARD_STATUS.removed, [UPDATE.same]: GUARD_STATUS.absent, [UPDATE.invalid]: GUARD_STATUS.invalid });

/** Activa la guarda en el archivo local y lo saca de git: `added`, `unchanged` o `invalid`. */
export async function enableGuard(projectPath) {
  const update = await updateJson(projectPath, GUARD_IGNORE, withGuard);
  if (update === UPDATE.invalid) return GUARD_STATUS.invalid;
  await ensureIgnored(projectPath, [GUARD_IGNORE], t('gitignoreGuardHeader'));
  return update === UPDATE.changed ? GUARD_STATUS.added : GUARD_STATUS.unchanged;
}

/** Quita lo que chalc añadió; si no queda nada, borra el archivo: `removed`, `absent` o `invalid`. */
export async function disableGuard(projectPath) {
  return REMOVED[await updateJson(projectPath, GUARD_IGNORE, withoutGuard)];
}
