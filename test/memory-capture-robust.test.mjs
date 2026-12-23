// La memoria se llenaba mal (R1–R5) — la línea «Regla aprendida» se perdía en silencio con cualquier
// adorno de markdown, y la captura dependía de la hora que el agente escribió en el encabezado.
//
// R1: se leen las variantes que un modelo escribe de verdad (acentos graves, negrita, viñeta, número).
// R2: una línea que quería ser regla y no cumple el formato se AVISA, no se pierde ni se inventa.
// R3: lo ya capturado se recuerda por huella, no por fecha.
// R4: las decisiones del portón siguen capturándose una vez por corrida.
// R5: las instrucciones de los roles no invitan a copiar acentos graves.
// Bonus: la misma regla no se cuenta dos veces entre worktrees.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers/tmpdir.mjs';
import { git, gitRepo, writeFiles } from './helpers/teamrepo.mjs';
import { allReviews } from '../catalog/next/lib/review.mjs';
import { MAX_SEEN, capture } from '../catalog/memory/lib/capture.mjs';
import { readMemory } from '../catalog/memory/lib/store.mjs';
import { run } from '../catalog/memory/memory.mjs';
import { LANGS, textOf } from '../catalog/memory/lib/text.mjs';

const ENTRY = (date, body, role = 'revisor') => `## ${date} · a1b2c3d4e5 · ${role} · OK\n${body}\n`;
const bodyOf = (body) => allReviews(ENTRY('2026-10-07T15:00:00Z', body))[0];
const RULE = { concept: 'dinero', synonyms: [], text: 'Todo valor usa 2 decimales — src/a.mjs:3' };
const TICK = '`';

// ── R1: el lector entiende los adornos ────────────────────────────────────────────────────────────

const WRAPPED = {
  'entre acentos graves': `${TICK}Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3${TICK}`,
  'viñeta y acentos graves': `- ${TICK}Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3${TICK}`,
  'solo las palabras en negrita': '**Regla aprendida** (dinero): Todo valor usa 2 decimales — src/a.mjs:3',
  'negrita hasta los dos puntos': '- **Regla aprendida (dinero):** Todo valor usa 2 decimales — src/a.mjs:3',
  'negrita hasta el paréntesis': '**Regla aprendida (dinero)**: Todo valor usa 2 decimales — src/a.mjs:3',
  'toda la línea en negrita': '**Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3**',
  'negrita con guiones bajos': '__Learned rule__ (dinero): Todo valor usa 2 decimales — src/a.mjs:3',
  'cursiva entera': '*Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3*',
  'numerada': '2. Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3',
  'numerada con paréntesis': '2) Learned rule (dinero): Todo valor usa 2 decimales — src/a.mjs:3',
  'asterisco de viñeta': '* Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3',
  'viñeta, negrita y acentos graves': `- **${TICK}Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3${TICK}**`,
  'cita': '> Regla aprendida (dinero): Todo valor usa 2 decimales — src/a.mjs:3'
};

for (const [name, line] of Object.entries(WRAPPED)) {
  test(`R1: the reader keeps a learned rule written ${name}, and stores it clean`, () => {
    const entry = bodyOf(line);
    assert.deepEqual(entry.learned, [RULE]);
    assert.deepEqual(entry.unreadLearned, []);
  });
}

test('R1: only the wrapping marks are removed; the marks inside the rule stay', () => {
  const inside = `**Nunca** uses ${TICK}toFixed()${TICK} para dinero`;
  assert.equal(bodyOf(`**Regla aprendida** (dinero): ${inside}`).learned[0].text, inside);
  assert.equal(bodyOf(`${TICK}Regla aprendida (dinero): ${inside}${TICK}`).learned[0].text, inside);
  assert.equal(bodyOf(`**Regla aprendida (dinero): ${inside}**`).learned[0].text, inside);
  assert.equal(bodyOf(`Regla aprendida (dinero): ${inside}`).learned[0].text, inside);
});

