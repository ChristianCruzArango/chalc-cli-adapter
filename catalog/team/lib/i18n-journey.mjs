// i18n-journey.mjs — los textos del recorrido de una feature en es y en (spec 049). Responsabilidad ÚNICA: lo que
// lee una persona al recorrerla y cuando el cierre lo echa en falta. Razón de cambio: la redacción. Paridad exacta.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.

export const JOURNEY = {
  es: {
    usage: 'Uso: node .chalc/team.mjs journey --feature <nombre> [--allow-remote]   (con la app levantada desde el worktree de integración)',
    title: (feature, commit) => `Recorrido de la feature ${feature} sobre ${commit}`,
    clean: (spec, count) => `  ${spec}: sus ${count} sonda(s) cumplen`,
    failed: (spec, count, total) => `  ${spec}: ${count} de ${total} sonda(s) fallan`,
    cannotRun: (spec, reason) => `  ${spec}: ${reason}`,
    noProbes: (spec) => `  ${spec}: no tiene probes.json, nada que recorrer`,
    allClean: (feature) => `Recorrido limpio: la feature ${feature} cumple todas sus sondas junta.`,
    someFail: (feature, count) => `El recorrido de ${feature} tiene ${count} sonda(s) que fallan: con esto no se cierra.`,
    incomplete: (feature, count) => `El recorrido de ${feature} está incompleto: ${count} spec(s) no se pudieron ejecutar. Con esto no se cierra.`,
    savedIn: (file) => `Resultado en ${file}`,
    noWorktree: (dir) => `No hay un worktree de integración en ${dir}: sin él no hay nada que recorrer (node .chalc/team.mjs integrate lo crea).`,
    dirty: (dir) => `No se pudo ejecutar: hay cambios sin commitear en ${dir}. El recorrido mide un commit: commitea o descarta esos cambios y vuelve a correrlo.`,
    unsafeEvidence: (file) => `No se pudo ejecutar: ${file} no se puede escribir dentro del worktree de integración (¿es un enlace, o su carpeta no es una carpeta?).`,
    missing: (feature) => `La feature ${feature} no tiene un recorrido válido: sus sondas no se han vuelto a correr con todo integrado.`,
    stale: (feature) => `El recorrido de la feature ${feature} es de otro commit: lo integrado cambió después.`,
    failing: (spec, probes) => `El recorrido falla en ${spec}: ${probes}`,
    notRun: (spec) => `El recorrido no pudo ejecutar las sondas de ${spec}.`,
    howToRun: (feature, dir) => `Con la app levantada desde ${dir}, corre: node .chalc/team.mjs journey --feature ${feature}`
  },
  en: {
    usage: 'Usage: node .chalc/team.mjs journey --feature <name> [--allow-remote]   (with the app running from the integration worktree)',
    title: (feature, commit) => `Journey of the feature ${feature} on ${commit}`,
    clean: (spec, count) => `  ${spec}: its ${count} probe(s) pass`,
    failed: (spec, count, total) => `  ${spec}: ${count} of ${total} probe(s) fail`,
    cannotRun: (spec, reason) => `  ${spec}: ${reason}`,
    noProbes: (spec) => `  ${spec}: it has no probes.json, nothing to walk`,
    allClean: (feature) => `Clean journey: the feature ${feature} passes all its probes together.`,
    someFail: (feature, count) => `The journey of ${feature} has ${count} failing probe(s): it cannot be closed like this.`,
    incomplete: (feature, count) => `The journey of ${feature} is incomplete: ${count} spec(s) could not be run. It cannot be closed like this.`,
    savedIn: (file) => `Result in ${file}`,
    noWorktree: (dir) => `There is no integration worktree in ${dir}: without it there is nothing to walk (node .chalc/team.mjs integrate creates it).`,
    dirty: (dir) => `Could not run: there are uncommitted changes in ${dir}. The journey measures a commit: commit or discard those changes and run it again.`,
    unsafeEvidence: (file) => `Could not run: ${file} cannot be written inside the integration worktree (is it a link, or is its folder not a folder?).`,
    missing: (feature) => `The feature ${feature} has no valid journey: its probes have not been run again with everything integrated.`,
    stale: (feature) => `The journey of the feature ${feature} is from another commit: what is integrated changed afterwards.`,
    failing: (spec, probes) => `The journey fails in ${spec}: ${probes}`,
    notRun: (spec) => `The journey could not run the probes of ${spec}.`,
    howToRun: (feature, dir) => `With the app running from ${dir}, run: node .chalc/team.mjs journey --feature ${feature}`
  }
};
