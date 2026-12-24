// toolchoice.mjs — con qué se hace una acción (spec 044, R50–R52). Responsabilidad ÚNICA: decidir qué asistente
// corre y quién redacta o califica, a partir del equipado y de lo que el usuario eligió. Nunca cambia solo: si el
// equipado falta, lo dice y ofrece alternativas. CLI y tablero comparten esta decisión.
// Razón de cambio: las reglas para elegir herramienta.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { assistantFor } from './assistants/index.mjs';
import { availableAssistants, installedAdapter } from './available.mjs';
import { readProvider } from './providerconfig.mjs';
import { providerAssistant } from './textprovider.mjs';
import { lookupPlace, visibleTo } from './visibility.mjs';

const reject = (error, extra) => ({ ok: false, error, ...extra });

// El asistente elegido a mano: de la lista cerrada, instalado y, si va a correr, que vea el elemento.
async function chosenAssistant({ root, env, target, runs, itemOf }, id) {
  if (!assistantFor(id)) return reject('unknown-assistant', { assistant: id });
  const adapter = await installedAdapter(root, id, { env });
  if (!adapter) return reject('assistant-missing', { assistant: id });
  if (runs && id !== target) {
    const item = await itemOf();
    if (!item) return reject('unknown-item');
    if (!visibleTo(item).includes(id)) return reject('not-visible', { assistant: id, where: lookupPlace(id, item.kind) });
  }
  return { ok: true, adapter, missing: false };
}

// El equipado se conserva aunque falte: el plan se puede ver, pero no confirmar.
async function equippedAssistant({ root, env, target, injected }) {
  if (injected) return { ok: true, adapter: injected, missing: false };
  const adapter = assistantFor(target);
  if (!adapter) return reject('no-assistant');
  const installed = await installedAdapter(root, target, { env });
  return { ok: true, adapter: installed ?? adapter, missing: !installed };
}

/**
 * `options`: `{ root, env, home, target, injected, assistant, provider, runs, itemOf }`. `runs` es si la acción corre
 * al asistente sobre el proyecto; `itemOf()` da el elemento con sus rutas. Devuelve `{ ok, adapter, missing,
 * reviewer?, provider? }`: `adapter` hace el trabajo y `reviewer`, si se eligió el proveedor, redacta o califica.
 */
export async function chooseTools(options) {
  const { root, env, home, assistant, runs } = options;
  if (options.provider && assistant !== undefined && !runs) return reject('conflict');
  const provider = options.provider ? await readProvider({ env, home, root }) : null;
  if (provider && provider.status !== 'ok') return reject('no-provider', { status: provider.status });
  const reviewer = provider ? providerAssistant(provider) : undefined;
  if (provider && !runs) return { ok: true, adapter: reviewer, missing: false, provider };
  const chosen = assistant === undefined ? await equippedAssistant(options) : await chosenAssistant(options, assistant);
  return chosen.ok && provider ? { ...chosen, reviewer, provider } : chosen;
}

/** Asistentes instalados que servirían en lugar del equipado; para correr, solo los que ven el elemento. */
export async function alternatives({ root, env, target, runs, itemOf }) {
  const list = (await availableAssistants(root, { target, env })).filter((a) => a.installed && !a.equipped).map((a) => a.id);
  if (!runs || !list.length) return list;
  const item = await itemOf();
  return item ? list.filter((id) => visibleTo(item).includes(id)) : [];
}
