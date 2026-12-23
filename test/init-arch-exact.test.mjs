// `chalc init` — resultado EXACTO, en proceso, de las piezas que sanean lo que dice la IA y validan
// `--architecture`. Complementa a init-ai-sanitize (R1, R2) e init-invalid-args (R3, R4): aquí cada
// rama fija la línea exacta, para que un cambio de un carácter se note. Sin llamadas a ningún modelo.

import test from 'node:test';
import assert from 'node:assert/strict';
import { aiLine, MAX_ANSWER_CHARS, MAX_CLARIFICATION_CHARS, MAX_ID_CHARS, MAX_REASONING_CHARS } from '../lib/init-aitext.mjs';
import { analyzeArchitectureWithAi } from '../lib/initai.mjs';
import { buildArchitectureDecision, getStack, renderArchitectureDecisionMarkdown } from '../lib/init.mjs';
import { aiSuggestion, clarify, printSuggestion, requestedArchitecture } from '../lib/commands/initarch.mjs';
import { c } from '../lib/commands/context.mjs';
import { t, lang } from '../lib/i18n.mjs';

const ESC = '\u001b';
const collect = () => { const lines = []; return { lines, print: (l) => lines.push(l) }; };

// ── R1/R2: aiLine ──────────────────────────────────────────────────────────────────────────────────

test('R1: aiLine turns every kind of line break and tab into ONE space', () => {
  assert.equal(aiLine('a\tb'), 'a b');
  assert.equal(aiLine('a\nb'), 'a b');
  assert.equal(aiLine('a\r\nb'), 'a b');
  assert.equal(aiLine('a\n\n\nb'), 'a b');
  assert.equal(aiLine('a\u2028b\u2029c'), 'a b c');
  assert.equal(aiLine('a  b'), 'a b');
  assert.equal(aiLine('a      b   c'), 'a b c');
  assert.equal(aiLine('a b'), 'a b');
  assert.equal(aiLine('a \u0007 b'), 'a b');   // el control deja dos espacios: también se juntan
  assert.equal(aiLine('  ab  '), 'ab');
});

test('R1: aiLine removes ESC, C0 and C1 controls and keeps the visible rest', () => {
  assert.equal(aiLine(`x${ESC}[2Ky`), 'x[2Ky');
  assert.equal(aiLine(`x${ESC}]52;c;QQ==\u0007y`), 'x]52;c;QQ==y');
  assert.equal(aiLine('x\u0000\u0008\u007f\u0085\u009by'), 'xy');
});

