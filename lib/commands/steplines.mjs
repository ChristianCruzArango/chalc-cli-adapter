// lib/commands/steplines.mjs — cómo se ven en la consola las líneas de un paso de `chalc init`. Responsabilidad
// ÚNICA: el formato. En dry-run es un paso más de lo que se haría; al crear, una viñeta con lo que pasó.

import { c } from './context.mjs';

export function printStepLines(lines, dryRun, print = console.log) {
  for (const line of lines) print(dryRun ? c.dim(`  ▶ ${line}`) : `  ${c.cyan('•')} ${line}`);
}
