// available.mjs — qué asistentes se pueden usar aquí (spec 044, R50). Responsabilidad ÚNICA: decir, por asistente
// soportado, si está equipado e instalado, y dar el adaptador que lanza por la ruta absoluta encontrada.
// Razón de cambio: qué se necesita para dar un asistente por disponible.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { findBinary } from './assistantbin.mjs';
import { ASSISTANT_IDS, assistantFor } from './assistants/index.mjs';

/** `[{ id, equipped, installed }]` en el orden de los asistentes soportados. Sin rutas: se enseña en el tablero. */
export function availableAssistants(root, { target, env } = {}) {
  return Promise.all(ASSISTANT_IDS.map(async (id) => (
    { id, equipped: id === target, installed: await findBinary(assistantFor(id).bin, { env, root }) !== null }
  )));
}

/**
 * El adaptador de `id` que lanza el binario por su ruta absoluta, o `null` si no está instalado. Con el nombre
 * suelto, el sistema podría encontrar antes el de la carpeta donde se corre, que es una copia del proyecto.
 */
export async function installedAdapter(root, id, { env } = {}) {
  const adapter = assistantFor(id);
  const file = adapter && await findBinary(adapter.bin, { env, root });
  return file ? { ...adapter, command: (options) => ({ ...adapter.command(options), file }) } : null;
}
