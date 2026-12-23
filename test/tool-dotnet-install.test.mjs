// Spec 048, T3 (R1, R2, R3, R5, R6) — el comando de instalación de mutación de .NET es UNO, sin shell,
// con versión exacta según el .NET al que apunta el proyecto.
//
// Antes era `dotnet new tool-manifest && dotnet tool install dotnet-stryker`: el paso de `init` lo lanza sin
// shell y el `&&` llegaba a `dotnet` como argumento. Además instalaba «la última», y dotnet-stryker 5 exige
// el runtime de .NET 10 mientras que la línea 4 corre con el de .NET 8.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { loadToolTable, resolveStack, resolveTools, TOOLS_DIR } from '../lib/tooltable.mjs';
import { resolve as resolveRule } from '../lib/toolrules.mjs';
import { installStep } from '../lib/mutationsetup.mjs';
import { renderMutationSkill } from '../lib/toolskill.mjs';
import { detectGateConfig } from '../lib/gatedetect.mjs';
import { detectContext } from '../lib/detect.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const LINE5 = 'dotnet tool install dotnet-stryker --version 5.2.0 --create-manifest-if-needed';
const LINE4 = 'dotnet tool install dotnet-stryker --version 4.16.0 --create-manifest-if-needed';
const LINE4_NET9 = `${LINE4} --allow-roll-forward`;

const csproj = (framework, tag = 'TargetFramework') =>
  `<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <${tag}>${framework}</${tag}>\n  </PropertyGroup>\n</Project>\n`;

async function project(t, files) {
  const dir = await tempDir(t, 'chalc-048-net-');
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, ...rel.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
  return dir;
}

async function toolsFor(t, files) {
  const dir = await project(t, files);
  const ctx = await detectContext(dir);
  const stacks = await loadToolTable();
  const stack = resolveStack(stacks, ctx);
  return { dir, stacks, stack, tools: await resolveTools(stack, dir, ctx) };
}
const installFor = async (t, files) => (await toolsFor(t, files)).tools.mutation.install;

const dotnetCatalog = async () => JSON.parse(await readFile(join(TOOLS_DIR, 'dotnet.json'), 'utf8'));

// ── R3: la versión según el .NET del proyecto ─────────────────────────────────────────────────────

test('R3 — un proyecto que apunta a .NET 10 recibe la línea 5', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': csproj('net10.0') }), LINE5);
});

test('R3 — un proyecto que apunta a .NET 8 recibe la línea 4', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': csproj('net8.0') }), LINE4);
});

test('R3 — un proyecto que apunta a .NET 9 recibe la línea 4 con permiso para usar un runtime más nuevo', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': csproj('net9.0') }), LINE4_NET9);
});

test('R3 — versiones futuras de dos cifras (.NET 11, 12) siguen en la línea más nueva', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': csproj('net11.0') }), LINE5);
  assert.equal(await installFor(t, { 'App.csproj': csproj('net12.0') }), LINE5);
});

test('R3 — varios destinos (`TargetFrameworks`) también se leen', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': csproj('net8.0;net10.0', 'TargetFrameworks') }), LINE5);
});

test('R3 — `net1.0` o `netstandard2.1` no se confunden con .NET 10', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': csproj('net1.0') }), LINE4);
  assert.equal(await installFor(t, { 'App.csproj': csproj('netstandard2.1') }), LINE4);
});

test('R3 — el proyecto con la solución en la raíz y los `.csproj` en `src/<capa>/` se lee igual', async (t) => {
  // Es lo que crea `chalc init dotnet` con arquitectura por capas: `App.sln` y `src/Api/App.Api.csproj`.
  assert.equal(await installFor(t, { 'App.sln': '', 'src/Api/App.Api.csproj': csproj('net10.0') }), LINE5);
});

test('R3 — un `.csproj` un nivel por debajo de la raíz también cuenta', async (t) => {
  assert.equal(await installFor(t, { 'App.sln': '', 'Api/Api.csproj': csproj('net10.0') }), LINE5);
});

