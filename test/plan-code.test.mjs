// El plan contra el código real — la sección «Código real» de `plan.md` (R1), su control mecánico (R2) y a qué
// specs se les exige (R3). Un plan que nombra un archivo que no existe, o que da por nuevo uno que ya está,
// pasaba el control sin aviso: lo que aquí se prueba es que deja de pasar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { coherentSpec, coherentTexts, sealFor } from './helpers/coherentspec.mjs';
import { planCode } from '../catalog/gate/lib/plancode.mjs';
import { specFacts } from '../catalog/gate/lib/specfacts.mjs';
import { RULES } from '../catalog/gate/lib/rules.mjs';
import { MESSAGES } from '../catalog/gate/lib/i18n.mjs';
import { advise } from '../catalog/next/next.mjs';
import { recordTouched } from '../catalog/gate/lib/touched.mjs';

const DIR = 'specs/007-cupones';
const SDD = new URL('../catalog/methods/sdd/', import.meta.url);
const SCAFFOLDS = ['scaffold-lite', 'scaffold-lite-en', 'scaffold-full', 'scaffold-full-en'];
const CONFIG = { test: { command: 'npm test' }, mutation: { command: 'npx stryker run' }, spec: { dir: 'specs' }, language: 'es' };

// Un plan con las dos listas: cada una son las líneas (viñetas) que se le pasan.
const planWith = (touched, created) => ['# Plan', '', 'Cubre R1.', '', '## Código real (obligatorio)', '',
  '### Código que se toca', ...touched, '', '### Código nuevo', ...created, ''].join('\n');
const PLAN_START = 7; // la línea del encabezado «Código que se toca» en `planWith`