test('R1: aiLine removes each bidi mark and nothing around it', () => {
  for (const mark of ['\u200e', '\u200f', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069']) {
    assert.equal(aiLine(`a${mark}b${mark}c`), 'abc', `U+${mark.codePointAt(0).toString(16)}`);
  }
  assert.equal(aiLine('a\u200db\u2065c\u206ad'), 'a\u200db\u2065c\u206ad');   // vecinos que NO son marcas de dirección
});

test('R1: aiLine accepts null, undefined and non-strings', () => {
  assert.equal(aiLine(null), '');
  assert.equal(aiLine(undefined), '');
  assert.equal(aiLine(''), '');
  assert.equal(aiLine(42), '42');
  assert.equal(aiLine(0), '0');
  assert.equal(aiLine(false), 'false');
});

test('R2: aiLine has no cap by default and cuts exactly at the cap otherwise', () => {
  const long = 'x'.repeat(10000);
  assert.equal(aiLine(long), long);
  assert.equal(aiLine('abcd', 4), 'abcd');          // longitud == tope: intacto, sin «…»
  assert.equal(aiLine('abcde', 4), 'abc…');         // tope + 1: se recorta y se ve
  assert.equal(aiLine('abcde', 5), 'abcde');
  assert.equal(aiLine('ab cde', 4), 'ab…');         // no deja un espacio antes de «…»
  assert.equal(aiLine('  abcdef', 4), 'abc…');      // el tope se mide ya limpio
  assert.equal(aiLine('abcde', 4).length, 4);
});

test('R2: aiLine never leaves half a surrogate pair at the cut', () => {
  assert.equal(aiLine('ab😀cd', 4), 'ab…');         // el corte cae en medio del emoji: se quita entero
  assert.equal(aiLine('😀abcdef', 5), '😀ab…');     // un emoji completo ANTES del corte se conserva
  assert.equal(aiLine('a😀bcdef', 4), 'a😀…');
});

test('R2: the caps are the documented ones', () => {
  assert.deepEqual([MAX_CLARIFICATION_CHARS, MAX_REASONING_CHARS, MAX_ANSWER_CHARS, MAX_ID_CHARS], [300, 600, 500, 80]);
});

// ── R1: printSuggestion ────────────────────────────────────────────────────────────────────────────

const SUGGESTIONS = [
  { id: 'uno', label: 'Arquitectura Uno' },
  { id: 'dos', label: { es: 'Arquitectura Dos', en: 'Architecture Two' } },
  { id: 'tres', label: 'Arquitectura Tres' }
];
const labelDos = lang === 'en' ? 'Architecture Two' : 'Arquitectura Dos';

test('R1: printSuggestion prints exactly header, architecture, why and the human-decision line', () => {
  const out = collect();
  const st = { suggestions: SUGGESTIONS, recommendedIndex: 0, aiHint: { architectureId: 'dos', reasoning: `dominio${ESC}[2K real\ncon reglas`, source: 'ai', ccr: null } };
  printSuggestion(st, out.print);
  assert.deepEqual(out.lines, [
    '\n' + c.bold(t('initAiSuggestion')) + c.dim(''),
    `  ${t('initAiArch')}: ${c.bold(labelDos)}`,
    `  ${t('initAiWhy', 'dominio[2K real con reglas')}`,
    c.dim('  ' + t('initHumanDecision'))
  ]);
  assert.equal(st.recommendedIndex, 1);
  assert.ok(out.lines[1].includes(labelDos) && out.lines[0].includes(t('initAiSuggestion')));
  assert.notEqual(t('initAiArch'), 'initAiArch');
});

test('R1: printSuggestion marks the fallback, omits an empty why and prints the CCR line', () => {
  const out = collect();
  const st = { suggestions: SUGGESTIONS, recommendedIndex: 2, aiHint: { architectureId: 'uno', reasoning: ' \n ', source: 'fallback', ccr: { entries: 3, charsSaved: 1200 } } };
  printSuggestion(st, out.print);
  assert.deepEqual(out.lines, [
    '\n' + c.bold(t('initAiSuggestion')) + c.dim('  ' + t('initAiFallback')),
    `  ${t('initAiArch')}: ${c.bold('Arquitectura Uno')}`,
    c.dim('  ' + t('initAiCcr', 3, 1200)),
    c.dim('  ' + t('initHumanDecision'))
  ]);
  assert.equal(st.recommendedIndex, 0);
  assert.match(out.lines[2], /3 ref.*1200/);
});

test('R1: printSuggestion shows 0 for CCR numbers that are not numbers', () => {
  const out = collect();
  printSuggestion({ suggestions: SUGGESTIONS, aiHint: { architectureId: 'tres', source: 'ai', ccr: { entries: `${ESC}[2J`, charsSaved: undefined } } }, out.print);
  assert.equal(out.lines.length, 4);
  assert.equal(out.lines[2], c.dim('  ' + t('initAiCcr', 0, 0)));
  const mixed = collect();
  printSuggestion({ suggestions: SUGGESTIONS, aiHint: { architectureId: 'tres', source: 'ai', ccr: { entries: '7', charsSaved: 'x' } } }, mixed.print);
  assert.equal(mixed.lines[2], c.dim('  ' + t('initAiCcr', 7, 0)));
});

test('R1: printSuggestion shows a sanitized, capped id when it is not one of the suggestions', () => {
  const out = collect();
  const st = { suggestions: SUGGESTIONS, recommendedIndex: 2, aiHint: { architectureId: `micro${ESC}[2J\nservicios`, reasoning: 'r', source: 'other', ccr: null } };
  printSuggestion(st, out.print);
  assert.deepEqual(out.lines, [
    '\n' + c.bold(t('initAiSuggestion')) + c.dim(''),
    `  ${t('initAiArch')}: ${c.bold('micro[2J servicios')}`,
    `  ${t('initAiWhy', 'r')}`,
    c.dim('  ' + t('initHumanDecision'))
  ]);
  assert.equal(st.recommendedIndex, 2);   // no se toca si la IA no acertó con una del stack
  const long = collect();
  printSuggestion({ suggestions: SUGGESTIONS, aiHint: { architectureId: 'z'.repeat(200), reasoning: 'y'.repeat(900), source: 'ai' } }, long.print);
  assert.equal(long.lines[1], `  ${t('initAiArch')}: ${c.bold('z'.repeat(MAX_ID_CHARS - 1) + '…')}`);
  assert.equal(long.lines[2], `  ${t('initAiWhy', 'y'.repeat(MAX_REASONING_CHARS - 1) + '…')}`);
});

// ── R1/R2: clarify ─────────────────────────────────────────────────────────────────────────────────

const neverPrompt = { text: async () => { throw new Error('no debía preguntar'); } };
const neverAnalyze = async () => { throw new Error('no debía re-analizar'); };

test('R2: clarify does nothing without questions (missing, empty or only blanks)', async () => {
  for (const clarifications of [undefined, null, [], ['', ' \n ', '\u0007']]) {
    for (const prompter of [null, neverPrompt]) {
      const out = collect();
      const st = { aiHint: { clarifications }, clarificationsQA: [], proposal: 'p' };
      await clarify(prompter, st, neverAnalyze, out.print);
      assert.deepEqual(out.lines, []);
      assert.equal(st.proposal, 'p');
    }
  }
});

test('R1: clarify without prompter prints ONE exact pending line and asks nothing', async () => {
  const out = collect();
  const st = { aiHint: { clarifications: [`¿Hay${ESC}[2K auth?`, '\u0007', '¿Y\nroles?'] }, clarificationsQA: [], proposal: 'p' };
  await clarify(null, st, neverAnalyze, out.print);
  assert.deepEqual(out.lines, [c.dim('  ' + t('initAiPending', '¿Hay[2K auth? · ¿Y roles?'))]);
  assert.ok(out.lines[0].includes('¿Hay[2K auth? · ¿Y roles?'));
  assert.notEqual(t('initAiPending', 'x'), 'initAiPending');
  assert.deepEqual(st.clarificationsQA, []);
  assert.equal(st.proposal, 'p');
});

test('R2: clarify with prompter asks each question, appends the answers and re-analyzes', async () => {
  const out = collect();
  const asked = [];
  const answers = ['  sí, con JWT  ', 'tres roles'];
  const prompter = { text: async (q) => { asked.push(q); return answers[asked.length - 1]; } };
  const next = { clarifications: [], architectureId: 'dos' };
  let analyzed = 0;
  const st = { aiHint: { clarifications: ['¿Hay\nauth?', 'q'.repeat(400)] }, clarificationsQA: [], proposal: 'propuesta' };
  await clarify(prompter, st, async () => { analyzed += 1; return next; }, out.print);
  const q2 = 'q'.repeat(MAX_CLARIFICATION_CHARS - 1) + '…';
  assert.deepEqual(asked, ['  ¿Hay auth?', `  ${q2}`]);
  assert.deepEqual(st.clarificationsQA, [{ q: '¿Hay auth?', a: 'sí, con JWT' }, { q: q2, a: 'tres roles' }]);
  const title = lang === 'en' ? 'User clarifications' : 'Aclaraciones del usuario';
  assert.equal(st.proposal, `propuesta\n\n${title}:\n- ¿Hay auth? → sí, con JWT\n- ${q2} → tres roles`);
  assert.deepEqual(out.lines, [
    '\n  ' + c.bold(t('initAiClarifyHdr')) + c.dim('  ' + t('initAiClarifyHint')),
    c.dim('  ' + t('initAiReanalyzing'))
  ]);
  for (const key of ['initAiClarifyHdr', 'initAiClarifyHint', 'initAiReanalyzing']) assert.notEqual(t(key), key);
  assert.equal(analyzed, 1);
  assert.equal(st.aiHint, next);
});

test('R2: clarify keeps only the answered questions and does not re-analyze if none was answered', async () => {
  const blank = collect();
  const hint = { clarifications: ['¿a?', '¿b?'] };
  const st = { aiHint: hint, clarificationsQA: [], proposal: 'p' };
  await clarify({ text: async () => '   ' }, st, neverAnalyze, blank.print);
  assert.deepEqual(blank.lines, ['\n  ' + c.bold(t('initAiClarifyHdr')) + c.dim('  ' + t('initAiClarifyHint'))]);
  assert.deepEqual(st.clarificationsQA, []);
  assert.equal(st.proposal, 'p');
  assert.equal(st.aiHint, hint);

  const some = collect();
  const replies = ['', 'solo esta'];
  const st2 = { aiHint: { clarifications: ['¿a?', '¿b?'] }, clarificationsQA: [], proposal: 'p' };
  await clarify({ text: async () => replies.shift() }, st2, async () => ({ clarifications: [] }), some.print);
  assert.deepEqual(st2.clarificationsQA, [{ q: '¿b?', a: 'solo esta' }]);
  assert.ok(st2.proposal.endsWith(':\n- ¿b? → solo esta'));
  assert.equal(some.lines.length, 2);
});

// ── R1: aiSuggestion (config y análisis inyectados) ────────────────────────────────────────────────

// `printAiLine` escribe con console.log: se silencia durante la llamada para no ensuciar la salida.
async function quietly(fn) {
  const original = console.log;
  console.log = () => {};
  try { return await fn(); } finally { console.log = original; }
}
const CFG = { provider: 'openai', apiKey: 'k', model: 'm' };

test('R1: aiSuggestion without AI configured says so and analyzes nothing', async () => {
  const out = collect();
  const st = { stackId: 'angular', proposal: 'p', suggestions: SUGGESTIONS, aiHint: null, clarificationsQA: [] };
  await aiSuggestion(null, st, { loadCfg: async () => ({}), analyzeWith: neverAnalyze, print: out.print });
  assert.deepEqual(out.lines, [c.dim('  ' + t('initAiNotConf'))]);
  assert.equal(st.aiHint, null);
});

test('R1: aiSuggestion reports an AI failure in one sanitized line and keeps going', async () => {
  const out = collect();
  const st = { stackId: 'angular', proposal: 'p', suggestions: SUGGESTIONS, aiHint: null, clarificationsQA: [] };
  const analyzeWith = async () => { throw new Error(`HTTP 500${ESC}]52;c;QQ==\u0007 caído${ESC}[2K`); };
  await quietly(() => aiSuggestion(null, st, { loadCfg: async () => CFG, analyzeWith, print: out.print }));
  assert.deepEqual(out.lines, [
    c.dim('  ' + t('initAiAnalyzing')),
    c.yellow('  ! ' + t('initAiFailed', 'HTTP 500]52;c;QQ== caído[2K'))
  ]);
  assert.ok(out.lines[1].includes('HTTP 500]52;c;QQ== caído[2K') && !out.lines[1].includes('initAiFailed'));
  assert.equal(st.aiHint, null);
});

test('R1: aiSuggestion passes the stack and proposal to the analysis and prints its suggestion', async () => {
  const out = collect();
  const seen = [];
  const st = { stackId: 'angular', proposal: 'mi propuesta', suggestions: SUGGESTIONS, recommendedIndex: 0, aiHint: null, clarificationsQA: [] };
  const analyzeWith = async (opts) => { seen.push(opts); return { architectureId: 'tres', reasoning: 'porque sí', clarifications: ['¿auth?'], source: 'ai', ccr: null }; };
  await quietly(() => aiSuggestion(null, st, { loadCfg: async () => CFG, analyzeWith, print: out.print }));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].cfg, CFG);
  assert.equal(seen[0].stackId, 'angular');
  assert.equal(seen[0].proposal, 'mi propuesta');
  assert.equal(seen[0].language, lang === 'en' ? 'English' : 'español');
  assert.ok(Array.isArray(seen[0].principles) && seen[0].principles.length > 0);
  assert.deepEqual(out.lines, [
    c.dim('  ' + t('initAiAnalyzing')),
    c.dim('  ' + t('initAiPending', '¿auth?')),
    '\n' + c.bold(t('initAiSuggestion')) + c.dim(''),
    `  ${t('initAiArch')}: ${c.bold('Arquitectura Tres')}`,
    `  ${t('initAiWhy', 'porque sí')}`,
    c.dim('  ' + t('initHumanDecision'))
  ]);
  assert.equal(st.recommendedIndex, 2);
});

