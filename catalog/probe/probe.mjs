// probe.mjs — las sondas de una spec en la línea de comandos (specs 041, 049). Responsabilidad ÚNICA: recibir el
// comando, ejecutar las sondas, guardar el resultado y fijar el código de salida. Razón de cambio: qué comandos hay.
//
// Este archivo lo emite chalc dentro de `.chalc/probe/`. Se ejecuta con `node .chalc/probe.mjs` y se REGENERA al
// equipar el repo: no lo edites. Las sondas viven en `probes.json`, dentro de la carpeta de cada spec.
//
// Tres salidas, como la medición de interfaz: 0 cumplen, 1 alguna falla, 2 NO SE PUDO EJECUTAR.

import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launchBrowser } from '../design/lib/launch.mjs';
import { textOf } from './lib/i18n.mjs';
import { loadProbes, openBrowser, runProbes } from './lib/specrun.mjs';

export const OUT_REL = '.chalc/probe-out';
export const CANNOT_RUN = 2;

const option = (args, name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] || '' : ''; };

async function languageOf(root) {
  try { return JSON.parse(await readFile(join(root, '.chalc', 'gate.json'), 'utf8')).language || 'en'; } catch { return 'en'; }
}

// El commit que se sondeó, o '' fuera de un repo de git.
function headOf(root) {
  const run = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true });
  return run.status === 0 ? run.stdout.trim() : '';
}

/** El archivo de la captura de la sonda `index`: su posición y su nombre, solo con letras, números y guiones. */
export function shotName(name, index) {
  const slug = name.replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '');
  return `${[index + 1, slug].filter(Boolean).join('-')}.png`;
}

// Las capturas de una corrida anterior no son de esta: se quitan para que nadie las tome por actuales.
async function dropOldShots(dir) {
  for (const name of await readdir(dir)) if (name.endsWith('.png')) await rm(join(dir, name), { force: true });
}

// Guarda las capturas y deja en cada resultado el nombre de la suya ('' si no la hubo), no sus bytes.
async function saveShots(dir, flows) {
  const saved = [];
  for (const [index, { screenshot, ...flow }] of flows.entries()) {
    const file = screenshot ? shotName(flow.name, index) : '';
    if (file) await writeFile(join(dir, file), screenshot);
    saved.push({ ...flow, screenshot: file });
  }
  return saved;
}

async function save(ctx, spec, { plain, flows }) {
  const results = [...plain, ...flows];
  const failures = results.filter((r) => !r.ok).length;
  const dir = join(ctx.root, ...OUT_REL.split('/'));
  await mkdir(dir, { recursive: true });
  await dropOldShots(dir);
  const probes = [...plain, ...await saveShots(dir, flows)];
  await writeFile(join(dir, 'results.json'), JSON.stringify({ commit: headOf(ctx.root), spec, failures, probes }, null, 2) + '\n', 'utf8');
  return failures;
}

async function runCommand(ctx) {
  const spec = option(ctx.args, '--spec').replace(/\\/g, '/').replace(/\/+$/, '');
  if (!spec) { ctx.write(ctx.t.usage); return 1; }
  const { probes, refusal } = await loadProbes(ctx, spec);
  if (refusal) { ctx.write(refusal); return CANNOT_RUN; }
  // Antes de correr nada: sin navegador no se ejecuta media spec ni queda un resultado que parezca limpio.
  const { browser, refusal: unopened } = probes.ui.length ? await openBrowser(ctx) : { browser: null };
  if (unopened) { ctx.write(unopened); return CANNOT_RUN; }
  let ran;
  try { ran = await runProbes(ctx, probes, browser); } finally { await browser?.close(); }
  const results = [...ran.plain, ...ran.flows];
  const failures = await save(ctx, spec, ran);
  for (const r of results.filter((x) => !x.ok)) for (const m of r.mismatches) ctx.write(ctx.t.mismatch(r.name, m));
  ctx.write(failures ? ctx.t.failed(failures, results.length) : ctx.t.clean(results.length));
  ctx.write(ctx.t.savedIn(OUT_REL));
  return failures ? 1 : 0;
}

/** Entrada de línea de comandos. Devuelve el código de salida. `write`, `cwd`, `launch` y `flowOptions` se inyectan en los tests. */
export async function main({ argv = process.argv, cwd = process.cwd(), write = (text) => process.stdout.write(`${text}\n`), launch = launchBrowser, flowOptions = {} } = {}) {
  const [command, ...args] = argv.slice(2);
  const t = textOf(await languageOf(cwd));
  if (command !== 'run') { write(t.usage); return 1; }
  return runCommand({ root: cwd, t, args, write, launch, flowOptions, allowRemote: args.includes('--allow-remote') });
}

// Solo corre cuando se invoca el archivo, no al importarlo desde los tests de chalc.
if (process.argv[1] && /probe\.mjs$/.test(process.argv[1])) process.exit(await main());