test('R1: synonyms survive the wrapping too', () => {
  const [rule] = bodyOf(`- ${TICK}Learned rule (dinero; synonyms: comisión, tarifa): Round fees${TICK}`).learned;
  assert.deepEqual(rule, { concept: 'dinero', synonyms: ['comisión', 'tarifa'], text: 'Round fees' });
});

// ── R2: lo que no se entiende se avisa ────────────────────────────────────────────────────────────

const BROKEN = [
  'Regla aprendida: Todo valor usa 2 decimales',
  'Regla aprendida: (dinero) Todo valor usa 2 decimales',
  '- **Learned rule**: round every amount',
  `${TICK}Regla aprendida (dinero) Todo valor usa 2 decimales${TICK}`,
  'Regla aprendida (dinero):'
];

test('R2: a line that meant to be a learned rule but breaks the format is kept as unread, never guessed', () => {
  const entry = bodyOf(BROKEN.join('\n'));
  assert.deepEqual(entry.learned, []);
  assert.deepEqual(entry.unreadLearned, BROKEN);
});

test('R2: prose that merely mentions learned rules, and rule confirmations, are not reported', () => {
  const entry = bodyOf([
    'Reglas aprendidas de otras specs: ninguna aplica.',
    'ver la Regla aprendida (archivos): no es una regla',
    '- Regla a1b2c3d4: cumple — src/a.mjs:3',
    'Regla aprendida en la spec anterior, ya confirmada.',
    '1. src/a.mjs:3 — falta validar'
  ].join('\n'));
  assert.deepEqual([entry.learned, entry.unreadLearned], [[], []]);
});

const NOW = new Date('2026-10-07T16:00:00Z');
const LATER = new Date('2026-10-07T17:00:00Z');
const at = (root, rel) => join(root, ...rel.split('/'));
const STATE = '.chalc/memory/state.json';

async function project(t, review, extra = {}) {
  const root = await tempDir(t, 'chalc-capture-robust-');
  await writeFiles(root, { 'specs/001-x/tasks.md': '- [ ] **T1** (R1) — Hacer algo.\n', '.chalc/review.md': review, ...extra });
  return root;
}
const rulesOf = async (root) => (await readMemory(root)).entries.filter((e) => e.kind !== 'decision');
const seenOf = async (root) => (await rulesOf(root)).map((e) => e.seen);

test('R2: capture counts the unread lines as rejected and stores only the readable ones', async (t) => {
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', ['Regla aprendida (dinero): Redondear', BROKEN[0], `  ${BROKEN[1]}  `].join('\n')));
  const result = await capture(root, { now: NOW });
  assert.deepEqual(result, { rules: 1, decisions: 0, rejected: [BROKEN[0], BROKEN[1]] });
  assert.equal((await rulesOf(root)).length, 1);
});

for (const language of ['es', 'en']) {
  test(`R2: memory.mjs capture names each rejected line (${language})`, async (t) => {
    const root = await project(t, ENTRY('2026-10-07T15:00:00Z', BROKEN[0]), { '.chalc/gate.json': JSON.stringify({ language }) });
    const { code, out } = await run(['capture'], root, NOW);
    assert.equal(code, 0);
    const [first, ...rest] = out.split('\n');
    assert.equal(first, textOf(language).captured(0, 0));
    assert.equal(rest.join('\n'), textOf(language).rejected([BROKEN[0]]));
    assert.ok(out.includes(BROKEN[0]));
    assert.match(out, language === 'es' ? /no se entendi/ : /not understood/);
  });
}

test('R2: with nothing rejected the output is the usual single line', async (t) => {
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear'));
  assert.equal((await run(['capture'], root, NOW)).out.split('\n').length, 1);
});

test('R2: a rejected line is reported until someone could read the warning, then no more', async (t) => {
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', BROKEN[0]));
  // Quien llama sin mostrar la salida (el veredicto del equipo) no la da por avisada.
  assert.deepEqual((await capture(root, { now: NOW })).rejected, [BROKEN[0]]);
  assert.match((await run(['capture'], root, LATER)).out, /Regla aprendida: Todo valor/);
  assert.equal((await run(['capture'], root, LATER)).out.split('\n').length, 1);
});

