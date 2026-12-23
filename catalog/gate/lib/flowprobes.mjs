// flowprobes.mjs — las sondas de interfaz como parte de la spec (spec 049, R1, R20). Responsabilidad ÚNICA: exigir
// que una spec con interfaz traiga las sondas de su flujo y que cada una pruebe un requisito que existe. Razón de
// cambio: qué se le pide a los flujos de una spec.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: se regenera al equipar el repo.
//
// PURO, pero vive fuera de `coherence.mjs` porque, como `plancode.mjs`, necesita saber si la spec está aprobada.

import { surfaceOf } from './designspec.mjs';
import { parseProbes } from './probes.mjs';
import { RULES } from './rules.mjs';
import { linesOf, requirementsIn } from './specparse.mjs';

// La línea donde se declara la sonda `name`; si no se localiza (el JSON la escribe de otra forma), la primera.
function lineOf(text, name) {
  const quoted = JSON.stringify(name);
  return Math.max(1, linesOf(text).findIndex((line) => line.includes('"name"') && line.includes(quoted)) + 1);
}

/**
 * Los problemas de las sondas ui de `{ dir, files, seal, approved }` (lo que junta `specFacts`).
 *
 * A QUÉ SPECS SE LES EXIGE (el mismo criterio que `planCodeProblems`):
 * - Sello VIGENTE: no se comprueba nada; el usuario aprobó esa spec tal como está.
 * - Sello ANTERIOR (aprobada alguna vez y editada después): no se exige que haya sondas, pero las que haya cuadran.
 * - Sin sello: todo.
 */
export function flowProbesProblems({ dir, files, seal = null, approved = false }) {
  if (!dir || approved) return [];
  const text = files['probes.json'] ?? '';
  const { ui, problem } = parseProbes(text);
  // Un archivo que no se entiende ya lo reporta `probesProblems`.
  if (text.trim() && problem) return [];
  const file = `${dir}/probes.json`;
  if (!ui.length) {
    const required = !seal && surfaceOf(files['plan.md']).includes('ui');
    return required ? [{ file, line: 1, rule: RULES.flowProbesMissing, data: {} }] : [];
  }
  // Sin spec.md no hay contra qué comparar, y su falta ya se reporta.
  if (!files['spec.md']) return [];
  const declared = new Set(requirementsIn(files['spec.md']).map((requirement) => requirement.id));
  return ui.filter(({ req }) => !declared.has(req))
    .map(({ name, req }) => ({ file, line: lineOf(text, name), rule: RULES.probeUnknownRequirement, data: { id: req, name } }));
}
