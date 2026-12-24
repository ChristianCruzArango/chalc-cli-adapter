// Spec 044, R36–R38 (brief 44). Refuerzo de las cuentas que ve el usuario: coste conocido, parcial o desconocido; cuántas
// expectativas se cumplen con y sin el elemento; y qué órdenes demuestran que el asistente leyó una skill. Todo en memoria.

import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCommandSkills, collectUsage } from '../catalog/evals/lib/assistants/skillusage.mjs';
import { partialCost, runCosts, trialAmount, trialCosts } from '../catalog/evals/lib/costs.mjs';
import { expectationHeadline, expectationSummary } from '../catalog/evals/lib/expectations.mjs';

// ── R38: coste ────────────────────────────────────────────────────────────────────────────────────
const graded = (kind = 'expectation', status = 'pass') => ({ results: [null, { kind, status }] });

test('R38: el coste de un intento antiguo es el de su trayectoria; ausente o imposible es desconocido', () => {
  assert.equal(trialAmount({ trajectory: { costUsd: 0.5 } }), 0.5);
  assert.equal(trialAmount({ trajectory: { costUsd: 0 } }), 0);
  for (const trial of [undefined, null, {}, { trajectory: null }, { trajectory: { costUsd: -1 } }, { trajectory: { costUsd: '1' } }, { trajectory: { costUsd: NaN } }]) {
    assert.equal(trialAmount(trial), null, JSON.stringify(trial));
  }
});

test('R38: con desglose se suma lo conocido; sin asistente ni revisión no se afirma que costó 0', () => {
  assert.equal(trialAmount({ cost: { assistant: 1, grading: 0.25 } }), 1.25);
  assert.equal(trialAmount({ cost: { assistant: 1, grading: 0 } }), 1);
  assert.equal(trialAmount({ cost: { assistant: null, grading: 0.25 } }), 0.25);
  assert.equal(trialAmount({ cost: { assistant: null, grading: 0 } }), null);
  for (const kind of ['expectation', 'judge']) assert.equal(trialAmount({ cost: { assistant: null, grading: 0 }, ...graded(kind) }), 0, `una revisión gratuita sí se sabe: ${kind}`);
  for (const none of [graded('skill-used'), graded('expectation', 'unsupported'), graded('judge', 'unsupported'), { results: 'x' }, { results: [] }]) {
    assert.equal(trialAmount({ cost: { assistant: null, grading: 0 }, ...none }), null, JSON.stringify(none));
  }
});

test('R38: un coste es parcial si falta alguna parte', () => {
  for (const trial of [{ costPartial: true }, { cost: { assistant: null, grading: 1 } }, { cost: { assistant: 1, grading: null } }, graded(), graded('judge')]) {
    assert.equal(partialCost(trial), true, JSON.stringify(trial));
  }
  for (const trial of [undefined, null, {}, { cost: { assistant: 1, grading: 0 } }, { costPartial: 'x', cost: { assistant: 1, grading: 0 } }, graded('skill-used'), graded('judge', 'unsupported')]) {
    assert.equal(partialCost(trial), false, JSON.stringify(trial));
  }
});

test('R38: una corrida es parcial en cuanto lo es uno de sus intentos', () => {
  const whole = { cost: { assistant: 1, grading: 0 } };
  assert.deepEqual(runCosts([whole, whole]), { costUsd: 2, costPartial: false });
  assert.deepEqual(runCosts([whole, { cost: { assistant: 1, grading: null } }]), { costUsd: 2, costPartial: true });
  assert.deepEqual(runCosts([whole, {}]), { costUsd: 1, costPartial: true });
  assert.deepEqual(runCosts([{}]), { costUsd: null, costPartial: true });
});

test('R38: al medir un intento se separa el asistente de las revisiones', () => {
  const trajectory = { costUsd: 1 };
  assert.deepEqual(trialCosts(trajectory, [0.25, 0.5]), { cost: { assistant: 1, grading: 0.75 }, costPartial: false });
  assert.equal(trajectory.costUsd, 1.75, 'la trayectoria conserva el total');
  assert.deepEqual(trialCosts({ costUsd: 1 }), { cost: { assistant: 1, grading: 0 }, costPartial: false });
  assert.deepEqual(trialCosts({ costUsd: null }, [0.5]), { cost: { assistant: null, grading: 0.5 }, costPartial: true });
  assert.deepEqual(trialCosts({ costUsd: 1 }, [null, 0.5]), { cost: { assistant: 1, grading: 0.5 }, costPartial: true });
  assert.deepEqual(trialCosts({ costUsd: -1 }, []), { cost: { assistant: null, grading: 0 }, costPartial: true });
});

// ── R37: expectativas ─────────────────────────────────────────────────────────────────────────────
const row = (status, text = 'Cita', extra = {}) => ({ id: 'expectation-1', kind: 'expectation', status, text, ...extra });
const trial = (variant, results, outcome = 'pass') => ({ variant, outcome, results });

test('R37: solo cuentan expectativas calificadas de intentos medidos, con y sin el elemento', () => {
  const summary = expectationSummary([
    trial('with', [row('pass'), row('fail', 'Falla'), row('unsupported'), { ...row('fail', 'otra'), kind: 'judge' }, null], 'fail'),
    trial('without', [row('fail', 'solo sin el elemento'), row('pass')]),
    trial('with', [row('fail', 'sin medir')], 'env-error'), trial('otra', [row('fail', 'variante rara')]), trial('with', 'x'), null, undefined
  ]);
  assert.deepEqual(summary, { with: { passed: 1, total: 2 }, without: { passed: 1, total: 2 }, failures: ['Falla'] });
});