// ── R4: requestedArchitecture ──────────────────────────────────────────────────────────────────────

test('R4: requestedArchitecture returns an empty id when the flag is absent', () => {
  for (const empty of [undefined, null, false, '']) assert.equal(requestedArchitecture('angular', empty), '');
  for (const empty of [undefined, null, false, '']) assert.equal(requestedArchitecture('noexiste', empty), '');
});

test('R4: requestedArchitecture normalizes casing and spaces of a valid id', () => {
  assert.equal(requestedArchitecture('fastify', 'clean-hexagonal'), 'clean-hexagonal');
  assert.equal(requestedArchitecture('fastify', ' CLEAN-Hexagonal\t'), 'clean-hexagonal');
  for (const a of getStack('dotnet').architectures) assert.equal(requestedArchitecture('dotnet', a.id), a.id);
});

test('R4: requestedArchitecture fails with the exact message listing the valid ones', () => {
  const valid = getStack('fastify').architectures.map((a) => a.id);
  assert.ok(valid.length >= 2);
  const message = (stack, raw) => { try { requestedArchitecture(stack, raw); } catch (e) { return e.message; } return null; };
  assert.equal(message('fastify', 'clean-hexagnal'), t('initArchUnsupported', 'clean-hexagnal', 'fastify', valid.join(', ')));
  const word = lang === 'en' ? 'Invalid architecture for fastify: clean-hexagnal. Available: ' : 'Arquitectura no válida para fastify: clean-hexagnal. Disponibles: ';
  assert.equal(message('fastify', 'clean-hexagnal'), word + valid.join(', '));
  assert.equal(message('fastify', true), t('initArchUnsupported', 'true', 'fastify', valid.join(', ')));   // flag sin valor
  assert.equal(message('fastify', ' '), t('initArchUnsupported', ' ', 'fastify', valid.join(', ')));
  assert.equal(message('fastify', `x${ESC}[2Jy`), t('initArchUnsupported', 'x[2Jy', 'fastify', valid.join(', ')));
  assert.equal(message('fastify', 'Mal-Escrita'), t('initArchUnsupported', 'Mal-Escrita', 'fastify', valid.join(', ')));
});

