// lib/commands/guardstep.mjs — el paso de la guarda que comparten `init` y `apply` (spec 023, R4, R5, R8, R9,
// R13–R15; spec 050, R16). Responsabilidad ÚNICA: decidir si se pide activar o quitar la guarda y contar
// qué pasó. Razón de cambio: cuándo se ofrece la guarda y cómo se informa. La escritura es `guardemit.mjs`
// (Claude Code) y `guardtargets.mjs` (Codex y Antigravity).
//
// No imprime: devuelve las líneas ya traducidas y cada comando las muestra a su manera (plan o resultado).

import { t } from '../i18n.mjs';
import { disableGuard, enableGuard } from '../guardemit.mjs';
import { disableHooks, enableHooks, HOOK_PLACE, HOOK_TARGETS } from '../guardtargets.mjs';
import { GUARD_STATUS } from '../guardstatus.mjs';

// `init` solo la ofrece en Claude Code, donde pregunta en vez de bloquear; en los demás hay que pedirla con `--guard`.
const GUARD_TARGET = 'claude';

const STATUS_TEXT = Object.freeze({
  [GUARD_STATUS.added]: 'guardAdded',
  [GUARD_STATUS.unchanged]: 'guardUnchanged',
  [GUARD_STATUS.removed]: 'guardRemoved',
  [GUARD_STATUS.absent]: 'guardAbsent',
  [GUARD_STATUS.invalid]: 'guardInvalid'
});

/**
 * Qué se pide: `true` activar, `false` quitar, `null` no tocar. El flag manda; sin él, solo pregunta quien
 * tiene `prompter` (init interactivo) y equipa para Claude Code, con «sí» por defecto.
 */
export async function guardWanted({ flag, prompter, targetName }) {
  if (typeof flag === 'boolean') return flag;
  if (!prompter || targetName !== GUARD_TARGET) return null;
  return prompter.yesno(t('guardQ'), true);
}

// Al activar, Codex y Antigravity dicen además qué le toca al usuario y qué no se ha probado.
const HOOK_ADDED = Object.freeze({ codex: 'guardCodexAdded', antigravity: 'guardAntigravityAdded' });

const keptLines = (kept) => kept.map((file) => t('guardHookInvalid', file));

async function enableLines(projectPath, target) {
  const { status, file, kept } = await enableHooks(projectPath, target);
  if (status === GUARD_STATUS.invalid) return keptLines(kept);
  return [t(status === GUARD_STATUS.added ? HOOK_ADDED[target] : 'guardHookUnchanged', file), ...keptLines(kept)];
}

// Lo que se quita (o se quitaría) fuera de Claude Code: solo se nombra donde había algo.
async function disableLines(projectPath, dryRun) {
  const lines = [];
  for (const target of HOOK_TARGETS) {
    const { status, file, kept } = await disableHooks(projectPath, target, { dryRun });
    if (status === GUARD_STATUS.removed) lines.push(t(dryRun ? 'guardHookDryRemove' : 'guardHookRemoved', file));
    lines.push(...keptLines(kept));
  }
  return lines;
}

// Quitarla no depende del asistente: solo retira lo que chalc puso, lo pusiera para el que lo pusiera.
async function removeEverywhere(projectPath, dryRun) {
  const claude = dryRun ? 'guardDryRemove' : STATUS_TEXT[await disableGuard(projectPath)];
  const others = await disableLines(projectPath, dryRun);
  return claude === STATUS_TEXT[GUARD_STATUS.absent] && others.length ? others : [t(claude), ...others];
}

/** Cumple `want` en `projectPath` y devuelve las líneas a mostrar. En dry-run solo las describe. */
export async function runGuardStep(projectPath, { want, targetName, dryRun }) {
  if (want === null) return [];
  if (!want) return removeEverywhere(projectPath, dryRun);
  if (HOOK_TARGETS.includes(targetName)) return dryRun ? [t('guardHookDryAdd', HOOK_PLACE[targetName])] : enableLines(projectPath, targetName);
  if (targetName !== GUARD_TARGET) return [t('guardUnsupported', targetName)];
  return [t(dryRun ? 'guardDryAdd' : STATUS_TEXT[await enableGuard(projectPath)])];
}
