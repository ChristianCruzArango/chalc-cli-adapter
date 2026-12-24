// index.mjs — registro de adaptadores de asistentes soportados (spec 044, R9–R11).
// Responsabilidad ÚNICA: resolver el adaptador correspondiente a un nombre de `target` sin
// exponer propiedades heredadas del prototipo. Razón de cambio: añadir o retirar un asistente.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/assistants/`. No edites aquí: se regenera al equipar el repo.

import { antigravity } from './antigravity.mjs';
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';
import { copilot } from './copilot.mjs';
import { cursor } from './cursor.mjs';

const ADAPTERS = Object.freeze({ claude, codex, cursor, copilot, antigravity });

/** Ids de los asistentes soportados: la lista cerrada de `--assistant`. */
export const ASSISTANT_IDS = Object.freeze(Object.keys(ADAPTERS));

/** Devuelve el adaptador del asistente `target`, o `null` si no existe o es una clave reservada. */
export function assistantFor(target) {
  return typeof target === 'string' && Object.hasOwn(ADAPTERS, target) ? ADAPTERS[target] : null;
}