test('R37: sin nada medido no hay resumen; con un solo lado sí', () => {
  for (const trials of [undefined, null, 'x', [], [trial('with', [])], [trial('with', [row('unsupported')])]]) assert.equal(expectationSummary(trials), null, JSON.stringify(trials));
  assert.deepEqual(expectationSummary([trial('without', [row('pass')])]), { with: { passed: 0, total: 0 }, without: { passed: 1, total: 1 }, failures: [] });
  assert.deepEqual(expectationSummary([trial('with', [row('pass')])]).with, { passed: 1, total: 1 });
});

test('R37: un fallo se nombra una vez, recortado a 120 caracteres, o por su id si no tiene texto', () => {
  const failures = (...results) => expectationSummary([trial('with', results)]).failures;
  assert.deepEqual(failures(row('fail', 'A'), row('fail', 'A'), row('fail', 'B')), ['A', 'B']);
  assert.deepEqual(failures(row('fail', 'x'.repeat(120)), row('fail', 'y'.repeat(121))), ['x'.repeat(120), `${'y'.repeat(119)}…`]);
  assert.deepEqual(failures(row('fail', 5), row('fail', 5, { id: 7 })), ['expectation-1']);
});

test('R37: el titular da la aportación con su signo, y nada que comparar si falta un lado', () => {
  const labels = { met: 'Cumplidas', with: 'con', without: 'sin', contribution: 'aporta', percent: ' %', point: 'punto', points: 'puntos' };
  const side = (passed, total) => ({ passed, total });
  const line = (a, b) => expectationHeadline({ with: a, without: b }, labels);
  assert.equal(line(side(3, 4), side(1, 4)), 'Cumplidas: con 3/4 (75 %) · sin 1/4 (25 %) · aporta +50 puntos');
  assert.equal(line(side(1, 2), side(1, 1)), 'Cumplidas: con 1/2 (50 %) · sin 1/1 (100 %) · aporta -50 puntos');
  assert.equal(line(side(1, 1), side(1, 1)), 'Cumplidas: con 1/1 (100 %) · sin 1/1 (100 %) · aporta 0 puntos');
  assert.equal(line(side(51, 100), side(50, 100)), 'Cumplidas: con 51/100 (51 %) · sin 50/100 (50 %) · aporta +1 punto');
  assert.equal(line(side(1, 2), side(0, 0)), 'Cumplidas: con 1/2 (50 %)');
  assert.equal(line(side(0, 0), side(1, 2)), 'Cumplidas: sin 1/2 (50 %)');
});

// ── R36: uso de una skill ─────────────────────────────────────────────────────────────────────────
const skillsIn = (command) => { const skills = []; collectCommandSkills(command, skills); return skills; };
const FILE = '.claude/skills/notas/SKILL.md';

test('R36: leer el SKILL.md con un lector cuenta, también dentro de una shell', () => {
  for (const command of [`cat ${FILE}`, `/bin/cat ${FILE}`, `CAT ${FILE}`, `sed -n 1,80p "${FILE}"`, `ls; cat ${FILE}`, `ls && head '${FILE}'`, `bash -lc "cat ${FILE}"`, `/bin/zsh  -lc  'cat ${FILE}'`,
    `sh -c "cat ${FILE}"`, `bash -c cat ${FILE}`, `cat a.md ${FILE}`, `cat C:\\repo\\skills\\notas\\SKILL.md`, `cat a#b ${FILE}`, `ls\ncat ${FILE}`]) {
    assert.deepEqual(skillsIn(command), ['notas'], command);
  }
});

test('R36: nombrar el archivo sin leerlo no cuenta', () => {
  for (const command of [undefined, 5, '', `ls ${FILE}`, `rm ${FILE}`, `concat ${FILE}`, `cats ${FILE}`, `echo "cat ${FILE}"`, `cat a.md > ${FILE}`, `cat a.md # ${FILE}`, `# cat ${FILE}`, 'cat SKILL.md',
    'cat otra/notas/SKILL.md', 'cat skills/./SKILL.md', 'cat skills/../SKILL.md', 'cat skills/notas/README.md', `echo bash -lc "cat ${FILE}"`, `cat a.md; ls ${FILE}`]) {
    assert.deepEqual(skillsIn(command), [], String(command));
  }
});

test('R36: varias lecturas se anotan sin repetir', () => {
  assert.deepEqual(skillsIn(`cat ${FILE} .agents/skills/otra/SKILL.md ${FILE}`), ['notas', 'otra']);
});

test('R36: cada herramienta aporta solo lo suyo, y una llamada sin datos no falla', () => {
  const usage = (name, input) => { const skills = [], agents = []; collectUsage(name, input, skills, agents); return [skills, agents]; };
  const input = { subagent_type: 'revisor', skill: 'notas', file_path: 'x/leida/SKILL.md', command: 'cat skills/orden/SKILL.md' };
  assert.deepEqual(usage('Task', input), [[], ['revisor']]);
  assert.deepEqual(usage('Agent', input), [[], ['revisor']]);
  assert.deepEqual(usage('Skill', input), [['notas'], []]);
  assert.deepEqual(usage('Read', input), [['leida'], []], 'una lectura directa vale en cualquier carpeta');
  assert.deepEqual(usage('Read', { path: 'skills/otra/SKILL.md' }), [['otra'], []]);
  assert.deepEqual(usage('Bash', input), [['orden'], []]);
  assert.deepEqual(usage('Write', input), [[], []]);
  for (const name of ['Task', 'Agent', 'Skill', 'Read', 'Bash']) for (const nothing of [undefined, null, {}, { skill: 5, subagent_type: 5, file_path: 5, command: 5 }, { skill: '', subagent_type: '' }]) {
    assert.deepEqual(usage(name, nothing), [[], []], name);
  }
});