async function project(t, { plan, sealed = false, seal, files = {} }) {
  const root = await tempDir(t, 'chalc-plancode-');
  const texts = { ...coherentTexts(), ...(plan === undefined ? {} : { 'plan.md': plan }) };
  const all = { '.chalc/gate.json': JSON.stringify(CONFIG), ...coherentSpec(DIR, { texts, sealed }), ...files };
  if (seal) all['.chalc/seals/007-cupones.spec.json'] = JSON.stringify(seal);
  for (const [rel, content] of Object.entries(all)) {
    const abs = join(root, ...rel.split('/'));
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
  return root;
}
const problemsOf = async (root) => (await specFacts(root, 'specs')).problems.map((p) => `${p.file}:${p.line} ${p.rule} ${p.data.path ?? p.data.section}`);

// ── R1: la plantilla ────────────────────────────────────────────────────────────────────────────

for (const scaffold of SCAFFOLDS) {
  test(`R1 (${scaffold}): plan.md trae las dos listas, una ruta por viñeta entre acentos graves`, async () => {
    const plan = await readFile(new URL(`${scaffold}/specs/_template/plan.md`, SDD), 'utf8');
    const { touched, created } = planCode(plan);
    assert.ok(touched.line > 0, 'falta «Código que se toca»');
    assert.ok(created.line > touched.line, 'falta «Código nuevo», después de la otra');
    // La plantilla nace con el marcador: una viñeta por lista, todavía sin ruta real.
    assert.equal(touched.unfilled.length, 1);
    assert.equal(created.unfilled.length, 1);
    assert.match(plan, scaffold.endsWith('-en') ? /- none/ : /- ninguno/);
  });
}

test('R1: las plantillas en español e inglés llevan la misma estructura de encabezados', async () => {
  const shape = async (scaffold) => (await readFile(new URL(`${scaffold}/specs/_template/plan.md`, SDD), 'utf8'))
    .split(/\r?\n/).filter((line) => /^#/.test(line)).map((line) => line.replace(/[^#].*$/, '')).join(' ');
  assert.equal(await shape('scaffold-lite'), await shape('scaffold-lite-en'));
  assert.equal(await shape('scaffold-full'), await shape('scaffold-full-en'));
});

// ── R2: el formato ──────────────────────────────────────────────────────────────────────────────

test('R2: planCode lee cada ruta con su línea, en español y en inglés, con nota detrás o sin ella', () => {
  const es = planCode(planWith(['- `src/a.ts` — el servicio', '* `src/b.ts`'], ['- `src/c.ts`']));
  assert.deepEqual(es.touched.entries, [{ path: 'src/a.ts', line: PLAN_START + 1 }, { path: 'src/b.ts', line: PLAN_START + 2 }]);
  assert.deepEqual(es.created.entries, [{ path: 'src/c.ts', line: PLAN_START + 5 }]);
  const en = planCode('# Plan\n\n### Code to change\n- `lib/x.mjs`\n\n### New code\n- none\n');
  assert.deepEqual(en.touched.entries, [{ path: 'lib/x.mjs', line: 4 }]);
  assert.equal(en.created.none, true);
  assert.deepEqual(en.created.entries, []);
});

test('R2: una lista termina en el siguiente encabezado; las rutas de otras secciones no cuentan', () => {
  const plan = '## Arquitectura\n- `src/otro.ts` — algo\n\n### Código que se toca\n- ninguno\n\n### Código nuevo\n- `src/n.ts`\n\n## Trazabilidad\n- `src/fuera.ts`\n';
  const { touched, created } = planCode(plan);
  assert.equal(touched.none, true);
  assert.deepEqual(created.entries, [{ path: 'src/n.ts', line: 8 }]);
});

test('R2: una ruta de «Código que se toca» que no existe es un problema con archivo y línea', async (t) => {
  const root = await project(t, { plan: planWith(['- `src/pagos/CuponService.java`', '- `src/precio.ts`'], ['- ninguno']), files: { 'src/precio.ts': 'x\n' } });
  assert.deepEqual(await problemsOf(root), [`${DIR}/plan.md:${PLAN_START + 1} ${RULES.planCodeNotFound} src/pagos/CuponService.java`]);
});

test('R2: una carpeta no vale como archivo que se toca', async (t) => {
  const root = await project(t, { plan: planWith(['- `src`'], ['- ninguno']), files: { 'src/precio.ts': 'x\n' } });
  assert.deepEqual(await problemsOf(root), [`${DIR}/plan.md:${PLAN_START + 1} ${RULES.planCodeNotFound} src`]);
});

test('R2: una ruta de «Código nuevo» que ya existe es un problema', async (t) => {
  const root = await project(t, { plan: planWith(['- ninguno'], ['- `src/precio.ts`', '- `src/cupon.ts`']), files: { 'src/precio.ts': 'x\n' } });
  assert.deepEqual(await problemsOf(root), [`${DIR}/plan.md:${PLAN_START + 4} ${RULES.planCodeExists} src/precio.ts`]);
});

test('R2: una ruta que sale del repo se rechaza sin mirar el disco de fuera', async (t) => {
  // El archivo de fuera EXISTE: si se mirase el disco, «Código que se toca» lo daría por bueno.
  const outside = await tempDir(t, 'chalc-plancode-fuera-');
  await writeFile(join(outside, 'secreto.txt'), 'x\n');
  const absolute = join(outside, 'secreto.txt');
  const root = await project(t, { plan: planWith([`- \`${absolute}\``, '- `../secreto.txt`', '- `src/../../secreto.txt`', '- `C:\\Windows\\win.ini`', '- `\\\\servidor\\recurso\\a.txt`'], [`- \`${absolute}\``]) });
  const found = (await specFacts(root, 'specs')).problems;
  assert.deepEqual(found.map((p) => p.rule), Array(6).fill(RULES.planCodeOutside));
  assert.deepEqual(found.map((p) => p.line), [1, 2, 3, 4, 5, 8].map((n) => PLAN_START + n));
});

test('R2: una ruta que pasa por un enlace hacia fuera del repo se rechaza', { skip: process.platform === 'win32' }, async (t) => {
  const outside = await tempDir(t, 'chalc-plancode-fuera-');
  await writeFile(join(outside, 'secreto.txt'), 'x\n');
  const root = await project(t, { plan: planWith(['- `enlace/secreto.txt`'], ['- `enlace/nuevo.txt`']) });
  await symlink(outside, join(root, 'enlace'));
  const found = (await specFacts(root, 'specs')).problems;
  assert.deepEqual(found.map((p) => `${p.rule} ${p.data.path}`), [`${RULES.planCodeOutside} enlace/secreto.txt`, `${RULES.planCodeOutside} enlace/nuevo.txt`]);
});

test('R2: sin la sección, cada lista que falta es un problema en plan.md:1', async (t) => {
  const root = await project(t, { plan: '# Plan\n\nCubre R1.\n' });
  assert.deepEqual(await problemsOf(root), [`${DIR}/plan.md:1 ${RULES.planCodeSectionMissing} touched`, `${DIR}/plan.md:1 ${RULES.planCodeSectionMissing} created`]);
});

test('R2: el marcador de la plantilla, una viñeta sin ruta o una lista vacía cuentan como sin rellenar', async (t) => {
  const root = await project(t, { plan: planWith(['- `<ruta/al/archivo/existente>`', '- src/sin-acentos.ts'], []) });
  assert.deepEqual(await problemsOf(root), [
    `${DIR}/plan.md:${PLAN_START + 1} ${RULES.planCodeUnfilled} touched`,
    `${DIR}/plan.md:${PLAN_START + 2} ${RULES.planCodeUnfilled} touched`,
    `${DIR}/plan.md:${PLAN_START + 4} ${RULES.planCodeUnfilled} created`
  ]);
});

test('R2: las dos listas vacías se declaran con «- ninguno» (o «- none») y no dejan problemas', async (t) => {
  assert.deepEqual(await problemsOf(await project(t, { plan: planWith(['- ninguno'], ['- Ninguno.']) })), []);
  assert.deepEqual(await problemsOf(await project(t, { plan: '# Plan\n\nR1\n\n### Code to change\n- none\n\n### New code\n- None\n' })), []);
});

test('R2: la plantilla recién copiada sale como sin rellenar, no como coherente', async (t) => {
  const plan = await readFile(new URL('scaffold-lite/specs/_template/plan.md', SDD), 'utf8');
  const rules = (await specFacts(await project(t, { plan }), 'specs')).problems.map((p) => p.rule);
  assert.equal(rules.filter((rule) => rule === RULES.planCodeUnfilled).length, 2);
});

test('R2: cada problema tiene redacción en español y en inglés, y nombra la ruta', () => {
  for (const rule of [RULES.planCodeNotFound, RULES.planCodeExists, RULES.planCodeOutside]) {
    for (const lang of ['es', 'en']) assert.match(MESSAGES[lang][rule]({ path: 'src/a.ts' }, lang), /src\/a\.ts/, `${lang} ${rule}`);
  }
  for (const rule of [RULES.planCodeSectionMissing, RULES.planCodeUnfilled]) {
    assert.match(MESSAGES.es[rule]({ section: 'touched' }, 'es'), /Código que se toca/);
    assert.match(MESSAGES.es[rule]({ section: 'created' }, 'es'), /Código nuevo/);
    assert.match(MESSAGES.en[rule]({ section: 'touched' }, 'en'), /Code to change/);
    assert.match(MESSAGES.en[rule]({ section: 'created' }, 'en'), /New code/);
  }
});

test('R2: el advisor lo entrega como fix_specs, con archivo:línea', async (t) => {
  const root = await project(t, { plan: planWith(['- `src/pagos/CuponService.java`'], ['- ninguno']), files: { 'src/precio.ts': 'x\n' } });
  // Qué escribió la tarea: sin eso (el temporal no es un repo de git) el advisor no sabría el alcance.
  await recordTouched(root, ['src/precio.ts']);
  const out = await advise({ root });
  assert.equal(out.action, 'fix_specs');
  assert.ok(out.reason.includes(`${DIR}/plan.md:${PLAN_START + 1}`), out.reason);
  assert.ok(out.reason.includes('src/pagos/CuponService.java'), out.reason);
});

// ── R3: compatibilidad ──────────────────────────────────────────────────────────────────────────

test('R3: una spec aprobada antes de este cambio (sello vigente, sin la sección) no queda bloqueada', async (t) => {
  const root = await project(t, { plan: '# Plan\n\nCubre R1.\n', sealed: true });
  const facts = await specFacts(root, 'specs');
  assert.equal(facts.approved, true);
  assert.deepEqual(facts.problems, []);
});

test('R3: con el sello vigente no se vuelve a mirar el disco: lo «nuevo» ya creado por la implementación no bloquea', async (t) => {
  const plan = planWith(['- `src/precio.ts`'], ['- `src/cupon.ts`']);
  // La implementación ya creó cupon.ts y renombró precio.ts: el plan se aprobó contra el repo de entonces.
  const root = await project(t, { plan, sealed: true, files: { 'src/cupon.ts': 'x\n' } });
  assert.deepEqual((await specFacts(root, 'specs')).problems, []);
});

test('R3: aprobada alguna vez y editada después: la sección no se exige, pero si está se comprueba', async (t) => {
  const stale = sealFor(DIR, coherentTexts());
  const without = await project(t, { plan: '# Plan\n\nCubre R1. Editado.\n', seal: stale });
  assert.equal((await specFacts(without, 'specs')).approved, false);
  assert.deepEqual(await problemsOf(without), []);
  // Con la sección: lo nuevo que ya existe se tolera (la implementación pudo empezar); lo que no existe, no.
  const plan = planWith(['- `src/no-existe.ts`'], ['- `src/cupon.ts`']);
  const withSection = await project(t, { plan, seal: stale, files: { 'src/cupon.ts': 'x\n' } });
  assert.deepEqual(await problemsOf(withSection), [`${DIR}/plan.md:${PLAN_START + 1} ${RULES.planCodeNotFound} src/no-existe.ts`]);
});

test('R3: una spec sin aprobar nunca sí necesita la sección', async (t) => {
  const rules = (await specFacts(await project(t, { plan: '# Plan\n\nCubre R1.\n' }), 'specs')).problems.map((p) => p.rule);
  assert.deepEqual(rules, [RULES.planCodeSectionMissing, RULES.planCodeSectionMissing]);
});

test('R2: sin plan.md no se añade nada a «falta plan.md»', async (t) => {
  const root = await project(t, {});
  await rm(join(root, ...DIR.split('/'), 'plan.md'));
  assert.deepEqual((await specFacts(root, 'specs')).problems.map((p) => p.rule), [RULES.specFileMissing]);
});
