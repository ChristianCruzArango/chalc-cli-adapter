// journey.mjs — recorrer una feature ya integrada (spec 049, R14). Responsabilidad ÚNICA: volver a correr las
// sondas de TODAS sus specs sobre lo que quedó junto, y contar qué pasó. Razón de cambio: qué es recorrer.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Cada spec se probó sola, en su worktree, y ese resultado lo produjo quien escribió el código. Aquí lo repite otro,
// con todo unido: es lo que descubre dos specs que se estorban, y un resultado que nadie obtuvo de verdad.
//
// Tres salidas, como las sondas: 0 limpio, 1 alguna falla, 2 NO SE PUDO EJECUTAR (también si se llamó mal: un 1
// diría que algo se probó).

import { join } from 'node:path';
import { launchBrowser } from '../../design/lib/launch.mjs';
import { textOf } from '../../probe/lib/i18n.mjs';
import { loadProbes, openBrowser, runProbes } from '../../probe/lib/specrun.mjs';
import { option } from './cliargs.mjs';
import { git } from './git.mjs';
import { intDir } from './integration.mjs';
import { hasProbes } from './journeycheck.mjs';
import { clearJourney, journeyRel, saveJourney } from './journeyfile.mjs';
import { appendEvent, readStatus } from './ledger.mjs';

const CANNOT_RUN = 2;

// Las sondas de cada spec: { spec, probes }, { spec, refusal }, o solo { spec } si no tiene.
async function loadAll(probing, feature) {
  const loaded = [];
  for (const { spec } of feature.specs) loaded.push({ spec, ...(hasProbes(probing.main, feature.feature, spec) ? await loadProbes(probing, spec) : {}) });
  return loaded;
}

// Corre lo cargado de UNA spec. `results` son sus sondas con lo que se esperaba y lo que se vio.
async function walk(probing, { spec, probes, refusal }, opened) {
  if (!probes && !refusal) return { spec, status: 'no-probes', results: [] };
  const reason = refusal || (probes.ui.length ? opened.refusal : '');
  if (reason) return { spec, status: 'cannot-run', results: [], reason };
  const { plain, flows } = await runProbes(probing, probes, opened.browser);
  const results = [...plain, ...flows];
  return { spec, status: results.every((r) => r.ok) ? 'clean' : 'failed', results };
}

// Recorre todas las specs con UN navegador, y solo si alguna lo necesita.
async function walkAll(probing, feature) {
  const loaded = await loadAll(probing, feature);
  const opened = loaded.some((one) => one.probes?.ui.length) ? await openBrowser(probing) : { browser: null };
  const walked = [];
  try { for (const one of loaded) walked.push(await walk(probing, one, opened)); } finally { await opened.browser?.close(); }
  return walked;
}

const failuresOf = (results) => results.filter((r) => !r.ok).length;
// Lo que se guarda de una spec: qué sonda, de qué requisito, y si cumplió.
const recordOf = ({ spec, status, results }) => ({ spec, status, failures: failuresOf(results), probes: results.map(({ name, kind, req = '', ok }) => ({ name, kind, req, ok })) });

/**
 * Recorre `feature` (la del estado) en su worktree de integración y guarda el resultado. Devuelve { refusal } si no
 * se pudo, o { file, result, walked }: `walked` lleva además las diferencias de cada sonda, que no se guardan.
 */
export async function runJourney(ctx, feature) {
  const name = feature.feature;
  const dir = await intDir(ctx.root, name);
  // El commit se lee antes de correr nada: si alguien une algo mientras tanto, el recorrido queda viejo.
  const commit = git(dir, ['rev-parse', 'HEAD']).out;
  if (!commit) return { refusal: ctx.t.journey.noWorktree(dir) };
  // Lo que se recorre tiene que ser ESE commit: con archivos modificados el resultado nombraría un código que no se probó.
  if (git(dir, ['status', '--porcelain', '--untracked-files=no']).out) return { refusal: ctx.t.journey.dirty(dir) };
  // El anterior se quita antes: si este se corta a la mitad, no queda uno que parezca de ahora.
  if (!await clearJourney(dir, name)) return { refusal: ctx.t.journey.unsafeEvidence(journeyRel(name)) };
  const { launch = launchBrowser, flowOptions = {} } = ctx.probes || {};
  const walked = await walkAll({ root: dir, main: ctx.root, t: textOf(ctx.lang), launch, flowOptions, allowRemote: ctx.args.includes('--allow-remote') }, feature);
  const specs = walked.map(recordOf);
  const result = { feature: name, commit, failures: specs.reduce((sum, spec) => sum + spec.failures, 0), specs };
  if (!await saveJourney(dir, result)) return { refusal: ctx.t.journey.unsafeEvidence(journeyRel(name)) };
  return { file: join(dir, ...journeyRel(name).split('/')), result, walked };
}

// Una línea por spec y, debajo, cada diferencia con su sonda y su requisito.
function specLines(ctx, { spec, status, results, reason }) {
  const t = ctx.t.journey;
  if (status === 'no-probes') return [t.noProbes(spec)];
  if (status === 'cannot-run') return [t.cannotRun(spec, reason)];
  if (status === 'clean') return [t.clean(spec, results.length)];
  const { mismatch } = textOf(ctx.lang);
  const detail = results.flatMap((r) => r.mismatches.map((m) => mismatch(`${spec} · ${r.name}${r.req ? ` (${r.req})` : ''}`, m)));
  return [t.failed(spec, failuresOf(results), results.length), ...detail];
}

// El cierre del resumen: qué quedó mal, o que no quedó nada.
function verdictLines(t, { feature, failures }, notRun) {
  if (!failures && !notRun) return [t.allClean(feature)];
  return [...(failures ? [t.someFail(feature, failures)] : []), ...(notRun ? [t.incomplete(feature, notRun)] : [])];
}

// Por qué no se puede recorrer `name` ahora, o ''.
function whyNot(ctx, name, feature) {
  if (!name) return ctx.t.journey.usage;
  if (!feature) return ctx.t.problems['unknown-feature'](name);
  const open = feature.specs.find((s) => s.state !== 'integrated');
  return open || !feature.specs.length ? ctx.t.problems['not-integrated'](open?.spec || name) : '';
}

/** `team.mjs journey --feature <nombre> [--allow-remote]`. Devuelve 0 limpio, 1 alguna sonda falla, 2 no se pudo ejecutar. */
export async function journeyFeature(ctx) {
  const name = option(ctx.args, '--feature');
  const feature = (await readStatus(ctx.root, { now: ctx.now })).features.find((f) => f.feature === name);
  const refused = whyNot(ctx, name, feature);
  const ran = refused ? { refusal: refused } : await runJourney(ctx, feature);
  if (ran.refusal) { ctx.write(ran.refusal); return CANNOT_RUN; }
  const { result, walked } = ran;
  const notRun = walked.filter((one) => one.status === 'cannot-run').length;
  await appendEvent(ctx.root, { type: 'journey', feature: name, commit: result.commit, failures: result.failures, notRun }, { now: ctx.now });
  const t = ctx.t.journey;
  for (const line of [t.title(name, result.commit.slice(0, 10)), ...walked.flatMap((one) => specLines(ctx, one)), ...verdictLines(t, result, notRun), t.savedIn(ran.file)]) ctx.write(line);
  if (result.failures) return 1;
  return notRun ? CANNOT_RUN : 0;
}
