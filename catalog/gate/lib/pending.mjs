// pending.mjs — lo que le falta a `.chalc/gate.json` para poder medir. Responsabilidad ÚNICA: decir qué claves
// siguen sin resolver, mirando los CAMPOS. Razón de cambio: qué campos son imprescindibles para el portón.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// PURO y DERIVADO: se calcula cada vez desde la config, nunca se lee de la lista `pending` que quedó guardada
// al equipar. Con la lista guardada, quien rellenaba `mutation.command` a mano seguía bloqueado hasta volver a
// equipar. Una sola función para chalc (al equipar) y para el advisor (en cada paso): no pueden discrepar.

import { FORMATS } from './mutation.mjs';

const filled = (value) => typeof value === 'string' && value.trim() !== '';

// La misma excepción que aplica la etapa de mutación (`precheck` en mutation.mjs): un stack sin herramienta que
// el portón sepa leer puede declararse no aplicable con `required: false`. Donde SÍ hay parser el interruptor no
// vale, y la etapa bloquearía por falta de comando: ahí sigue pendiente.
const mutationNotApplicable = (mutation) => mutation.required === false && !FORMATS.includes(mutation.format);

/** Las claves de `config` sin resolver: 'test.command' y/o 'mutation.command'. */
export function pendingKeys(config = {}) {
  const pending = [];
  if (!filled(config.test?.command)) pending.push('test.command');
  const mutation = config.mutation || {};
  if (!filled(mutation.command) && !mutationNotApplicable(mutation)) pending.push('mutation.command');
  return pending;
}
