// evalstools.mjs — asistentes y proveedor de IA en el tablero (spec 044, R50–R53). Responsabilidad ÚNICA: decir
// qué hay instalado y configurado, y validar la elección de una acción POST. Nada de aquí lleva rutas absolutas ni
// la key, y el tablero no tiene forma de recibirla. Razón de cambio: qué puede elegir el usuario en la aprobación.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { ASSISTANT_IDS } from '../../evals/lib/assistants/index.mjs';
import { availableAssistants } from '../../evals/lib/available.mjs';
import { graderName, sameGrader } from '../../evals/lib/graders.mjs';
import { readPastRuns } from '../../evals/lib/plan.mjs';
import { providerInfo, readProvider } from '../../evals/lib/providerconfig.mjs';
import { toolFlags } from '../../evals/lib/toolargs.mjs';
import { chooseTools } from '../../evals/lib/toolchoice.mjs';
import { visibleTo } from '../../evals/lib/visibility.mjs';
import { readProject } from './project.mjs';

/** Lo que se enseña antes de pulsar nada: `{ assistants: [{ id, equipped, installed }], provider }`. */
export async function aiToolsOf(root, env = process.env) {
  const { target } = await readProject(root);
  const [assistants, provider] = await Promise.all([availableAssistants(root, { target, env }), readProvider({ env, root })]);
  return { assistants, provider: providerInfo(provider) };
}

function chosenFrom({ assistant, provider }) {
  if (assistant !== undefined && !ASSISTANT_IDS.includes(assistant)) return { error: { error: 'unknown-assistant' } };
  // Solo se acepta «sí»: qué proveedor, con qué modelo y key, lo dice la configuración del usuario.
  if (![undefined, false, true].includes(provider)) return { error: { error: 'no-provider' } };
  return { assistant, provider: provider === true };
}

async function optionsFor({ root, env }, { runs, itemOf }) {
  const tools = await aiToolsOf(root, env);
  if (!runs) return tools;
  const seen = visibleTo(await itemOf());
  // El equipado se ofrece siempre: conserva el comportamiento de una corrida normal.
  return { ...tools, assistants: tools.assistants.map((a) => ({ ...a, visible: a.equipped || seen.includes(a.id) })) };
}

/**
 * La elección de `body` (`assistant`, `provider: true`) para una acción. `{ error }` con el cuerpo de la respuesta, o
 * `{ assistant, flags, seal, tools, history }`: `assistant` es quien hace el trabajo, `flags` va al terminal, `seal`
 * entra en la huella de la aprobación y `history(model)` da las corridas comparables para estimar el coste.
 */
export async function toolsForAction(ctx, body, { runs, itemOf }) {
  const picked = chosenFrom(body);
  if (picked.error) return picked;
  const { root, env } = ctx;
  const { target } = await readProject(root);
  const choice = await chooseTools({ root, env, target, runs, itemOf, ...picked });
  if (!choice.ok) {
    const { ok, ...error } = choice;
    return { error };
  }
  const { adapter, reviewer, provider, missing } = choice;
  const tools = {
    ...await optionsFor(ctx, { runs, itemOf }), runs, missing, usesProvider: picked.provider, assistant: picked.assistant ?? target
  };
  return {
    assistant: adapter.id, flags: toolFlags(picked), tools,
    seal: provider ? [provider.id, provider.model, provider.baseURL] : null,
    history: (model) => readPastRuns(root, adapter.id, (run) => sameGrader(run, graderName(reviewer ?? adapter, model)))
  };
}
