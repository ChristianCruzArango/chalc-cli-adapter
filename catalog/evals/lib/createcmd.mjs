// createcmd.mjs — orden `create` del terminal (spec 044, R42). Responsabilidad ÚNICA: leer los argumentos de
// una eval escrita a mano y crearla con las mismas reglas que el formulario del tablero. Razón de cambio:
// los argumentos de `create` o sus mensajes.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { createManualEval } from './manual.mjs';
import { sanitizeTerminal } from './sanitize.mjs';

const SINGLE = { '--case': 'name', '--prompt': 'prompt', '--expected': 'expected' };

// `--expect` se repite; los demás aparecen una vez. Cualquier otra opción invalida la orden.
function formOf([id, ...args]) {
  if (!id || id.startsWith('-')) return null;
  const form = { expectations: [], files: [], checks: [], usesTarget: true, baseline: true, trials: 1 };
  while (args.length) {
    const flag = args.shift();
    const value = args.shift();
    if (value === undefined) return null;
    if (flag === '--expect') form.expectations.push(value);
    else if (Object.hasOwn(SINGLE, flag) && form[SINGLE[flag]] === undefined) form[SINGLE[flag]] = value;
    else return null;
  }
  if (form.name === undefined || form.prompt === undefined || !form.expectations.length) return null;
  return { id, form: { expected: '', ...form } };
}

/** `create <id> --case <nombre> --prompt <texto> --expect <texto>… [--expected <texto>]`. Sin IA y sin coste. */
export async function createCommand(ctx, relevantTarget) {
  const { t, write } = ctx;
  const parsed = formOf(ctx.args);
  if (!parsed) { write(t.usage); return 1; }
  const found = await relevantTarget(ctx, parsed.id);
  if (!found) return 1;
  const res = await createManualEval({ root: ctx.root, item: found.target, shared: found.shared, form: parsed.form });
  if (res.ok) { write(t.evalWritten(sanitizeTerminal(res.file))); return 0; }
  if (!res.errors) { write(t.draftUnsafe); return 1; }
  for (const e of res.errors) write(t.createErrors[e.code](t.createFields[e.field], e.index === undefined ? undefined : e.index + 1));
  return 1;
}