test('R2: the rejected text exists in both languages with the same keys', () => {
  const keys = LANGS.map((lang) => Object.keys(textOf(lang)).sort());
  assert.deepEqual(keys[0], keys[1]);
  for (const lang of LANGS) assert.equal(typeof textOf(lang).rejected, 'function');
  assert.ok(textOf('es').rejected(['x'.repeat(500)]).length < 500, 'una línea enorme se recorta');
});

// ── R3: huella, no fecha ──────────────────────────────────────────────────────────────────────────

test('R3: an entry stamped with a local hour (earlier than the last capture) is still captured', async (t) => {
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear'));
  assert.equal((await capture(root, { now: new Date('2026-10-07T20:00:00Z') })).rules, 1);

  // El agente escribe las 15:30 de su reloj (UTC-5) con una `Z`: para la máquina eso fue hace horas.
  const before = await readFile(at(root, '.chalc/review.md'), 'utf8');
  await writeFile(at(root, '.chalc/review.md'), `${before}\n${ENTRY('2026-10-07T15:30:00Z', 'Regla aprendida (fechas): Guardar en UTC', 'seguridad')}`);
  assert.equal((await capture(root, { now: new Date('2026-10-07T20:35:00Z') })).rules, 1);
  assert.deepEqual((await rulesOf(root)).map((e) => [e.concepts[0], e.seen]).sort(), [['dinero', 1], ['fechas', 1]]);
});

test('R3: capturing the same log again and again never adds a "time seen"', async (t) => {
  const root = await project(t, [
    ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear'),
    ENTRY('2026-10-07T15:05:00Z', '- Regla aprendida (dinero): redondear.', 'seguridad')
  ].join('\n'));
  assert.equal((await capture(root, { now: NOW })).rules, 2);
  for (const now of [LATER, new Date('2026-10-08T09:00:00Z')]) assert.equal((await capture(root, { now })).rules, 0);
  assert.deepEqual(await seenOf(root), [2], 'dos roles tropezaron con lo mismo: dos veces, no seis');
});

test('R3: adding an entry below does not change the fingerprint of the ones above', async (t) => {
  const first = ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear');
  const root = await project(t, first);
  await capture(root, { now: NOW });
  await writeFile(at(root, '.chalc/review.md'), `# Bitácora\r\n\r\n${first.replace(/\n/g, '\r\n')}\r\n\r\n${ENTRY('2026-10-07T15:10:00Z', '')}`);
  assert.equal((await capture(root, { now: LATER })).rules, 0);
  assert.deepEqual(await seenOf(root), [1]);
});

test('R3: correcting a rejected line captures only that rule, not the rest of its entry again', async (t) => {
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', ['Regla aprendida (dinero): Redondear', BROKEN[0]].join('\n')));
  await capture(root, { now: NOW });
  await writeFile(at(root, '.chalc/review.md'), ENTRY('2026-10-07T15:00:00Z', ['Regla aprendida (dinero): Redondear', 'Regla aprendida (fechas): Guardar en UTC'].join('\n')));
  assert.deepEqual(await capture(root, { now: LATER }), { rules: 1, decisions: 0, rejected: [] });
  assert.deepEqual((await rulesOf(root)).map((e) => [e.concepts[0], e.seen]).sort(), [['dinero', 1], ['fechas', 1]]);
});

