// Spec 047, T3 (R1, R2, R4, R5, R6) — el comando de instalación de la herramienta de mutación lleva
// versión exacta, la misma en el núcleo y en su runner, y se guarda exacta.
//
// Antes el comando era `npm i -D @stryker-mutator/core @stryker-mutator/<runner>`: instalaba «la última»
// (publicada cuatro días antes en la prueba que motivó la spec) y la dejaba con `^` en `package.json`.
//
// La versión depende del Node en uso, y CI corre con Node 20, 22 y 24: por eso aquí el Node se INYECTA
// y nunca se compara contra un literal lo que salió del Node del proceso.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadToolTable, resolveStack, resolveTools, TOOLS_DIR } from '../lib/tooltable.mjs';
import { resolve as resolveRule } from '../lib/toolrules.mjs';
import { pickToolVersion } from '../lib/toolversion.mjs';
import { renderMutationSkill } from '../lib/toolskill.mjs';
import { detectGateConfig } from '../lib/gatedetect.mjs';
import { detectContext } from '../lib/detect.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const NEW_NODE = 'v24.0.0';
const OLD_NODE = 'v20.11.0';

const jsCatalog = async () => JSON.parse(await readFile(join(TOOLS_DIR, 'js.json'), 'utf8'));

// Un proyecto JS mínimo con el framework de test (y el lockfile) que se pida.
async function project(t, { deps = { jest: '^29.0.0' }, lock } = {}) {
  const dir = await tempDir(t, 'chalc-047-');
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'x' }, devDependencies: deps }));
  if (lock) await writeFile(join(dir, lock), '');
  return dir;
}

// El comando de instalación que la tabla REAL resuelve para un proyecto, con el Node dado.
async function installFor(t, nodeVer, opts) {
  const dir = await project(t, opts);
  const ctx = await detectContext(dir);
  const stack = resolveStack(await loadToolTable(), ctx);
  return (await resolveTools(stack, dir, ctx, { nodeVer })).mutation.install;
}

// ── R6: las versiones viven en un único lugar, con su fecha y su Node ─────────────────────────────

test('R6 — el catálogo declara las versiones con etiqueta exacta, Node mínimo y fecha de publicación', async () => {
  const { versions } = (await jsCatalog()).mutation;
  assert.ok(Array.isArray(versions) && versions.length > 0, 'falta mutation.versions');
  for (const entry of versions) {
    assert.match(entry.tag, /^\d+\.\d+\.\d+$/, `etiqueta no exacta: ${entry.tag}`);
    assert.ok(Number.isInteger(entry.node), `Node mínimo no entero en ${entry.tag}`);
    assert.match(entry.published, /^\d{4}-\d{2}-\d{2}$/, `fecha ilegible en ${entry.tag}`);
  }
});

test('R6 — la lista va de más nueva a más vieja y cubre el Node mínimo que chalc admite', async () => {
  const { versions } = (await jsCatalog()).mutation;
  const nodes = versions.map((entry) => entry.node);
  assert.deepEqual(nodes, [...nodes].sort((a, b) => b - a), 'el orden de la lista es la prioridad');

  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const minNode = Number(pkg.engines.node.replace(/\D+/, ''));
  assert.ok(nodes.some((node) => node <= minNode), `ninguna versión arranca en Node ${minNode}`);
});

test('R6 — ninguna plantilla del catálogo lleva un número de versión escrito a mano', async () => {
  const { mutation } = await jsCatalog();
  for (const install of [mutation.template.install, mutation.fallback.template.install]) {
    assert.ok(!/@\d/.test(install), `versión escrita en la plantilla: ${install}`);
    assert.ok(install.includes('{version}'), `la plantilla no usa {version}: ${install}`);
  }
});

// ── R1, R3: la regla rellena {version} con la del Node en uso ─────────────────────────────────────

