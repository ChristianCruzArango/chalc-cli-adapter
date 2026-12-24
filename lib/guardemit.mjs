// lib/guardemit.mjs — la guarda en disco: `.claude/settings.local.json` (spec 023, R1, R3, R4, R6, R7, R15).
// Responsabilidad ÚNICA: leer el archivo local del asistente, aplicarle la fusión pura de `guardsettings.mjs`
// y escribirlo. Razón de cambio: dónde y cómo se guarda la guarda. No decide si toca ni imprime nada: eso es
// `commands/guardstep.mjs`.
//
// Solo el archivo LOCAL: `.claude/settings.json` va commiteado, y activar ahí un hook se lo impondría a todo
// el que clone el repo (R6). Claude Code saca el local de git solo cuando lo crea él; si lo crea chalc, lo
// nombra el `.gitignore` (R7). Lo que no se entiende —JSON inválido, otra forma, una carpeta o un enlace en
// su lugar— se deja tal cual (R4): nunca se sobrescribe configuración del usuario que no se pudo leer.

import { join } from 'node:path';
import { withGuard, withoutGuard } from './guardsettings.mjs';
import { GUARD_STATUS } from './guardstatus.mjs';
import { ensureIgnored } from './gitignore-local.mjs';
import { readProjectRegularFile, removeProjectPath, writeProjectFile } from './projectfs.mjs';
import { safeParseProjectJson, safeStringifyProjectJson, warnTooDeep } from './safemerge.mjs';
import { t } from './i18n.mjs';

/** El archivo local tal como lo nombra el `.gitignore` (siempre con `/`). */
export const GUARD_IGNORE = '.claude/settings.local.json';

const settingsPath = (projectPath) => join(projectPath, '.claude', 'settings.local.json');

const MISSING = Symbol('missing');

// El objeto del archivo; MISSING si no existe y su carpeta es válida; null si no es archivo regular,
// es un enlace, supera la profundidad segura o no es JSON válido.
async function readSettings(projectPath, path) {
  const file = await readProjectRegularFile(projectPath, path);
  if (file.status === 'missing') return MISSING;
  if (file.status !== 'ok') return null;
  const parsed = safeParseProjectJson(file.text);
  if (parsed.status === 'too-deep') { warnTooDeep(GUARD_IGNORE); return null; }
  return parsed.status === 'ok' ? parsed.value : null;
}

async function writeSettings(projectPath, path, settings) {
  const serialized = safeStringifyProjectJson(settings);
  if (serialized.status !== 'ok') { warnTooDeep(GUARD_IGNORE); return false; }
  return (await writeProjectFile(projectPath, path, serialized.text)).ok;
}

/** Activa la guarda en el archivo local y lo saca de git: `added`, `unchanged` o `invalid`. */
export async function enableGuard(projectPath) {
  const path = settingsPath(projectPath);
  const current = await readSettings(projectPath, path);
  const result = withGuard(current === MISSING ? {} : current);
  if (!result) return GUARD_STATUS.invalid;
  if (result.changed && !(await writeSettings(projectPath, path, result.settings))) return GUARD_STATUS.invalid;
  await ensureIgnored(projectPath, [GUARD_IGNORE], t('gitignoreGuardHeader'));
  return result.changed ? GUARD_STATUS.added : GUARD_STATUS.unchanged;
}

/** Quita lo que chalc añadió; si no queda nada, borra el archivo: `removed`, `absent` o `invalid`. */
export async function disableGuard(projectPath) {
  const path = settingsPath(projectPath);
  const current = await readSettings(projectPath, path);
  if (current === MISSING) return GUARD_STATUS.absent;
  const result = withoutGuard(current);
  if (!result) return GUARD_STATUS.invalid;
  if (!result.changed) return GUARD_STATUS.absent;
  if (Object.keys(result.settings).length) {
    if (!(await writeSettings(projectPath, path, result.settings))) return GUARD_STATUS.invalid;
  } else if (!(await removeProjectPath(projectPath, path)).ok) {
    return GUARD_STATUS.invalid;
  }
  return GUARD_STATUS.removed;
}
