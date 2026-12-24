// Spec 044, R47 (brief 44). Refuerzo de los lectores de sesiones: qué filas de Claude y de Codex cuentan como mensaje del
// usuario, respuesta, uso de una skill o resultado de un agente, y cuáles se ignoran. Filas sintéticas en memoria.

import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeReader } from '../catalog/evals/lib/sessionclaude.mjs';
import { codexReader } from '../catalog/evals/lib/sessioncodex.mjs';

const AGENT = { kind: 'agent', id: 'revisor' };
const SKILL = { kind: 'skill', id: 'notas' };
const AT = '2026-11-01T10:00:00.000Z';

/** Pasa `rows` por un lector y devuelve los avisos que recibió el registro, en orden. */
function heard(reader, rows, { item = SKILL, since = null } = {}) {
  const calls = [];
  const note = (name) => (...args) => { calls.push([name, ...args]); };
  const log = Object.fromEntries(['human', 'answer', 'used', 'call', 'launched', 'result'].map((name) => [name, note(name)]));
  const read = reader({ item, log, since, seen: new Set() });
  for (const row of rows) read(typeof row === 'string' ? row : JSON.stringify(row));
  return calls;
}
const claude = (rows, options) => heard(claudeReader, rows, options);
const codex = (rows, options) => heard(codexReader, rows, options);

const user = (content, extra = {}) => ({ type: 'user', timestamp: AT, message: { role: 'user', content }, ...extra });
const assistant = (...content) => ({ type: 'assistant', timestamp: AT, message: { role: 'assistant', content } });
const queued = (prompt, extra = {}) => ({ type: 'attachment', timestamp: AT, attachment: { type: 'queued_command', commandMode: 'prompt', prompt, ...extra } });
const said = (text) => [['human', text, AT]];
const use = (name, input, id = 'c1') => ({ type: 'tool_use', id, name, input });

// ── Claude: filas ─────────────────────────────────────────────────────────────────────────────────
test('R47: Claude — una fila rota, de un subagente, sin fecha o sin mensaje no cuenta', () => {
  const rows = [
    '{"type":"user" rota', [user('en una lista')], user('de un subagente', { isSidechain: true }), user('sin fecha', { timestamp: undefined }), user('fecha numérica', { timestamp: 5 }),
    { ...user(''), message: null }, { ...user(''), message: ['x'] }, { ...user(''), message: 'texto' }, { ...assistant(), message: null },
    { type: 'summary', timestamp: AT, message: { content: [{ type: 'text', text: 'resumen', nota: '"type":"user"' }] }, otro: { type: 'user' } }
  ];
  assert.deepEqual(claude([...rows, user('esta sí')]), said('esta sí'));
});

test('R47: Claude — «desde» incluye el instante justo y deja fuera lo anterior y lo que no tiene fecha legible', () => {
  const rows = [user('antes', { timestamp: '2026-11-01T09:59:59.999Z' }), user('justo'), user('ilegible', { timestamp: 'ayer' })];
  assert.deepEqual(claude(rows, { since: Date.parse(AT) }), said('justo'));
  assert.deepEqual(claude(rows).map((call) => call[1]), ['antes', 'justo', 'ilegible'], 'sin «desde» entran todas');
});

test('R47: Claude — una fila con el mismo uuid se lee una vez; sin uuid no se confunden', () => {
  assert.deepEqual(claude([user('a', { uuid: 'u1' }), user('a', { uuid: 'u1' }), user('b'), user('b')]).map((call) => call[1]), ['a', 'b', 'b']);
});

// ── Claude: mensajes del usuario ──────────────────────────────────────────────────────────────────
test('R47: Claude — los bloques de texto se unen por líneas y lo demás se ignora', () => {
  const blocks = [{ type: 'text', text: 'uno' }, null, 'suelto', { type: 'text', text: 7 }, { type: 'image', text: 'no' }, { type: 'text', text: 'dos' }];
  assert.deepEqual(claude([user(blocks)]), said('uno\ndos'));
  for (const nothing of [[], null, 7, '', '   ', { text: 'x' }]) assert.deepEqual(claude([user(nothing)]), [], JSON.stringify(nothing));
});