const RULE = {
  rule: 'byLookup',
  versions: [{ tag: '2.0.0', node: 22 }, { tag: '1.5.0', node: 20 }],
  variants: [{ id: 'jest', runner: 'jest-runner', deps: ['jest'] }],
  template: { install: 'npm i -D -E tool@{version} tool-{runner}@{version}' }
};
const facts = (over = {}) => ({ json: {}, signals: {}, deps: { jest: '^29' }, entries: [], ...over });

test('R1 — byLookup rellena {version} en todas sus apariciones con la versión del Node en uso', () => {
  assert.deepEqual(resolveRule(RULE, facts({ nodeVer: 'v24.0.0' })), { install: 'npm i -D -E tool@2.0.0 tool-jest-runner@2.0.0' });
  assert.deepEqual(resolveRule(RULE, facts({ nodeVer: 'v20.1.0' })), { install: 'npm i -D -E tool@1.5.0 tool-jest-runner@1.5.0' });
});

test('R1 — un campo «version» de la variante no pisa la versión elegida', () => {
  const rule = { ...RULE, variants: [{ ...RULE.variants[0], version: 'latest' }] };
  assert.equal(resolveRule(rule, facts({ nodeVer: 'v24.0.0' })).install, 'npm i -D -E tool@2.0.0 tool-jest-runner@2.0.0');
});

test('R1 — una regla sin lista de versiones se compone como antes', () => {
  const { versions, ...plain } = RULE;
  assert.deepEqual(resolveRule({ ...plain, template: { install: 'npm i -D tool-{runner}' } }, facts({ nodeVer: 'v24.0.0' })), { install: 'npm i -D tool-jest-runner' });
});

// ── R1, R2, R3: el comando de la tabla real ───────────────────────────────────────────────────────

test('R1, R2 — Node 22+: núcleo y runner con la misma versión exacta, guardada sin rango', async (t) => {
  assert.equal(await installFor(t, NEW_NODE), 'npm i -D -E @stryker-mutator/core@10.1.1 @stryker-mutator/jest-runner@10.1.1');
});

test('R3 — Node 20: la línea de la herramienta que ese Node puede arrancar', async (t) => {
  assert.equal(await installFor(t, OLD_NODE), 'npm i -D -E @stryker-mutator/core@9.6.1 @stryker-mutator/jest-runner@9.6.1');
});

test('R1 — todos los runners llevan la versión del núcleo', async (t) => {
  const { variants } = (await jsCatalog()).mutation;
  for (const variant of variants) {
    const install = await installFor(t, NEW_NODE, { deps: { [variant.deps[0]]: '1.0.0' } });
    assert.equal(install, `npm i -D -E @stryker-mutator/core@10.1.1 @stryker-mutator/${variant.runner}@10.1.1`, variant.id);
  }
});

test('R1 — con Stryker ya en el proyecto y sin framework conocido, el núcleo también va con versión exacta', async (t) => {
  const install = await installFor(t, NEW_NODE, { deps: { '@stryker-mutator/core': '^9.0.0' } });
  assert.equal(install, 'npm i -D -E @stryker-mutator/core@10.1.1');
});

test('R1 — el comando nunca pide «la última» ni un rango', async (t) => {
  for (const nodeVer of [NEW_NODE, OLD_NODE, 'v18.0.0']) {
    const install = await installFor(t, nodeVer);
    assert.ok(!/@latest|[\^~*]|\{|\}/.test(install), `${nodeVer}: ${install}`);
    const pinned = install.split(' ').filter((arg) => arg.startsWith('@stryker-mutator/'));
    assert.equal(pinned.length, 2, install);
    for (const arg of pinned) assert.match(arg, /^@stryker-mutator\/[a-z-]+@\d+\.\d+\.\d+$/, arg);
  }
});

test('R3 — sin Node inyectado se usa el del proceso', async (t) => {
  const dir = await project(t);
  const ctx = await detectContext(dir);
  const stack = resolveStack(await loadToolTable(), ctx);
  const version = pickToolVersion(stack.mutation.versions, process.version);
  assert.equal((await resolveTools(stack, dir, ctx)).mutation.install, `npm i -D -E @stryker-mutator/core@${version} @stryker-mutator/jest-runner@${version}`);
});