test('R3: an old state (only capturedUntil) migrates without capturing again what the date already covered', async (t) => {
  const root = await project(t, [
    ENTRY('2026-10-07T14:00:00Z', 'Regla aprendida (dinero): Redondear'),
    ENTRY('2026-10-07T15:30:00Z', 'Regla aprendida (fechas): Guardar en UTC')
  ].join('\n'), { [STATE]: JSON.stringify({ capturedUntil: '2026-10-07T15:00:00.000Z' }) });

  assert.equal((await capture(root, { now: NOW })).rules, 1);
  assert.deepEqual((await rulesOf(root)).map((e) => e.concepts[0]), ['fechas']);
  // Ya migrado: la fecha deja de mandar y nada se repite.
  assert.equal((await capture(root, { now: LATER })).rules, 0);
  const state = JSON.parse(await readFile(at(root, STATE), 'utf8'));
  assert.equal(state.capturedUntil, LATER.toISOString());
  assert.equal(state.seen.length, 2, 'las dos entradas quedan marcadas, también la que no se volvió a guardar');
  assert.ok(state.seen.every((print) => /^[0-9a-f]{16}$/.test(print)));
});

for (const [name, broken] of [['unreadable', '{ roto'], ['missing', null], ['of another shape', '{"seen":"no","capturedUntil":7}']]) {
  test(`R3: a ${name} state does not break capture nor count again what memory already holds`, async (t) => {
    const root = await project(t, [
      ENTRY('2026-10-07T14:00:00Z', 'Regla aprendida (dinero): Redondear'),
      ENTRY('2026-10-07T14:05:00Z', 'Regla aprendida (dinero): Redondear.', 'seguridad')
    ].join('\n'));
    await capture(root, { now: NOW });
    const before = await readFile(at(root, '.chalc/review.md'), 'utf8');
    await writeFile(at(root, '.chalc/review.md'), `${before}\n${ENTRY('2026-10-07T16:30:00Z', 'Regla aprendida (fechas): Guardar en UTC')}`);
    if (broken === null) await writeFile(at(root, STATE), '');
    else await writeFile(at(root, STATE), broken);

    assert.deepEqual(await capture(root, { now: LATER }), { rules: 1, decisions: 0, rejected: [] });
    assert.deepEqual((await rulesOf(root)).map((e) => [e.concepts[0], e.seen]).sort(), [['dinero', 2], ['fechas', 1]]);
    assert.equal((await capture(root, { now: new Date('2026-10-07T18:00:00Z') })).rules, 0);
  });
}

test('R3: the list of fingerprints is capped, and the ones of the current log are the last to go', async (t) => {
  const stale = Array.from({ length: MAX_SEEN }, (_, i) => i.toString(16).padStart(16, '0'));
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear'), {
    [STATE]: JSON.stringify({ version: 2, capturedUntil: '2026-10-07T10:00:00.000Z', seen: stale })
  });
  assert.equal((await capture(root, { now: NOW })).rules, 1);
  const { seen } = JSON.parse(await readFile(at(root, STATE), 'utf8'));
  assert.equal(seen.length, MAX_SEEN);
  assert.equal(seen.includes(stale[0]), false, 'sale la más vieja');
  assert.equal(seen.includes(stale[1]), true);
  assert.equal(stale.includes(seen.at(-1)), false, 'la de la bitácora actual queda al final');
  assert.equal((await capture(root, { now: LATER })).rules, 0);
});

// ── R4: las decisiones no empeoran ────────────────────────────────────────────────────────────────

