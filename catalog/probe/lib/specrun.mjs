// specrun.mjs — las sondas de UNA spec, de su archivo a su resultado (specs 041, 049). Responsabilidad ÚNICA:
// leerlas, comprobar que se pueden correr y correrlas, sin guardar nada. Razón de cambio: qué hace falta para
// correr las sondas de una spec.
//
// Este archivo lo emite chalc dentro de `.chalc/probe/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Lo usan `probe.mjs run`, que corre una spec y guarda su resultado, y el recorrido del equipo, que corre las de
// toda una feature con un solo navegador. Qué se hace con el resultado lo decide quien llama.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runFlow } from './flow.mjs';
import { targetUrl } from './flowsteps.mjs';
import { parseProbes } from './probes.mjs';
import { localUrl, runApi, runCli } from './run.mjs';

// Las direcciones que visitan las sondas: la de cada una y, en un flujo, la de cada `goto`.
const urlsOf = ({ api, ui }) => [...api.map((probe) => probe.url), ...ui.flatMap(({ url, steps }) => [url, ...steps.filter((step) => step.goto !== undefined).map((step) => targetUrl(step.goto, url))])];

/** Las sondas de `spec` en `root`, listas para correr: { probes }, o { refusal } con el porqué. */
export async function loadProbes({ root, t, allowRemote }, spec) {
  let text;
  try { text = await readFile(join(root, ...spec.split('/'), 'probes.json'), 'utf8'); } catch { return { refusal: t.noProbes(spec) }; }
  const probes = parseProbes(text);
  if (probes.problem) return { refusal: t.malformed(spec, probes.problem) };
  const remote = allowRemote ? null : urlsOf(probes).find((url) => !localUrl(url));
  return remote ? { refusal: t.notLocal(remote) } : { probes };
}

/** El navegador para los flujos: { browser }, o { refusal } si la máquina no tiene o no arranca. Lo cierra quien llama. */
export async function openBrowser({ t, launch }) {
  try {
    const browser = await launch();
    return browser ? { browser } : { refusal: t.noBrowser };
  } catch (error) { return { refusal: t.browserFailed(error.message) }; }
}

/** Corre todas las sondas, en orden: { plain, flows }. `browser` es null cuando no hay ninguna de interfaz. */
export async function runProbes({ root, allowRemote, flowOptions }, probes, browser) {
  const plain = [];
  const flows = [];
  for (const probe of probes.api) plain.push(await runApi(probe));
  for (const probe of probes.cli) plain.push(await runCli(probe, { cwd: root }));
  for (const probe of probes.ui) flows.push(await runFlow(browser.session, probe, { ...flowOptions, allowRemote }));
  return { plain, flows };
}