test('R4: requestedArchitecture on an unknown stack fails with an empty list, not with a crash', () => {
  for (const stack of ['noexiste', 'constructor', undefined]) {
    assert.throws(() => requestedArchitecture(stack, 'x'), { name: 'Error', message: t('initArchUnsupported', 'x', stack, '') });
  }
});

// ── R3: getStack ───────────────────────────────────────────────────────────────────────────────────

test('R3: getStack returns null for empty or missing ids', () => {
  for (const id of [undefined, null, '', 0, false, 'undefined', 'null']) assert.equal(getStack(id), null, String(id));
  assert.equal(getStack('Angular').label, getStack('angular').label);
});

// ── R1/R2: lo que devuelve el análisis y lo que se escribe en docs/architecture.md ─────────────────

test('R1: the analysis returns an empty reasoning when the model gives none', async () => {
  const cfg = { provider: 'openai', model: 'test', models: { qa: 'cheap' } };
  for (const reasoning of [undefined, null, '', 0, false]) {
    const chatImpl = async () => JSON.stringify({ done: true, architectureId: 'modular-feature-first', reasoning });
    const res = await analyzeArchitectureWithAi({ cfg, stackId: 'angular', proposal: 'tool simple', chatImpl, ccr: false });
    assert.equal(res.reasoning, '', String(reasoning));
  }
});