// ── R4: cada gestor de paquetes conserva la versión exacta ────────────────────────────────────────

test('R4 — pnpm, yarn y bun reciben su comando equivalente con la misma versión y guardado exacto', async (t) => {
  const pinned = '-E @stryker-mutator/core@10.1.1 @stryker-mutator/jest-runner@10.1.1';
  assert.equal(await installFor(t, NEW_NODE, { lock: 'pnpm-lock.yaml' }), `pnpm add -D ${pinned}`);
  assert.equal(await installFor(t, NEW_NODE, { lock: 'yarn.lock' }), `yarn add -D ${pinned}`);
  assert.equal(await installFor(t, NEW_NODE, { lock: 'bun.lock' }), `bun add -d ${pinned}`);
});

// ── R5: el mismo comando en el portón y en la skill ───────────────────────────────────────────────

test('R5 — la config del portón lleva el mismo comando que resuelve la tabla', async (t) => {
  const dir = await project(t);
  const ctx = await detectContext(dir);
  const stack = resolveStack(await loadToolTable(), ctx);
  const fromTable = (await resolveTools(stack, dir, ctx)).mutation.install;
  assert.equal((await detectGateConfig(dir)).mutation.install, fromTable);
  assert.match(fromTable, / -E @stryker-mutator\/core@\d+\.\d+\.\d+ /);
});

test('R5 — la sección del repo en la skill muestra el comando resuelto tal cual', async (t) => {
  const dir = await project(t);
  const ctx = await detectContext(dir);
  const stacks = await loadToolTable();
  const stack = resolveStack(stacks, ctx);
  const tools = await resolveTools(stack, dir, ctx, { nodeVer: OLD_NODE });
  const out = renderMutationSkill('{{MY_STACK}}', { stacks, stack, tools });
  assert.ok(out.includes('`npm i -D -E @stryker-mutator/core@9.6.1 @stryker-mutator/jest-runner@9.6.1`'), out);
});

test('R5 — la tabla general de la skill muestra la versión del Node en uso, no el marcador sin rellenar', async () => {
  const stacks = await loadToolTable();
  for (const [nodeVer, version] of [[NEW_NODE, '10.1.1'], [OLD_NODE, '9.6.1']]) {
    const out = renderMutationSkill('{{TOOL_TABLE}}', { stacks, nodeVer });
    assert.ok(!out.includes('{version}'), `${nodeVer}: marcador sin rellenar`);
    assert.ok(out.includes(`npm i -D -E @stryker-mutator/core@${version} `), `${nodeVer}: falta la versión ${version}`);
  }
});

test('R5 — un stack con versiones pero sin plantilla de instalación no rompe la tabla de la skill', async () => {
  const stacks = await loadToolTable();
  const bare = { id: 'x', label: 'Sin plantilla', mutation: { rule: 'byLookup', versions: [{ tag: '1.0.0', node: 20 }], base: { command: 'run-x', report: 'r.json', format: 'elements' } } };
  const out = renderMutationSkill('{{TOOL_TABLE}}', { stacks: [...stacks, bare], nodeVer: NEW_NODE });
  assert.ok(out.includes('| Sin plantilla | — | `run-x` | `r.json` |'), out);
});

test('R5 — un stack sin lista de versiones conserva su plantilla tal cual en la tabla de la skill', () => {
  const plain = { id: 'y', label: 'Sin versiones', mutation: { rule: 'byLookup', base: { command: 'run-y', report: 'r.json', format: 'elements' }, template: { install: 'get tool@{version}' } } };
  const out = renderMutationSkill('{{TOOL_TABLE}}', { stacks: [plain], nodeVer: NEW_NODE });
  assert.ok(out.includes('`get tool@{version}`'), out);
});
