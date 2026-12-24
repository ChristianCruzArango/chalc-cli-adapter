// Spec 050, bloque C — el contenido del archivo de agente de cada asistente (R7, R8, R13, R14).
// Lo que se prueba aquí es puro: rol + texto + modelo → contenido. Dónde y cuándo se escribe, en
// `agent-files-write.test.mjs`; el equipado entero, en `agent-files-equip.test.mjs`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { agentFile, renderAgent } from '../lib/targetkit/agentfiles.mjs';
import { tomlString } from '../lib/targetkit/formats.mjs';
import { isClosedRole, loadRoles } from '../lib/roles.mjs';

const MARKDOWN = ['copilot', 'cursor', 'antigravity'];
const REVIEWER = { id: 'revisor', writes: ['.chalc/review.md'], forbiddenWrites: ['**'] };
const WORKER = { id: 'desarrollador', writes: ['**'], forbiddenWrites: ['.chalc/gate/**'] };
const render = (target, over = {}) => renderAgent(target, { role: REVIEWER, description: 'Revisa: todo', text: 'Eres el revisor.\n', model: '', code: 'es', ...over });
// Las líneas del frontmatter y el cuerpo que queda tras la marca.
function parts(content) {
  const lines = content.split('\n');
  const end = lines.indexOf('---', 1);
  return { front: lines.slice(1, end), after: lines.slice(end + 1) };
}

