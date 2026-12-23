// packetreqs.mjs — qué se probó de cada requisito (spec 049, R9). Responsabilidad ÚNICA: cruzar las tareas, sus rojos
// registrados y las sondas con los requisitos que declara la spec. Razón de cambio: qué cuenta como «probado».
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.
//
// PURO. Cuenta hechos, no los juzga: un requisito sin ninguna prueba sale marcado, y quien revisa decide.

import { citationsIn, linesOf, requirementsIn, tasksIn } from '../../gate/lib/specparse.mjs';
import { lastRed, taskKeyOf } from '../../gate/lib/tdd.mjs';

const REQUIREMENT = /\bR\d+\b/g;
const BOX = /^\s*[-*]\s+\[([ xX])\]\s*/;

// Una tarea se nombra por su PRIMERA línea, sin la casilla: es el texto con el que el portón registró su rojo.
function taskFacts(spec, text, reds) {
  const first = linesOf(text)[0];
  const key = taskKeyOf(spec, first.replace(BOX, ''));
  return {
    id: key.slice(spec.length + 1),
    req: [...new Set(citationsIn(text, REQUIREMENT).map(({ id }) => id))],
    red: lastRed(reds, key)?.kind === 'red',
    done: BOX.exec(first)[1] !== ' '
  };
}

/** Las tareas de `tasksText`: [{ id, req, red, done }]. `reds` son los registros de `tdd.jsonl`. */
export const packetTasks = ({ spec, tasksText, reds }) => tasksIn(tasksText).map(({ text }) => taskFacts(spec, text, reds));

/**
 * Los requisitos de `specText`: [{ id, tests, probes, uncovered? }]. `tests` son las tareas hechas con su rojo
 * registrado que trazan a él; `probes`, las sondas en verde que lo prueban. `uncovered` solo está si no hay ninguna.
 */
export function requirementCoverage({ specText, tasks, probes }) {
  return requirementsIn(specText).map(({ id }) => {
    const tests = tasks.filter((task) => task.done && task.red && task.req.includes(id)).length;
    const passed = probes.filter((probe) => probe.ok === true && probe.req === id).length;
    return { id, tests, probes: passed, ...(tests || passed ? {} : { uncovered: true }) };
  });
}
