// Spec 049 (paquete de evidencia), B1 — qué se probó de cada requisito (R9): cuántas tareas hechas con su rojo
// registrado y cuántas sondas en verde trazan a él, y cuál se quedó sin ninguna.
import test from 'node:test';
import assert from 'node:assert/strict';
import { packetTasks, requirementCoverage } from '../catalog/team/lib/packetreqs.mjs';
import { redsIn, taskKeyOf } from '../catalog/gate/lib/tdd.mjs';

const A = 'specs/027-checkout';
const red = (id, kind = 'red', spec = A) => ({ task: `${spec}#${id}`, kind });
const tasksOf = (tasksText, reds = []) => packetTasks({ spec: A, tasksText, reds });

test('R9: cada tarea sale con su id, los requisitos que cita y si está hecha y con su rojo registrado', () => {
  const text = ['# Tasks', '', '- [x] **T1** (R1, R2) — pagar', '- [X] **T2** (R2) — cancelar', '  sigue en otra línea y cita R3 y R2', '- [ ] **T3** (R1) — pendiente', ''].join('\n');
  assert.deepEqual(tasksOf(text, [red('T1'), red('T3'), red('T2', 'red', 'specs/999-otra')]), [
    { id: 'T1', req: ['R1', 'R2'], red: true, done: true },
    { id: 'T2', req: ['R2', 'R3'], red: false, done: true },
    { id: 'T3', req: ['R1'], red: true, done: false }
  ]);
  assert.deepEqual(tasksOf(text.replace(/\n/g, '\r\n'), [red('T1')])[0], { id: 'T1', req: ['R1', 'R2'], red: true, done: true });
  assert.deepEqual(tasksOf(''), []);
});

test('R9: una exención no es un rojo, y manda el último registro, como en el portón', () => {
  const text = '- [x] **T1** (R1) — pagar\n';
  assert.equal(tasksOf(text, [red('T1', 'skip')])[0].red, false);
  assert.equal(tasksOf(text, [red('T1'), red('T1', 'skip')])[0].red, false);
  assert.equal(tasksOf(text, [red('T1', 'skip'), red('T1')])[0].red, true);
});

test('R9: una tarea sin id se reconoce por la misma huella con la que el portón registró su rojo', () => {
  const task = taskKeyOf(A, 'pagar (R1)');
  assert.deepEqual(tasksOf('- [x] pagar (R1)\n  con detalle\n', [{ task, kind: 'red' }]), [{ id: task.split('#')[1], req: ['R1'], red: true, done: true }]);
});

const SPEC = '# Spec\n\n- **R1** (HU-1) — uno, no R9\n- **R2** (HU-2) — dos\n- **R10** (HU-3) — diez\n';
const task = (req, over = {}) => ({ id: 'T1', req, red: true, done: true, ...over });
const coverage = (tasks, probes) => requirementCoverage({ specText: SPEC, tasks, probes });

test('R9: cuenta tareas hechas con rojo y sondas en verde; el requisito sin ninguna sale `uncovered`', () => {
  const tasks = [task(['R1']), task(['R1', 'R2']), task(['R10'], { red: false }), task(['R10'], { done: false })];
  const probes = [{ req: 'R1', ok: true }, { req: 'R10', ok: false }, { req: '', ok: true }];
  assert.deepEqual(coverage(tasks, probes), [{ id: 'R1', tests: 2, probes: 1 }, { id: 'R2', tests: 1, probes: 0 }, { id: 'R10', tests: 0, probes: 0, uncovered: true }]);
});

test('R9: una sola sonda en verde basta para cubrir; `R1` no cuenta como `R10`; `ok` tiene que ser true', () => {
  assert.deepEqual(coverage([], [{ req: 'R10', ok: true }, { req: 'R2', ok: 'sí' }]),
    [{ id: 'R1', tests: 0, probes: 0, uncovered: true }, { id: 'R2', tests: 0, probes: 0, uncovered: true }, { id: 'R10', tests: 0, probes: 1 }]);
  assert.deepEqual(requirementCoverage({ specText: '', tasks: [], probes: [] }), []);
});

test('R9: el texto de tdd.jsonl se lee como lo lee el portón: una línea rota o ajena se ignora', () => {
  const ok = { task: 'a#T1', kind: 'red' };
  assert.deepEqual(redsIn(`${JSON.stringify(ok)}\r\n{ roto\nnull\n{"task":"a#T2","kind":"otro"}\n`), [ok]);
  assert.deepEqual(redsIn(''), []);
});