test('R47: Claude — el recordatorio del sistema se quita y lo que escribió el usuario queda', () => {
  const reminder = '<system-reminder>interno</system-reminder>';
  assert.deepEqual(claude([user(`${reminder} hola ${reminder}adiós `)]), said('hola adiós'));
  assert.deepEqual(claude([user('hola <system-reminder>sin cerrar')]), said('hola'));
  assert.deepEqual(claude([user(reminder)]), []);
});

test('R47: Claude — lo que escribe el programa con papel de usuario no es un mensaje; citarlo sí', () => {
  for (const text of ['<bash-input>ls</bash-input>', '<local-command-stdout>x', '<user-prompt-submit-hook>x', '<teammate-message>x', '[Request interrupted by user]', 'Caveat: x', '<task-notification>x']) {
    assert.deepEqual(claude([user(text, { origin: { kind: 'human' } })]), [], text);
  }
  assert.deepEqual(claude([user('¿Qué es <bash-input>?')]), said('¿Qué es <bash-input>?'));
});

test('R47: Claude — una orden con barra se guarda con su nombre y sus argumentos', () => {
  const name = '<command-name>/notas</command-name>';
  assert.deepEqual(claude([user(`${name}\n<command-args> 2.1 </command-args>`)]), said('/notas 2.1'));
  assert.deepEqual(claude([user(`${name}<command-args></command-args>`)]), said('/notas'));
  assert.deepEqual(claude([user(name)]), said('/notas'));
  assert.deepEqual(claude([user('<command-message>sin nombre</command-message>')]), []);
  assert.deepEqual(claude([user('<command-name>sin cerrar')]), []);
  assert.deepEqual(claude([user(`explica ${name}`)]), said(`explica ${name}`));
});

test('R47: Claude — solo cuenta lo que escribió una persona', () => {
  assert.deepEqual(claude([user('hola', { origin: { kind: 'human' } })]), said('hola'));
  for (const extra of [{ isMeta: true }, { isMeta: true, origin: { kind: 'human' } }, { origin: { kind: 'otro' } }, { origin: null }, { isCompactSummary: true }, { isVisibleInTranscriptOnly: true }]) {
    assert.deepEqual(claude([user('hola', extra)]), [], JSON.stringify(extra));
  }
});

test('R47: Claude — un mensaje en cola cuenta si es del usuario', () => {
  assert.deepEqual(claude([queued('hola')]), said('hola'));
  assert.deepEqual(claude([queued('hola', { origin: { kind: 'human' } })]), said('hola'));
  for (const extra of [{ type: 'file' }, { commandMode: 'bash' }, { origin: { kind: 'otro' } }, { origin: null }, { prompt: '<bash-input>x' }, { prompt: '' }]) {
    assert.deepEqual(claude([queued('hola', extra)]), [], JSON.stringify(extra));
  }
  assert.deepEqual(claude([{ type: 'attachment', timestamp: AT }, { type: 'attachment', timestamp: AT, attachment: 'x' }]), []);
});

// ── Claude: agentes ───────────────────────────────────────────────────────────────────────────────
const notice = (...parts) => `<task-notification>\n${parts.join('\n')}\n</task-notification>`;

test('R47: Claude — el aviso de una tarea trae su resultado, por la llamada o por la tarea', () => {
  const both = notice('<task-id>t1</task-id>', '<tool-use-id>c1</tool-use-id>', '<result> listo </result>');
  const provisional = { final: false };
  assert.deepEqual(claude([user(both, { origin: { kind: 'task-notification' } })]), [['result', 'c1', 'listo', provisional]]);
  assert.deepEqual(claude([user(both)]), [['result', 'c1', 'listo', provisional]], 'las sesiones antiguas no anotan el origen');
  assert.deepEqual(claude([queued(both, { commandMode: 'task-notification' })]), [['result', 'c1', 'listo', provisional]]);
  assert.deepEqual(claude([user(notice('<task-id>t1</task-id>', '<result>listo</result>'))]), [['result', 't1', 'listo', provisional]]);
  assert.deepEqual(claude([user(notice('<task-id>t1</task-id>', '<status>running</status>'))]), [], 'sin resultado no hay nada que anotar');
  assert.deepEqual(claude([user(notice('<task-id>t1</task-id>', '<result></result>'))]), []);
  assert.deepEqual(claude([user(`mira esto: ${both}`)]), said(`mira esto: ${both}`), 'pegar un aviso es un mensaje');
});

