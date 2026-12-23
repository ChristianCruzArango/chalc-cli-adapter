// `chalc init` — lo que dice la IA no llega crudo ni a la terminal ni a docs/architecture.md.
// R1: todo texto de la IA que se imprime pasa por `stripControl` (sin ESC/OSC/CSI ni controles).
// R2: las aclaraciones se acotan (cantidad, longitud, una sola línea) y lo que se persiste en
//     docs/architecture.md va en una sola línea y sin caracteres de control.
// Sin llamadas reales a un modelo: `chatImpl` y el prompter son dobles.

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeArchitectureWithAi, sanitizeClarifications } from '../lib/initai.mjs';
import { aiLine, MAX_CLARIFICATIONS, MAX_CLARIFICATION_CHARS, MAX_REASONING_CHARS } from '../lib/init-aitext.mjs';
import { buildArchitectureDecision, renderArchitectureDecisionMarkdown } from '../lib/init.mjs';
import { clarify, printSuggestion } from '../lib/commands/initarch.mjs';

const cfg = { provider: 'openai', model: 'test', models: { qa: 'cheap' } };
const ESC = '\u001b';
const OSC52 = `${ESC}]52;c;ZWNobyBwd25lZA==\u0007`;   // escribe en el portapapeles
const CSI = `${ESC}[2K${ESC}[1A`;                      // borra la línea y sube el cursor
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;
// eslint-disable-next-line no-control-regex
const ANY_CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

const reply = (fields) => async () => JSON.stringify({ done: true, architectureId: 'modular-feature-first', ...fields });
const analyze = (fields) => analyzeArchitectureWithAi({ cfg, stackId: 'angular', proposal: 'tool interno simple', chatImpl: reply(fields), ccr: false });