test('R3 — sin `.csproj` legible (solo la solución) se elige la que menos exige', async (t) => {
  assert.equal(await installFor(t, { 'App.sln': '' }), LINE4);
});

test('R3 — un `.csproj` sin destino declarado se trata como desconocido', async (t) => {
  assert.equal(await installFor(t, { 'App.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>\n' }), LINE4);
});

test('R3 — una carpeta llamada como un `.csproj` no rompe la lectura', async (t) => {
  const dir = await project(t, { 'App.sln': '', 'Raro.csproj/nota.txt': 'x' });
  const ctx = await detectContext(dir);
  const stack = resolveStack(await loadToolTable(), ctx);
  assert.equal((await resolveTools(stack, dir, ctx)).mutation.install, LINE4);
});

// ── R1, R2: un solo comando, ejecutable sin shell, con versión exacta ─────────────────────────────

test('R1 — el comando resuelto es un paso ejecutable sin shell en los tres casos', async (t) => {
  for (const framework of ['net8.0', 'net9.0', 'net10.0']) {
    const install = await installFor(t, { 'App.csproj': csproj(framework) });
    const step = installStep(install);
    assert.ok(step, `${framework}: ${install}`);
    assert.equal(step.command, 'dotnet');
    assert.deepEqual(step.args.slice(0, 3), ['tool', 'install', 'dotnet-stryker']);
    assert.ok(step.args.includes('--create-manifest-if-needed'), 'tiene que crear el manifiesto si falta');
  }
});

test('R2 — la versión va como `--version x.y.z`, nunca un rango ni «la última»', async (t) => {
  for (const framework of ['net8.0', 'net9.0', 'net10.0']) {
    const { args } = installStep(await installFor(t, { 'App.csproj': csproj(framework) }));
    assert.match(args[args.indexOf('--version') + 1], /^\d+\.\d+\.\d+$/, framework);
  }
});

test('R1 — el resto del bloque de mutación de .NET no cambia', async (t) => {
  const { tools } = await toolsFor(t, { 'App.csproj': csproj('net10.0') });
  assert.deepEqual(tools.mutation, {
    tool: 'stryker-net',
    command: 'dotnet stryker',
    report: 'StrykerOutput/**/reports/mutation-report.json',
    format: 'elements',
    install: LINE5,
    probe: '.config/dotnet-tools.json',
    scopeFlag: '--mutate',
    scopeSpan: 'braces',
    scopeJoin: 'repeat',
    projectFlag: '--project'
  });
  assert.equal(tools.test, 'dotnet test');
});

// ── R6: las versiones en un único lugar ───────────────────────────────────────────────────────────