test('R47: Claude — un id que aparece dentro de un informe largo no se toma como el de la llamada', () => {
  const report = `${'x'.repeat(2500)}<tool-use-id>falso</tool-use-id>`;
  const calls = claude([user(notice('<task-id>t1</task-id>', `<result>${report}</result>`))]);
  assert.deepEqual(calls.map((call) => call.slice(0, 2)), [['result', 't1']]);
});

test('R47: Claude — solo la entrega de un compañero es el informe definitivo', () => {
  const origin = { kind: 'peer', senderTaskId: 't1', from: 'p', handback: true, handbackReportText: 'informe' };
  assert.deepEqual(claude([user('texto', { origin })]), [['result', 't1', 'informe']]);
  assert.deepEqual(claude([user('texto', { origin: { ...origin, senderTaskId: undefined } })]), [['result', 'p', 'informe']]);
  assert.deepEqual(claude([user('texto', { origin: { ...origin, handback: false } }), queued('texto', { origin: { ...origin, handback: 'true' } })]), []);
});

test('R47: Claude — el resultado de una llamada llega en su bloque, salvo error o lanzamiento en segundo plano', () => {
  const block = (extra = {}) => ({ type: 'tool_result', tool_use_id: 'c1', content: [{ type: 'text', text: 'R1' }, { type: 'text', text: 'R2' }], ...extra });
  assert.deepEqual(claude([user([block()])]), [['result', 'c1', 'R1\nR2']]);
  assert.deepEqual(claude([user([block({ content: 'texto' })])]), [['result', 'c1', 'texto']]);
  assert.deepEqual(claude([user([block({ is_error: true }), block({ type: 'otro' })])]), []);
  for (const how of [{ status: 'async_launched' }, { isAsync: true }]) {
    assert.deepEqual(claude([user([block()], { toolUseResult: { ...how, agentId: 't1' } })]), [['launched', 'c1', 't1']]);
  }
  assert.deepEqual(claude([user([block()], { toolUseResult: { status: 'completed', isAsync: 'no' } })]), [['result', 'c1', 'R1\nR2']]);
});

test('R47: Claude — del asistente cuentan su texto y el uso del elemento pedido', () => {
  const rows = [assistant({ type: 'text', text: 'respuesta' }, { type: 'text', text: 7 }, { type: 'thinking', text: 'pienso' },
    use('Task', { subagent_type: 'revisor', prompt: 'Revisa' }), use('Agent', { subagent_type: 'otro', prompt: 'No' }, 'c2'),
    use('Skill', { skill: 'notas' }), use('Skill', { skill: 'otra' }), use('Read', { file_path: '/p/skills/notas/SKILL.md' }),
    { ...use('Skill', { skill: 'notas' }), type: 'otro_uso' }, use('Bash', null))];
  assert.deepEqual(claude(rows, { item: AGENT }), [['answer', 'respuesta'], ['call', 'c1', 'Revisa', AT]]);
  assert.deepEqual(claude(rows), [['answer', 'respuesta'], ['used', 'skill'], ['used', 'read']]);
});

test('R47: Claude — una skill y un agente con el mismo nombre no se confunden', () => {
  const rows = [assistant(use('Skill', { skill: 'x' }), use('Task', { subagent_type: 'x', prompt: 'P' }))];
  assert.deepEqual(claude(rows, { item: { kind: 'skill', id: 'x' } }), [['used', 'skill']]);
  assert.deepEqual(claude(rows, { item: { kind: 'agent', id: 'x' } }), [['call', 'c1', 'P', AT]]);
});

// ── Codex ─────────────────────────────────────────────────────────────────────────────────────────
const PATH = '.chalc/skills/notas/SKILL.md';
const item = (payload, extra = {}) => ({ type: 'response_item', timestamp: AT, payload, ...extra });
const message = (role, ...texts) => item({ type: 'message', role, content: texts.map((text) => ({ type: 'input_text', text })) });
const shell = (args) => item({ type: 'function_call', name: 'shell', arguments: typeof args === 'string' ? args : JSON.stringify(args) });
const script = (input) => item({ type: 'custom_tool_call', name: 'exec', input });
const READ = [['used', 'read']];