const DOC_TITLES = { es: { clarif: '## Preguntas resueltas con el usuario', gov: '## Regla de gobierno' }, en: { clarif: '## Questions resolved with the user', gov: '## Governance rule' } };

for (const code of ['es', 'en']) {
  test(`R2: docs/architecture.md writes the clarifications section exactly (${code})`, () => {
    const decision = buildArchitectureDecision({
      stack: 'angular', architectureId: 'modular-feature-first', contentLang: code,
      clarifications: [{ q: '¿Auth?\n# X', a: 'sí\n- y' }, { q: 'q'.repeat(400), a: 'a'.repeat(700) }]
    });
    const lines = renderArchitectureDecisionMarkdown(decision).split('\n');
    const at = lines.indexOf(DOC_TITLES[code].clarif);
    assert.ok(at > 0);
    assert.deepEqual(lines.slice(at, at + 8), [
      DOC_TITLES[code].clarif,
      '',
      '- ¿Auth? # X',
      '  → sí - y',
      '- ' + 'q'.repeat(MAX_CLARIFICATION_CHARS - 1) + '…',
      '  → ' + 'a'.repeat(MAX_ANSWER_CHARS - 1) + '…',
      '',
      DOC_TITLES[code].gov
    ]);
  });

  test(`R2: docs/architecture.md has no clarifications section when there are none (${code})`, () => {
    const base = buildArchitectureDecision({ stack: 'angular', architectureId: 'modular-feature-first', contentLang: code });
    for (const clarifications of [[], undefined, null]) {
      const lines = renderArchitectureDecisionMarkdown({ ...base, clarifications }).split('\n');
      assert.ok(!lines.includes(DOC_TITLES[code].clarif));
      const gov = lines.indexOf(DOC_TITLES[code].gov);
      assert.equal(lines[gov - 1], '');
      assert.match(lines[gov - 2], /^\d+\. /);   // justo antes van los pasos numerados, nada intercalado
    }
  });
}
