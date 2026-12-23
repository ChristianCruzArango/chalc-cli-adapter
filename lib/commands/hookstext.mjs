// lib/commands/hookstext.mjs — cómo se le cuenta al usuario el estado de los hooks de git de chalc. Responsabilidad
// ÚNICA: el texto de cada estado y el comando que los activa. Los estados los decide `lib/githooks.mjs`.

import { t } from '../i18n.mjs';
import { HOOKS_PATH } from '../githooks.mjs';
import { stripControl } from '../termsafe.mjs';
import { c } from './context.mjs';

export const HOOKS_COMMAND = `git config core.hooksPath ${HOOKS_PATH}`;
// Crear el repo y activar los hooks a mano, sin volver a equipar: los archivos ya están en `.chalc/hooks`.
export const GIT_SETUP_COMMAND = `git init && ${HOOKS_COMMAND}`;

const TEXT = Object.freeze({
  installed: 'gitHooksInstalled',
  unchanged: 'vHooksActive',
  'kept-other': 'gitHooksKeptOther',
  'not-root': 'gitHooksNotRoot',
  'no-git': 'vHooksNoGit',
  inactive: 'vHooksOff'
});

/** La línea que explica un estado `{ status, other }` de los hooks. */
export function hooksText({ status, other }) {
  return t(TEXT[status], status === 'inactive' ? HOOKS_COMMAND : stripControl(other));
}

/** El estado tal como lo muestra la verificación: ✓ si están activos; si no, una nota (nunca un fallo). */
export function hooksCheckLine(hooks) {
  return hooks.status === 'unchanged' ? `${c.green('✓')} ${hooksText(hooks)}` : c.dim(`· ${hooksText(hooks)}`);
}
