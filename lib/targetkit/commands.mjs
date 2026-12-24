// lib/targetkit/commands.mjs — los comandos de proyecto que chalc deja en todo target. Responsabilidad ÚNICA:
// la lista. Razón de cambio: que aparezca o desaparezca un comando. Así cada target los planea y los escribe
// con una sola llamada, y estrenar un comando no es tocar tres targets.

import { LIVE_COMMAND, liveCommandFile, renderLiveCommand, writeLiveCommand } from './livecommand.mjs';
import { SPEC_COMMAND, specCommandFile, renderSpecCommand, writeSpecCommand } from './speccommand.mjs';
import { TEAMS_COMMAND, teamsCommandFile, renderTeamsCommand, writeTeamsCommand } from './teamscommand.mjs';
import { EVALS_COMMAND, evalsCommandFile, renderEvalsCommand, writeEvalsCommand } from './evalscommand.mjs';

// En el orden en que se listan en el plan.
const COMMANDS = [
  { id: LIVE_COMMAND, file: liveCommandFile, render: renderLiveCommand, write: writeLiveCommand },
  { id: SPEC_COMMAND, file: specCommandFile, render: renderSpecCommand, write: writeSpecCommand },
  { id: TEAMS_COMMAND, file: teamsCommandFile, render: renderTeamsCommand, write: writeTeamsCommand },
  { id: EVALS_COMMAND, file: evalsCommandFile, render: renderEvalsCommand, write: writeEvalsCommand }
];

/** Los comandos `{ id, path }` que `target` escribe en el proyecto. */
export const commandEntries = (target) => COMMANDS
  .map((command) => ({ id: command.id, path: command.file(target) }))
  .filter((entry) => entry.path);

/** Renderiza todos los comandos de `target` sin escribir en disco: `[{ id, path, content }]`. */
export const renderCommands = (target, specLang = '') => COMMANDS
  .map((command) => {
    const rendered = command.render(target, specLang);
    return rendered ? { id: command.id, ...rendered } : null;
  })
  .filter(Boolean);

/** Las líneas `command   <archivo>` del plan de `target`. */
export const commandPlanLines = (target) => COMMANDS.map((command) => `command   ${command.file(target)}`);

/** Escribe todos los comandos de `target` en `projectPath`, en el idioma del spec. Devuelve sus rutas. */
export async function writeCommands(projectPath, target, specLang = '') {
  const written = [];
  for (const command of COMMANDS) written.push(await command.write(projectPath, target, specLang));
  return written;
}
