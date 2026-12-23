// lib/commands/gitstep.mjs — el paso de `chalc init` que deja el proyecto en un repositorio git con los hooks de
// chalc activos. Responsabilidad ÚNICA: decidir si se crea el repo, hacerlo y contar qué pasó. Razón de cambio:
// cuándo se ofrece y cómo se informa. La instalación de los hooks es `lib/githooks.mjs`.
//
// Los scaffolders se lanzan sin git, así que sin este paso los hooks quedaban copiados y sin activar. No hace
// commits ni configura el usuario, y nunca aborta el `init`: si git falla, se dice el comando y se sigue.

import { t } from '../i18n.mjs';
import { emitGitHooks, gitHooksState } from '../githooks.mjs';
import { GIT_SETUP_COMMAND, hooksText } from './hookstext.mjs';
import { printStepLines } from './steplines.mjs';

const GIT_INIT = Object.freeze({ label: 'git init', command: 'git', args: ['init', '--quiet'], cwd: 'project' });

/** `true` crear, `false` no, `null` sin decisión. El flag manda; sin él pregunta quien tiene `prompter`, con «sí» por defecto. */
export async function gitWanted({ flag, prompter }) {
  if (typeof flag === 'boolean') return flag;
  return prompter ? prompter.yesno(t('initGitQ'), true) : null;
}

/** La línea del resumen previo con lo decidido. */
export function gitSummary(want) {
  const answer = want === null ? 'initSumGitUndecided' : want ? 'initSumGitYes' : 'initSumStepNo';
  return `${t('initSumGit')}: ${t(answer)}`;
}

async function createRepo(projectPath, runStep) {
  try {
    if ((await runStep(GIT_INIT)).code === 0) return [t('initGitCreated'), hooksText(await emitGitHooks(projectPath))];
  } catch { /* mismo aviso que un código de error: el proyecto ya está creado y el init sigue */ }
  return [t('initGitFailed', GIT_SETUP_COMMAND)];
}

/**
 * Cumple `want` en `projectPath` y devuelve las líneas a mostrar. Un proyecto que ya está en un repo —propio o el
 * de una carpeta superior— no se reinicializa. `runStep` ejecuta un paso `{ command, args, cwd }`. En dry-run solo describe.
 */
export async function runGitStep(projectPath, { want, dryRun, runStep }) {
  if (want === false) return [];
  if (dryRun) return want ? [t('initGitDry')] : [];
  const hooks = gitHooksState(projectPath);
  if (hooks.status !== 'no-git') return [hooksText(want ? await emitGitHooks(projectPath) : hooks)];
  return want ? createRepo(projectPath, runStep) : [t('initGitHint', GIT_SETUP_COMMAND)];
}

/** El paso tal como lo muestra `chalc init`. `print` es para tests. */
export async function printInitGit(dest, options, print) {
  printStepLines(await runGitStep(dest, options), options.dryRun, print);
}