// Una cadena básica de TOML 1.0: ni comillas, ni barras, ni controles sin escapar. Sus escapes son un subconjunto
// de los de JSON, así que JSON.parse la decodifica.
const BASIC = /^"(?:[^"\\\u0000-\u001f\u007f]|\\(?:["\\nrt]|u[0-9A-F]{4}))*"$/;
const NASTY = ['"""', "'''", '\\', 'C:\\nueva\\u0041', 'a\nb\r\nc\td', '\u0000\u0007\b\f\u001b[31m\u007f', ']]', '"\nmodel = "otro"\n[mcp_servers.x]\ncommand = "sh"', 'ñ 🔍 — «x»', ''];

test('R13: cada asistente tiene su ruta de agente', () => {
  const paths = Object.fromEntries(['codex', ...MARKDOWN].map((target) => [target, agentFile(target, 'revisor')]));
  assert.deepEqual(paths, {
    codex: '.codex/agents/revisor.toml', copilot: '.github/agents/revisor.agent.md',
    cursor: '.cursor/agents/revisor.md', antigravity: '.agents/agents/revisor.md'
  });
});

test('R13: un id de rol que no es un identificador simple nunca llega a una ruta', () => {
  for (const id of ['../../fuera', 'a/b', 'a\\b', '.', '', 'Rol', 'a b', undefined]) assert.throws(() => agentFile('codex', id), Error, String(id));
});

test('R13: tomlString escapa el texto malicioso en una sola cadena básica que se lee igual', () => {
  for (const text of [...NASTY, NASTY.join('\n')]) {
    const literal = tomlString(text);
    assert.match(literal, BASIC, JSON.stringify(text));
    assert.equal(JSON.parse(literal), text);
  }
  assert.equal(tomlString('\u007f\u0001'), '"\\u007F\\u0001"');
});

test('R7, R13: Codex recibe un TOML con una clave por línea y el texto del rol escapado', () => {
  const text = NASTY.join('\n');
  const lines = render('codex', { text, description: 'x"\nmodel = "malo"', model: 'gpt-x' }).trimEnd().split('\n');
  assert.match(lines[0], /^# chalc:managed: /);
  const entries = lines.slice(1).filter(Boolean).map((line) => /^(\w+) = (".*")$/.exec(line));
  assert.ok(entries.every((entry) => entry && BASIC.test(entry[2])), lines.join('\n'));
  assert.deepEqual(Object.fromEntries(entries.map(([, key, value]) => [key, JSON.parse(value)])), {
    name: 'revisor', description: 'x"\nmodel = "malo"', model: 'gpt-x', developer_instructions: text
  });
});

test('R7, R13: los de Markdown abren con el frontmatter, luego la marca y luego el texto del rol tal cual', () => {
  for (const target of MARKDOWN) {
    const content = render(target, { model: 'modelo-x' });
    assert.ok(content.startsWith('---\n'), target);
    const { front, after } = parts(content);
    assert.ok(front.includes('name: revisor') && front.includes('description: "Revisa: todo"') && front.includes('model: modelo-x'), target);
    assert.match(after[1], /^<!-- chalc:managed: .* -->$/, target);
    assert.equal(after.slice(3).join('\n'), 'Eres el revisor.\n', target);
  }
});

test('R13: una descripción o un modelo con saltos de línea no añade claves al frontmatter', () => {
  for (const target of MARKDOWN) {
    const keys = parts(render(target, { role: WORKER, description: 'x\n---\ntools: [edit]', model: 'm\nreadonly: false' })).front.map((line) => line.split(':')[0]);
    assert.deepEqual(keys, ['name', 'description', 'model'], target);
  }
});

test('R8: sin modelo no se escribe ningún campo de modelo', () => {
  for (const target of ['codex', ...MARKDOWN]) assert.doesNotMatch(render(target), /^model\b/m, target);
});

test('R14: en Copilot quien no puede escribir código va sin `edit`; el resto, sin lista de herramientas', () => {
  assert.ok(parts(render('copilot')).front.includes('tools: [read, search, execute]'));
  assert.doesNotMatch(render('copilot', { role: WORKER }), /^tools:/m);
});

test('R14: en Copilot quien solo coordina (no escribe ni su bitácora) puede además lanzar a los otros agentes; quien revisa, no', () => {
  const LEAD = { id: 'lider', writes: [], forbiddenWrites: ['**'] };
  assert.ok(parts(render('copilot', { role: LEAD })).front.includes('tools: [read, search, execute, agent]'));
  assert.ok(!render('copilot').includes('agent]'));
  assert.ok(parts(render('copilot', { role: { id: 'x', forbiddenWrites: ['**'] } })).front.includes('tools: [read, search, execute, agent]'), 'sin writes declarado tampoco escribe nada');
  assert.doesNotMatch(render('copilot', { role: { id: 'x', writes: [], forbiddenWrites: [] } }), /^tools:/m);
});

test('R14: quien no puede escribir código sale del contrato, no de una lista de nombres', async () => {
  assert.equal(isClosedRole({ id: 'inventado', writes: ['.chalc/review.md'], forbiddenWrites: ['**'] }), true);
  assert.equal(isClosedRole({ id: 'revisor', writes: ['**'] }), false);
  for (const role of await loadRoles()) assert.equal(isClosedRole(role), !role.tools.includes('Edit'), role.id);
});

// `readonly` quitaría a quien revisa la shell que cambia estado, y con ella su firma en `.chalc/review.md`.
// Antigravity SÍ lleva `tools`: sin ella un agente propio solo lee (`guard-antigravity-real.test.mjs`).
test('R14: Cursor no lleva `readonly`, y Antigravity lleva las herramientas del contrato', () => {
  assert.deepEqual(parts(render('cursor')).front.map((line) => line.split(':')[0]), ['name', 'description']);
  assert.deepEqual(parts(render('antigravity')).front.map((line) => line.split(':')[0]), ['name', 'description']);
  const withTools = render('antigravity', { role: { ...REVIEWER, tools: ['Read', 'Bash', 'Write'] }, hooks: ['hooks: [x.json]'] });
  assert.deepEqual(parts(withTools).front.slice(2), ['tools: [read_file, run_command, manage_task, write_file]', 'hooks: [x.json]']);
});

test('R13: tomlString escapa cada carácter con su secuencia exacta, y lo que no es texto queda como cadena vacía', async () => {
  const { tomlString } = await import(new URL('../lib/targetkit/formats.mjs', import.meta.url).href);
  const cases = [['a', '"a"'], ['\\', '"\\\\"'], ['"', '"\\""'], ['\n', '"\\n"'], ['\r', '"\\r"'], ['\t', '"\\t"'], ['\u0000', '"\\u0000"'], ['\u001b', '"\\u001B"'], ['\u007f', '"\\u007F"'],
    ['"""\nmodel = "x"', '"\\"\\"\\"\\nmodel = \\"x\\""'], ['C:\\ruta', '"C:\\\\ruta"'], ['ñ 🔍', '"ñ 🔍"'], ['', '""'], [null, '""'], [undefined, '""'], [7, '"7"']];
  for (const [value, expected] of cases) assert.equal(tomlString(value), expected, JSON.stringify(value));
});

test('R13: el agente de Codex lleva su marca, el modelo solo si lo hay, y nada más que sus claves', () => {
  const lines = (over) => render('codex', over).split('\n');
  assert.deepEqual(lines().map((line) => line.split(' ')[0]), ['#', 'name', 'description', 'developer_instructions', '']);
  assert.deepEqual(lines({ model: 'gpt-x' }).map((line) => line.split(' ')[0]), ['#', 'name', 'description', 'model', 'developer_instructions', '']);
  assert.equal(lines({ model: 'gpt-x' })[3], 'model = "gpt-x"');
  assert.equal(lines()[3], 'developer_instructions = "Eres el revisor.\\n"');
});

test('R13: en los agentes Markdown, tras el frontmatter va una línea en blanco, la marca y el texto', () => {
  for (const target of MARKDOWN) {
    const all = render(target).split('\n');
    const end = all.indexOf('---', 1);
    assert.equal(all[end + 1], '', target);
    assert.ok(all[end + 2].startsWith('<!-- chalc:managed') && all[end + 2].endsWith('-->'), target);
    assert.deepEqual(all.slice(end + 3), ['', 'Eres el revisor.', ''], target);
  }
});
