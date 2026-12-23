// flowshape.mjs — la forma de una sonda de interfaz (spec 049, R1). Responsabilidad ÚNICA: decir si un flujo de
// `probes.json` solo usa pasos y comprobaciones que existen, con sus campos exactos. Razón de cambio: qué puede
// hacer o comprobar un flujo.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: se regenera al equipar el repo.
//
// PURO. Las listas son CERRADAS: ni un paso con código, ni un campo de más. La sonda queda sellada al aprobar la
// spec, así que una errata tiene que saltar aquí y no cuando ya no se puede corregir.

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isString = (value) => typeof value === 'string';
const filled = (value) => isString(value) && value.trim() !== '';
const isCount = (value) => Number.isInteger(value) && value >= 0;

/** Las teclas que un paso `press` puede pulsar. Para escribir texto está `fill`. */
export const PRESS_KEYS = Object.freeze(['Enter', 'Tab', 'Escape', 'Space', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

// Cada forma: sus campos, ni uno más ni uno menos, con lo que vale en cada uno.
const STEPS = [
  { goto: filled }, { click: filled }, { fill: filled, value: isString }, { press: (value) => PRESS_KEYS.includes(value) }, { wait: filled }
];
const CHECKS = [
  { text: filled, contains: filled }, { text: filled, equals: isString }, { visible: filled }, { hidden: filled },
  { url: filled }, { value: filled, equals: isString }, { count: filled, equals: isCount }
];
const FIELDS = ['name', 'req', 'url', 'steps', 'expect'];

const fits = (item, shape) => Object.keys(item).length === Object.keys(shape).length && Object.keys(shape).every((key) => shape[key](item[key]));
const known = (item, shapes) => isObject(item) && shapes.some((shape) => fits(item, shape));
// La posición (desde 1) del primer elemento que no encaja en ninguna forma, o 0.
const firstBad = (items, shapes) => items.findIndex((item) => !known(item, shapes)) + 1;

/** Por qué los pasos y las comprobaciones de la sonda `probe`, ya con nombre `name`, no valen; o ''. */
export function flowProblem(probe, name) {
  const extra = Object.keys(probe).find((key) => !FIELDS.includes(key));
  if (extra) return `unknown-field:${name}.${extra}`;
  const steps = probe.steps ?? [];
  if (!Array.isArray(steps)) return `bad-steps:${name}`;
  const step = firstBad(steps, STEPS);
  if (step) return `bad-step:${name}#${step}`;
  if (!Array.isArray(probe.expect) || !probe.expect.length) return `no-expect:${name}`;
  const check = firstBad(probe.expect, CHECKS);
  return check ? `bad-expect:${name}#${check}` : '';
}