test('R4: decisions keep being captured once per gate run, with the new state too', async (t) => {
  const gate = (date) => JSON.stringify({ date, verdict: 'pass', suppressions: [{ file: 'src/a.mjs', line: 3, rule: 'weak-hash', reason: 'checksum de caché sin uso criptográfico' }] });
  const root = await project(t, ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear'), { '.chalc/gate.state.json': gate('2026-10-07T14:00:00Z') });
  assert.deepEqual(await capture(root, { now: NOW }), { rules: 1, decisions: 1, rejected: [] });
  assert.deepEqual(await capture(root, { now: LATER }), { rules: 0, decisions: 0, rejected: [] });

  await writeFile(at(root, '.chalc/gate.state.json'), gate('2026-10-07T18:00:00Z'));
  assert.deepEqual(await capture(root, { now: new Date('2026-10-07T19:00:00Z') }), { rules: 0, decisions: 1, rejected: [] });
  const [decision] = (await readMemory(root)).entries.filter((e) => e.kind === 'decision');
  assert.equal(decision.seen, 2);
});

// ── R5: las instrucciones no invitan a copiar acentos graves ──────────────────────────────────────

const agentFile = (role, name) => readFile(fileURLToPath(new URL(`../catalog/agents/${role}/${name}`, import.meta.url)), 'utf8');
const EXAMPLE = { 'agent.md': /^ *Regla aprendida \(<concepto>; sinónimos: <palabras>\): <regla> — <archivo:línea>$/m, 'agent.en.md': /^ *Learned rule \(<concept>; synonyms: <words>\): <rule> — <file:line>$/m };
const WARNING = { 'agent.md': /sin comillas ni acentos graves/, 'agent.en.md': /without quotes or backticks/ };

for (const role of ['revisor', 'seguridad', 'endurecedor']) {
  for (const name of ['agent.md', 'agent.en.md']) {
    test(`R5: ${role}/${name} shows the learned rule line in a fenced block, never between backticks`, async () => {
      const text = (await agentFile(role, name)).replace(/\r\n/g, '\n');
      assert.doesNotMatch(text, /`(?:Regla aprendida|Learned rule) \(/);
      const example = EXAMPLE[name].exec(text);
      assert.ok(example, 'el ejemplo va solo en su línea');
      const fences = text.slice(0, example.index).split('\n').filter((line) => /^\s*```/.test(line)).length;
      assert.equal(fences % 2, 1, 'dentro de un bloque cercado');
      assert.match(text, WARNING[name]);
      // El ejemplo, tal cual, es una línea que el lector entiende.
      assert.equal(bodyOf(example[0]).learned.length, 1);
    });
  }
}

test('R5: both languages of each role carry the same number of fenced blocks', async () => {
  for (const role of ['revisor', 'seguridad', 'endurecedor']) {
    const [es, en] = await Promise.all(['agent.md', 'agent.en.md'].map((name) => agentFile(role, name)));
    const count = (text) => (text.match(/^\s*```/gm) || []).length;
    assert.equal(count(es), count(en), role);
  }
});

// ── Bonus: entre worktrees ────────────────────────────────────────────────────────────────────────

test('Bonus: a review entry merged into another worktree is not counted again there', async (t) => {
  const base = await tempDir(t, 'chalc-capture-wt-');
  const review = ENTRY('2026-10-07T15:00:00Z', 'Regla aprendida (dinero): Redondear');
  const root = await gitRepo(base, { 'specs/001-x/tasks.md': '- [ ] **T1** (R1) — Hacer algo.\n' });
  const [one, two] = [join(base, 'wt-one'), join(base, 'wt-two')];
  for (const [dir, branch] of [[one, 'chalc/one'], [two, 'chalc/two']]) assert.equal(git(root, 'worktree', 'add', '-q', '-b', branch, dir).status, 0);

  await writeFiles(one, { '.chalc/review.md': review });
  assert.equal((await capture(one, { now: NOW })).rules, 1);
  // La bitácora viaja con la rama: tras unirla, el repo principal y el otro worktree traen la misma entrada.
  for (const dir of [root, two]) {
    await writeFiles(dir, { '.chalc/review.md': review });
    assert.equal((await capture(dir, { now: LATER })).rules, 0);
  }
  assert.deepEqual(await seenOf(root), [1]);

  // Y lo que SÍ es nuevo en el otro worktree cuenta.
  await writeFiles(two, { '.chalc/review.md': `${review}\n${ENTRY('2026-10-07T15:20:00Z', 'Regla aprendida (dinero): redondear', 'seguridad')}` });
  assert.equal((await capture(two, { now: new Date('2026-10-07T18:00:00Z') })).rules, 1);
  assert.deepEqual(await seenOf(root), [2]);
});