test('R47: Codex — cuentan los mensajes del usuario y del asistente, sin lo que añade el programa', () => {
  const rows = [
    message('user', 'uno', 'dos'), message('assistant', 'respuesta'), message('developer', 'reglas'), message('user', '  '),
    message('user', '\n  <environment_context>x</environment_context>', '# AGENTS.md instructions', '<user_instructions>x'),
    message('user', 'usa <b> y lee # AGENTS.md'), item({ type: 'message', role: 'user', content: 'texto' }),
    item({ type: 'message', role: 'user', content: [null, { type: 'input_image' }, { text: 7 }] })
  ];
  assert.deepEqual(codex(rows), [['human', 'uno\ndos', AT], ['answer', 'respuesta'], ['human', 'usa <b> y lee # AGENTS.md', AT]]);
});

test('R47: Codex — una fila rota, de otro tipo, sin fecha o sin contenido no cuenta', () => {
  const payload = message('user', 'no').payload;
  const rows = ['{"type":"response_item" rota', [item(payload)], item(payload, { type: 'event_msg', nota: 'response_item' }), { type: 'event_msg', timestamp: AT, payload, otro: ['response_item'] },
    item(null), item([payload]), item('x'), item(payload, { timestamp: undefined }), item(payload, { timestamp: 7 })];
  assert.deepEqual(codex([...rows, message('user', 'sí')]), said('sí'));
});

test('R47: Codex — «desde» incluye el instante justo', () => {
  const rows = [{ ...message('user', 'antes'), timestamp: '2026-11-01T09:59:59.999Z' }, message('user', 'justo'), { ...message('user', 'ilegible'), timestamp: 'ayer' }];
  assert.deepEqual(codex(rows, { since: Date.parse(AT) }), said('justo'));
  assert.equal(codex(rows).length, 3);
});

test('R47: Codex — leer el SKILL.md por la shell es usar la skill, en cualquiera de sus formas', () => {
  for (const args of [{ cmd: `cat ${PATH}` }, { command: `cat ${PATH}` }, { command: ['cat', PATH] }, { command: ['sed', '-n', '1,80p', PATH] },
    { command: ['bash', '-lc', `cat ${PATH}`] }, { command: ['sh', '-c', `cat ${PATH}`] }, { command: ['bash', '-elc', `cat ${PATH}`] }]) {
    assert.deepEqual(codex([shell(args)]), READ, JSON.stringify(args));
  }
});

test('R47: Codex — una orden que no lee esa skill, o que no se entiende, no la activa', () => {
  for (const args of ['{rota', 'null', '7', {}, { command: 5 }, { command: [] }, { command: ['bash', '-lc'] }, { command: ['cat', 7, PATH] }, { command: ['cat', PATH, null] },
    { cmd: `rm ${PATH}` }, { cmd: 'cat .chalc/skills/otra/SKILL.md' }, { command: ['bash', '-lc', 'ls', 'cat', PATH] }, { command: ['cat'] }]) {
    assert.deepEqual(codex([shell(args)]), [], JSON.stringify(args));
  }
  assert.deepEqual(codex([item({ type: 'function_call_output', input: `"cat ${PATH}"`, arguments: JSON.stringify({ cmd: `cat ${PATH}` }) })]), [], 'solo cuentan las llamadas');
});

test('R47: Codex — en un script la orden se busca dentro de sus textos literales', () => {
  for (const input of [`run("cat ${PATH}")`, `run('cat ${PATH}')`, `run(\`cat ${PATH}\`)`, `run(\`cd x\ncat ${PATH}\`)`, `run("cd x\\ncat ${PATH}")`,
    `run("cat \\"${PATH}\\"")`, `run('it\\'s'); run('cat ${PATH}')`, `run(\`a \\\` b\`); run(\`cat ${PATH}\`)`]) {
    assert.deepEqual(codex([script(input)]), READ, input);
  }
  for (const input of [undefined, null, 7, ['SKILL.md'], '', `cat ${PATH}`, `// cat ${PATH}\nrun("ls")`, `run("ls ${PATH}")`, 'run("cat notas.md")']) {
    assert.deepEqual(codex([script(input)]), [], String(input));
  }
});

test('R47: Codex — de un script enorme solo se miran los primeros 200 textos', () => {
  const filler = (n) => Array.from({ length: n }, () => '"x"').join(',');
  assert.deepEqual(codex([script(`run(${filler(199)},"cat ${PATH}")`)]), READ);
  assert.deepEqual(codex([script(`run(${filler(200)},"cat ${PATH}")`)]), []);
});
