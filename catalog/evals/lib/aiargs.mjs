// aiargs.mjs — argumentos de las órdenes de IA del CLI de evals (spec 044, R30, R33, R34, R43). Responsabilidad
// ÚNICA: leer `author`, `improve --ai`, `queries` y `optimize` con sus opciones (`--assistant` y `--provider` las separa antes `toolargs.mjs`) y rechazar lo que no encaja.
// Razón de cambio: qué opciones admite cada orden de IA.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { MAX_CONTEXT_FILES } from './aicontext.mjs';
import { isValidRunId } from './runstore.mjs';

/** Las opciones de una orden de IA, o `null` si los argumentos no son válidos. `--context` se puede repetir. */
export function aiOptions(action, [id, ...args]) {
  if (!id || id.startsWith('-')) return null;
  const options = { id, yes: false };
  const seen = new Set();
  while (args.length) {
    const flag = args.shift();
    if (seen.has(flag)) return null;
    seen.add(flag);
    if (flag === '--yes') options.yes = true;
    else if (action === 'improve-ai' && flag === '--ai') continue;
    else if (action === 'author' && flag === '--context' && args[0] && !args[0].startsWith('-') && seen.delete(flag)) (options.context ??= []).push(args.shift());
    else if (action === 'improve-ai' && flag === '--run' && isValidRunId(args[0])) options.runId = args.shift();
    else if (action === 'optimize' && flag === '--queries' && /^(?:[1-9]|1[0-9]|20)$/.test(args[0])) options.n = Number(args.shift());
    else if (action === 'optimize' && flag === '--iterations' && /^(?:[1-9]|10)$/.test(args[0])) options.maxIterations = Number(args.shift());
    else return null;
  }
  if ((action === 'optimize' && !options.n) || options.context?.length > MAX_CONTEXT_FILES) return null;
  return options;
}