test('R6 — el catálogo declara las versiones con etiqueta exacta, .NET mínimo y fecha', async () => {
  const { versions } = (await dotnetCatalog()).mutation;
  assert.ok(Array.isArray(versions) && versions.length > 0, 'falta mutation.versions');
  for (const entry of versions) {
    assert.match(entry.id, /^\w+$/, 'cada versión se nombra con un id');
    assert.match(entry.tag, /^\d+\.\d+\.\d+$/);
    assert.ok(Number.isInteger(entry.dotnet), `.NET mínimo no entero en ${entry.tag}`);
    assert.match(entry.published, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('R6 — fuera de esa lista, el archivo no lleva ningún número de versión de la herramienta', async () => {
  const catalog = await dotnetCatalog();
  const { versions, ...rest } = catalog.mutation;
  assert.ok(!/\d+\.\d+\.\d+/.test(JSON.stringify(rest)), 'versión escrita fuera de mutation.versions');
});

test('R6 — un marcador que nombra una versión inexistente no deja un comando a medias', () => {
  const rule = {
    rule: 'bySignal', signal: 's', versions: [{ id: 'a', tag: '1.0.0' }],
    cases: [], default: { install: 'tool --version {version:zzz}' }
  };
  const out = resolveRule(rule, { json: {}, signals: { s: '' }, deps: {}, entries: [] });
  assert.equal(out.install, 'tool --version ', 'sin versión, nunca el marcador crudo');
});

test('R6 — bySignal compone cada caso sobre una base común y rellena la versión que nombra', () => {
  const rule = {
    rule: 'bySignal', signal: 's',
    versions: [{ id: 'nueva', tag: '2.0.0' }, { id: 'vieja', tag: '1.5.0' }],
    base: { tool: 't', command: 'run' },
    cases: [{ match: 'X', value: { install: 'get t --version {version:nueva}' } }],
    default: { install: 'get t --version {version:vieja}' }
  };
  const facts = (text) => ({ json: {}, signals: { s: text }, deps: {}, entries: [] });
  assert.deepEqual(resolveRule(rule, facts('X')), { tool: 't', command: 'run', install: 'get t --version 2.0.0' });
  assert.deepEqual(resolveRule(rule, facts('')), { tool: 't', command: 'run', install: 'get t --version 1.5.0' });
});

test('R6 — un bySignal sin base ni versiones (los demás stacks) se resuelve como antes', () => {
  const rule = { rule: 'bySignal', signal: 's', cases: [{ match: 'X', value: 'pytest' }], default: { command: 'c' } };
  const facts = (text) => ({ json: {}, signals: { s: text }, deps: {}, entries: [] });
  assert.equal(resolveRule(rule, facts('X')), 'pytest');
  assert.deepEqual(resolveRule(rule, facts('')), { command: 'c' });
});

// ── R5: el mismo comando en el portón y en la skill ───────────────────────────────────────────────

test('R5 — la config del portón lleva el comando resuelto para ESTE proyecto', async (t) => {
  const dir = await project(t, { 'App.csproj': csproj('net9.0') });
  assert.equal((await detectGateConfig(dir)).mutation.install, LINE4_NET9);
});

test('R5 — la sección del repo en la skill muestra ese mismo comando', async (t) => {
  const { stacks, stack, tools } = await toolsFor(t, { 'App.csproj': csproj('net8.0') });
  const out = renderMutationSkill('{{MY_STACK}}', { stacks, stack, tools });
  assert.ok(out.includes(`\`${LINE4}\``), out);
});

test('R5 — la tabla general de la skill muestra un comando completo, sin marcadores ni `&&`', async () => {
  const out = renderMutationSkill('{{TOOL_TABLE}}', { stacks: await loadToolTable() });
  const row = out.split('\n').find((line) => line.startsWith('| .NET / C# |'));
  assert.ok(row.includes(`\`${LINE5}\``), row);
  assert.ok(!row.includes('{version') && !row.includes('&&'), row);
});

// ── los ayudantes que componen el comando ─────────────────────────────────────────────────────────

test('R6 — rellenar versiones solo toca los campos de texto y aguanta una regla sin lista', async () => {
  const { fillVersions } = await import(new URL('../lib/toolversion.mjs', import.meta.url).href);
  assert.deepEqual(fillVersions({ install: 'x {version:a} y {version:a}', n: 5, list: ['{version:a}'] }, [{ id: 'a', tag: '1.2.3' }]),
    { install: 'x 1.2.3 y 1.2.3', n: 5, list: ['{version:a}'] });
  assert.deepEqual(fillVersions({ install: 'x {version:a}' }, undefined), { install: 'x ' });
});

test('R5 — la tabla de la skill no inventa herramienta para una regla sin casos ni para una regla desconocida', () => {
  const sinCasos = { id: 'a', label: 'Sin casos', mutation: { rule: 'bySignal', signal: 's', base: { command: 'no-debe-salir', format: 'elements' } } };
  const rara = { id: 'b', label: 'Regla rara', mutation: { rule: 'otra', cases: [{ value: { command: 'tampoco', format: 'elements' } }] } };
  const out = renderMutationSkill('{{TOOL_TABLE}}', { stacks: [sinCasos, rara] });
  assert.ok(!out.includes('no-debe-salir') && !out.includes('tampoco'), out);
  assert.ok(out.includes('| Sin casos | — | — |') && out.includes('| Regla rara | — | — |'), out);
});
