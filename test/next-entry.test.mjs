// T15 (R12, R6) — la entrada del advisor: de un repo en disco a tres líneas.
//
// El formato es un contrato, no una presentación: el asistente lee `NEXT_ACTION` para saber qué
// hacer y `COMMAND` para ejecutarlo. Por eso las tres líneas van siempre, en el mismo orden, aunque
// el comando esté vacío — un formato que cambia de forma según el caso obliga a quien lo consume a
// adivinar, y volveríamos a depender del criterio del modelo.
//
// Y el código de salida separa dos cosas que un guion necesita distinguir: "el flujo avanza"
// (incluido `done`, incluido `blocked_config`) de "el advisor no sabe dónde está" (`ask_human`).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { advise, render } from '../catalog/next/next.mjs';
import { recordTouched } from '../catalog/gate/lib/touched.mjs';
import { scopeHash } from '../catalog/gate/lib/fingerprint.mjs';
import { coherentSpec, coherentTexts } from './helpers/coherentspec.mjs';
import { specFacts } from '../catalog/gate/lib/specfacts.mjs';
import { writeSeal } from '../catalog/gate/lib/specseal.mjs';

const anchored = async (root, state, files) => ({ scope: { files }, scopeHash: await scopeHash(root, files), ...state });

const SPEC = 'specs/008-advisor';

// Línea de tiempo fija: código tocado, luego medido, luego revisado.
const TOUCHED = Date.parse('2026-08-09T12:00:00Z');
const MEASURED = Date.parse('2026-08-09T13:00:00Z');
const REVIEWED = Date.parse('2026-08-09T14:00:00Z');

// Las tareas de estos tests no citan requisito; la spec 024 lo exige, así que se les añade `(R1)` y se arma a
// su alrededor una carpeta coherente y aprobada: lo que aquí se prueba es el ciclo de tarea, que va después.
const withRequirement = (tasks) => tasks.replace(/^(- \[[ x]\] T\d+)/gm, '$1 (R1)');

async function writeSpec(root, tasks) {
  const texts = { ...coherentTexts(), ...(tasks === null ? {} : { 'tasks.md': withRequirement(tasks) }) };
  const files = coherentSpec(SPEC, { texts });
  if (tasks === null) delete files[`${SPEC}/tasks.md`];
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(join(root, ...rel.split('/'), '..'), { recursive: true });
    await writeFile(join(root, ...rel.split('/')), content);
  }
}

// Un gate.json completo: lo pendiente sale de los campos (`test.command`, `mutation.command`), no de una lista guardada.
const COMPLETE = { spec: { dir: 'specs' }, test: { command: 'npm test' }, mutation: { command: 'npx stryker run' } };

async function repo({ tasks = '- [x] T1\n- [ ] T2 — en esto voy\n', config, state, review, touched = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'chalc-entry-'));
  await mkdir(join(root, '.chalc'), { recursive: true });
  await mkdir(join(root, SPEC), { recursive: true });
  await mkdir(join(root, 'src'), { recursive: true });

  await writeFile(join(root, '.chalc', 'gate.json'), JSON.stringify(config ?? { ...COMPLETE, language: 'es' }));
  await writeSpec(root, tasks);
  if (review) await writeFile(join(root, '.chalc', 'review.md'), review);
  // El fuente se envejece a un instante fijo para que la evidencia pueda ser posterior a él sin
  // depender de cuándo corra el test. Sin esto, cualquier repo "terminado" tendría trabajo sin medir.
  await writeFile(join(root, 'src', 'pago.ts'), 'export const x = 1;\n');
  await utimes(join(root, 'src', 'pago.ts'), TOUCHED / 1000, TOUCHED / 1000);
  // Qué escribió esta tarea (spec 013, R10). Antes salía del árbol de fuentes entero, porque el
  // temporal no es un repo de git; R4b quitó ese respaldo y el fixture lo dice explícitamente.
  if (touched) await recordTouched(root, ['src/pago.ts']);
  // La evidencia lleva la huella del contenido revisado, como la escribe el portón (F-07).
  if (state) await writeFile(join(root, '.chalc', 'gate.state.json'), JSON.stringify(await anchored(root, state, ['src/pago.ts'])));
  return root;
}

// Un repo con la feature de verdad cerrada: todo marcado, evidencia posterior al código y revisión
// posterior a la evidencia.
const finished = () => repo({
  tasks: '- [x] T1\n- [x] T2\n',
  state: { date: new Date(MEASURED).toISOString(), verdict: 'pass', fast: false, branch: '' },
  review: `## ${new Date(REVIEWED).toISOString().replace(/\.\d+Z$/, 'Z')} · a1b2c3d4e5 · revisor · OK\n`
});

