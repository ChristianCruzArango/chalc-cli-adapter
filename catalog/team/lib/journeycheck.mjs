// journeycheck.mjs — qué recorrido exige el cierre de una feature (spec 049, R15, R20). Responsabilidad ÚNICA:
// decir por qué lo integrado todavía no se puede dar por recorrido. Razón de cambio: qué se exige para cerrar.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Solo se exige si alguna spec tiene sondas: una feature sin ellas, o anterior a que existieran, no se bloquea. Y
// vale solo para el commit integrado ACTUAL: cualquier unión posterior puede haber roto lo que se recorrió.

import { git } from './git.mjs';
import { intBranch, intDir } from './integration.mjs';
import { readJourney } from './journeyfile.mjs';

/** ¿Tiene `spec` sondas en lo integrado de `feature`? Lo dice la rama: borrar el archivo del worktree no las quita. */
export const hasProbes = (root, feature, spec) => git(root, ['cat-file', '-e', `refs/heads/${intBranch(feature)}:${spec}/probes.json`]).ok;

const named = (probe) => (probe.req ? `${probe.name} (${probe.req})` : probe.name);

// Por qué `spec` no está recorrida en `journey`: una línea, o ''.
function specProblem(t, journey, spec) {
  const found = journey.specs.find((one) => one.spec === spec);
  const failing = (found?.probes || []).filter((probe) => !probe.ok);
  if (failing.length) return t.failing(spec, failing.map(named).join(', '));
  return found?.status === 'clean' && found.probes.length ? '' : t.notRun(spec);
}

/** Las líneas que explican por qué falta recorrer `feature` (la del estado) y cómo se corre. Vacía: no falta nada. */
export async function journeyProblems(ctx, feature) {
  const name = feature.feature;
  const probed = feature.specs.map((s) => s.spec).filter((spec) => hasProbes(ctx.root, name, spec));
  if (!probed.length) return [];
  const t = ctx.t.journey;
  const dir = await intDir(ctx.root, name);
  const journey = await readJourney(dir, name);
  const lines = [];
  if (!journey) lines.push(t.missing(name));
  else if (journey.commit !== git(dir, ['rev-parse', 'HEAD']).out) lines.push(t.stale(name));
  else lines.push(...probed.map((spec) => specProblem(t, journey, spec)).filter(Boolean));
  return lines.length ? [...lines, t.howToRun(name, dir)] : [];
}