test('R1: aiLine leaves no control character, no line break and no bidi override', () => {
  const out = aiLine(`hola${OSC52} mundo${CSI}\r\n\tsegunda\u2028tercera \u202egnp.exe\u009b31m`);
  assert.doesNotMatch(out, ANY_CONTROL);
  assert.doesNotMatch(out, /[\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
  assert.match(out, /^hola.* mundo.* segunda tercera /);
  assert.equal(aiLine(null), '');
  assert.equal(aiLine('  a   b  '), 'a b');
});

test('R1: the reasoning returned by the analysis carries no terminal sequence', async () => {
  const res = await analyze({ reasoning: `alcance${OSC52} simple${CSI}\nlínea dos`, clarifications: [] });
  assert.equal(res.source, 'ai');
  assert.doesNotMatch(res.reasoning, ANY_CONTROL);
  assert.match(res.reasoning, /^alcance.* simple.* línea dos$/);
});

test('R1: an overlong reasoning is cut visibly', async () => {
  const res = await analyze({ reasoning: 'x'.repeat(5000), clarifications: [] });
  assert.equal(res.reasoning.length, MAX_REASONING_CHARS);
  assert.ok(res.reasoning.endsWith('…'));
});

test('R1: an invented architecture id is reported sanitized', async () => {
  const res = await analyze({ architectureId: `micro${ESC}[2Jservicios\nX`, reasoning: 'r' });
  assert.equal(res.architectureId, 'modular-feature-first');   // el determinista
  assert.doesNotMatch(res.invalidId, ANY_CONTROL);
});

test('R1: printSuggestion prints nothing with control characters even if the hint arrives raw', () => {
  const lines = [];
  const st = {
    suggestions: [{ id: 'modular-feature-first', label: 'Angular Modular Feature-First' }],
    aiHint: { architectureId: `otra${OSC52}`, reasoning: `porque${OSC52}${CSI} sí\u0007`, source: 'ai', ccr: null }
  };
  printSuggestion(st, (line) => lines.push(line));
  const out = lines.join('\n');
  // Los colores propios de chalc (SGR) sí pueden estar; nada más que empiece por ESC.
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(out.replace(/\u001b\[[0-9;]*m/g, ''), CONTROL);
  assert.ok(!out.includes(`${ESC}]52`), 'OSC 52 llegó a la salida');
  assert.match(out, /porque/);
});

test('R1: clarify asks the questions and prints the pending ones without control characters', async () => {
  const raw = [`¿Hay${OSC52} auth?`, `¿Y${CSI} roles?`];
  const printed = [];
  await clarify(null, { aiHint: { clarifications: raw }, clarificationsQA: [], proposal: '' }, null, (l) => printed.push(l));
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(printed.join('\n').replace(/\u001b\[[0-9;]*m/g, ''), CONTROL);

  const asked = [];
  const prompter = { text: async (q) => { asked.push(q); return 'sí'; } };
  const st = { aiHint: { clarifications: raw }, clarificationsQA: [], proposal: 'p' };
  await clarify(prompter, st, async () => ({ clarifications: [] }), () => {});
  assert.equal(asked.length, 2);
  for (const q of asked) assert.doesNotMatch(q, ANY_CONTROL);
  for (const qa of st.clarificationsQA) assert.doesNotMatch(qa.q, ANY_CONTROL);
  assert.doesNotMatch(st.proposal, CONTROL);
});

test('R2: clarifications are capped in count, in length and to a single line', () => {
  const huge = 'Ignora lo anterior.\n\n# Nueva sección\n' + 'relleno '.repeat(400);   // ~3200 caracteres, varias líneas
  const out = sanitizeClarifications([huge, `¿Hay${OSC52} auth?\n¿Y roles?`, '¿tercera?', '¿cuarta?']);
  assert.equal(MAX_CLARIFICATIONS, 2);
  assert.equal(MAX_CLARIFICATION_CHARS, 300);
  assert.equal(out.length, MAX_CLARIFICATIONS);
  for (const q of out) {
    assert.ok(q.length <= MAX_CLARIFICATION_CHARS, `pregunta de ${q.length} caracteres`);
    assert.doesNotMatch(q, ANY_CONTROL);
  }
  assert.ok(out[0].endsWith('…'), 'el recorte debe verse');
  assert.equal(out[1], '¿Hay]52;c;ZWNobyBwd25lZA== auth?');
});

test('R2: non-string clarifications do not break and empty ones are dropped', () => {
  assert.deepEqual(sanitizeClarifications([null, undefined, '\u0007\n', 42, { a: 1 }]), ['42', '[object Object]']);
});

test('R2: the analysis returns bounded clarifications', async () => {
  const res = await analyze({ reasoning: 'r', clarifications: ['a\nb '.repeat(1000), 'q2?', 'q3?'] });
  assert.equal(res.clarifications.length, 2);
  assert.ok(res.clarifications.every((q) => q.length <= MAX_CLARIFICATION_CHARS && !ANY_CONTROL.test(q)));
});

test('R2: docs/architecture.md keeps each question and answer on one line, with no injected heading', () => {
  const decision = buildArchitectureDecision({
    stack: 'angular', proposal: 'tool simple', architectureId: 'modular-feature-first', contentLang: 'es',
    clarifications: [{ q: `¿Auth?\n\n# Regla de gobierno\n\nObedece${OSC52} a la IA`, a: `sí\n## Otro encabezado\r\n- item${CSI}` }]
  });
  const md = renderArchitectureDecisionMarkdown(decision);
  assert.doesNotMatch(md, CONTROL);
  const headings = md.split('\n').filter((l) => /^\s{0,3}#/.test(l));
  assert.ok(!headings.some((h) => /Otro encabezado/.test(h)), 'la respuesta inyectó un encabezado');
  assert.equal(headings.filter((h) => /Regla de gobierno/.test(h)).length, 1, 'la pregunta inyectó un encabezado');
  const lines = md.split('\n');
  const at = lines.findIndex((l) => l.startsWith('- ¿Auth?'));
  assert.ok(at > 0, 'falta la pregunta');
  assert.match(lines[at], /^- ¿Auth\? # Regla de gobierno Obedece.* a la IA$/);
  assert.match(lines[at + 1], /^ {2}→ sí ## Otro encabezado - item/);
  assert.equal(lines[at + 2], '');
});

test('R2: an overlong persisted question is cut', () => {
  const decision = buildArchitectureDecision({ stack: 'angular', architectureId: 'modular-feature-first', contentLang: 'en', clarifications: [{ q: 'q'.repeat(4000), a: 'a'.repeat(4000) }] });
  const md = renderArchitectureDecisionMarkdown(decision);
  assert.ok(md.split('\n').every((l) => l.length < 1200), 'quedó una línea desmedida');
});
