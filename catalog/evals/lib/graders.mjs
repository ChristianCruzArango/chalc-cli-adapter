// graders.mjs — con qué se calificó una corrida (spec 044, R52). Responsabilidad ÚNICA: el nombre del
// calificador y si dos corridas son comparables por él. Razón de cambio: cómo se identifica a un calificador.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

/** `claude`, `claude:<modelo>` u `openrouter:<modelo>`. */
export function graderName(assistant, model) {
  return assistant.grader ?? (model ? `${assistant.id}:${model}` : assistant.id);
}

/**
 * ¿La corrida se puede comparar con lo que califique `grader`? Una corrida antigua, sin el campo, se calificó con
 * su asistente. Si ahora no hay nada que calificar, el calificador no influye.
 */
export function sameGrader(run, grader) {
  if (!grader) return true;
  return run.grader === undefined ? grader.split(':')[0] === run.assistant : run.grader === grader;
}
