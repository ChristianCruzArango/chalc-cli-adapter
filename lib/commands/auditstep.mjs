// lib/commands/auditstep.mjs — el paso de `chalc init` que dice si lo instalado trae avisos de seguridad conocidos.
// Responsabilidad ÚNICA: elegir el comando de auditoría del proyecto, correrlo y resumirlo en una línea. Razón de
// cambio: qué gestor se audita y cómo se informa. Leer el reporte es `lib/auditreport.mjs`.
//
// La versión exacta del scaffolder no fija sus dependencias transitivas: esto es información, no un veredicto.
// Nunca aborta el `init` ni cambia su código de salida.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { t } from '../i18n.mjs';
import { SEVERITIES, parseAudit } from '../auditreport.mjs';
import { captureOutput } from '../childcapture.mjs';
import { detectContext } from '../detect.mjs';
import { managerOf } from '../pkgmanager.mjs';
import { loadToolTable, resolveStack } from '../tooltable.mjs';
import { printStepLines } from './steplines.mjs';

export const AUDIT_TIMEOUT_MS = 60_000;

const PACKAGE = 'package.json';
const NPM = 'npm audit';
// Los demás gestores, por el id de `catalog/tools/js.json`. pnpm da el mismo resumen JSON que npm; yarn y bun usan
// otro formato, que chalc no lee: de esos se dice el comando.
const MEASURED = Object.freeze({ pnpm: 'pnpm audit' });
const MANUAL = Object.freeze({ yarn: 'yarn audit (Yarn 2+: yarn npm audit)', bun: 'bun audit' });

/** Va siempre salvo `--no-audit`: solo lee, así que no se pregunta. */
export const auditWanted = (flag) => flag !== false;

/** La línea del resumen previo con lo decidido. */
export const auditSummary = (want) => `${t('initSumAudit')}: ${t(want ? 'initSumAuditYes' : 'initSumStepNo')}`;

async function managerIdOf(projectPath) {
  const ctx = await detectContext(projectPath);
  const stack = resolveStack(await loadToolTable(), ctx);
  const json = { [PACKAGE]: JSON.parse(await readFile(join(projectPath, PACKAGE), 'utf8')) };
  return managerOf(stack?.packageManagers, { json, hasFile: ctx.hasFile })?.id;
}

// El reporte del comando, o null si no se pudo obtener. El código de salida no cuenta: con avisos es 1.
async function measure(audit, projectPath, capture) {
  const [command, ...args] = audit.split(' ');
  try {
    return parseAudit((await capture({ command, args: [...args, '--json'] }, { cwd: projectPath, timeoutMs: AUDIT_TIMEOUT_MS })).stdout);
  } catch { return null; }
}

/** Audita `projectPath` y devuelve las líneas a mostrar. `capture` corre un comando y devuelve `{ stdout }`. En dry-run solo describe. */
export async function runAuditStep(projectPath, { want, dryRun, capture = captureOutput }) {
  if (!want) return [];
  if (dryRun) return [t('initAuditDry')];
  if (!existsSync(join(projectPath, PACKAGE))) return [];
  // Un package.json ilegible no dice su gestor: se intenta con npm, que contará lo que pasa.
  const id = await managerIdOf(projectPath).catch(() => undefined);
  if (MANUAL[id]) return [t('initAuditManual', MANUAL[id])];
  const audit = MEASURED[id] || NPM;
  const counts = await measure(audit, projectPath, capture);
  if (!counts) return [t('initAuditFailed', audit)];
  return [SEVERITIES.some((key) => counts[key] > 0) ? t('initAuditFound', counts, audit) : t('initAuditClean', audit)];
}

/** El paso tal como lo muestra `chalc init`. `print` es para tests. */
export async function printInitAudit(dest, options, print) {
  printStepLines(await runAuditStep(dest, options), options.dryRun, print);
}