// ── R6: las tres líneas, siempre ──────────────────────────────────────────────────────────────

test('R6 — la salida son exactamente tres campos, en orden fijo', () => {
  const lines = render({ action: 'run_gate', reason: 'porque sí', command: 'node .chalc/gate.mjs' }).split('\n');

  assert.equal(lines.length, 3);
  assert.equal(lines[0], 'NEXT_ACTION: run_gate');
  assert.equal(lines[1], 'REASON: porque sí');
  assert.equal(lines[2], 'COMMAND: node .chalc/gate.mjs');
});

test('R6 — sin comando, la línea sigue estando: el formato no cambia de forma', () => {
  const lines = render({ action: 'work_task', reason: 'toca T2', command: '' }).split('\n');

  assert.equal(lines.length, 3);
  assert.equal(lines[2], 'COMMAND:');
});

test('R6 — un motivo de varias frases no rompe el formato de tres líneas', () => {
  const lines = render({ action: 'done', reason: 'Todo hecho. Nada pendiente.', command: '' }).split('\n');
  assert.equal(lines.length, 3);
});

// ── R12: el código de salida ──────────────────────────────────────────────────────────────────

test('R12 — decidir una acción sale con 0, aunque la acción sea done', async () => {
  const root = await finished();
  // Con todo hecho falta la aprobación del cierre, que es del usuario (spec 028): también sale con 0.
  const pending = await advise({ root });
  assert.equal(pending.action, 'approve_feature');
  assert.equal(pending.code, 0);

  const { fingerprint } = await specFacts(root, 'specs');
  await writeSeal(root, { dir: SPEC, fingerprint, evidence: new Date(MEASURED).toISOString(), head: '', date: new Date(REVIEWED).toISOString() }, 'feature');
  const result = await advise({ root });
  assert.equal(result.action, 'done');
  assert.equal(result.code, 0);
});

test('R9 — "todo marcado" con código sin medir NO es done: primero se mide', async () => {
  // Un tasks.md lleno de checks no cierra una feature si el último cambio no pasó por el portón.
  const result = await advise({ root: await repo({ tasks: '- [x] T1\n- [x] T2\n' }) });
  assert.equal(result.action, 'run_gate');
});

test('R12 — blocked_config también sale con 0: el flujo sabe qué hacer', async () => {
  const root = await repo({ config: { ...COMPLETE, test: { command: '' }, language: 'es' } });
  const result = await advise({ root });

  assert.equal(result.action, 'blocked_config');
  assert.equal(result.code, 0);
});

test('R12 — solo ask_human sale con código distinto de cero', async () => {
  // Sin git y sin registro de rutas escritas no se sabe qué cambió la tarea: eso sí necesita a una persona.
  const root = await repo({ touched: false });
  const result = await advise({ root });

  assert.equal(result.action, 'ask_human');
  assert.notEqual(result.code, 0);
});

test('spec 024, R9 — una spec sin tasks.md ya no es ask_human: es fix_specs, y sale con 0', async () => {
  const result = await advise({ root: await repo({ tasks: null }) });

  assert.equal(result.action, 'fix_specs');
  assert.equal(result.code, 0);
  assert.match(result.reason, /tasks\.md/);
});

// ── el advisor junta los tres módulos ─────────────────────────────────────────────────────────

test('R6 — la acción trae su motivo redactado y su comando resuelto', async () => {
  const root = await repo();
  const result = await advise({ root });

  assert.ok(result.reason.length, 'el motivo no puede ir vacío');
  assert.equal(typeof result.command, 'string');
});

test('R5 — el motivo sale en el idioma del spec, no en el del CLI', async () => {
  const es = await advise({ root: await repo({ config: { ...COMPLETE, language: 'es' } }) });
  const en = await advise({ root: await repo({ config: { ...COMPLETE, language: 'en' } }) });

  assert.equal(es.action, en.action, 'la acción es la misma: solo cambia la redacción');
  assert.notEqual(es.reason, en.reason);
});

test('R6 — run_gate resuelve el comando del portón del repo', async () => {
  const root = await repo({ state: { date: '2020-01-01T00:00:00Z', verdict: 'pass', fast: false, branch: '' } });
  const result = await advise({ root });

  assert.equal(result.action, 'run_gate');
  assert.equal(result.command, 'node .chalc/gate.mjs');
});

test('R8 — pedir consejo no modifica el repo', async () => {
  const root = await repo();
  const before = JSON.stringify(await advise({ root }));

  assert.equal(JSON.stringify(await advise({ root })), before, 'consultar dos veces da lo mismo');
});
