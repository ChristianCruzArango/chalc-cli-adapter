// Spec 044, T33. Fragmentos de stream-json reducidos a los argumentos observables.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';

const stream = [
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Skill","input":{"skill":"release"}}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"/repo/.agents/skills/validar-informe/SKILL.md"}}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"cat .claude/skills/release/SKILL.md && sed -n \'1,40p\' .github/skills/notes/SKILL.md"}}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"cat \\"skills/report/SKILL.md\\" | head"}}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Task","input":{"subagent_type":"revisor"}},{"type":"tool_use","name":"Agent","input":{"subagent_type":"editor"}}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Write","input":{"file_path":"skills/write/SKILL.md"}},{"type":"tool_use","name":"Read","input":{"file_path":"skills/old/SKILL.md.bak"}}]}}',
  '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"echo skills/echo/SKILL.md; cat skills/old/SKILL.md.bak > skills/dest/SKILL.md"}}]}}',
  '{"type":"result","result":"skills/text/SKILL.md"}'
];

test('R36: Claude identifica invocación y lecturas sin duplicar ni inferir de una mención', () => {
  stream.forEach(line => JSON.parse(line));
  const tr = assistantFor('claude').parse(stream);
  assert.deepEqual(tr.agents, ['revisor', 'editor']);
  assert.deepEqual(tr.skills, ['release', 'validar-informe', 'notes', 'report']);
  assert.deepEqual(assistantFor('claude').parse([stream[1]]).skills, ['validar-informe']);
  assert.deepEqual(assistantFor('claude').parse([stream[2]]).skills, ['release', 'notes']);
});

test('R36: Codex distingue la lectura de un listado, una escritura o una extensión distinta', () => {
  const line = '{"type":"item.completed","item":{"type":"command_execution","command":"ls skills/no/SKILL.md; cat skills/real/SKILL.md skills/otra/SKILL.md.bak > skills/fake/SKILL.md"}}';
  assert.deepEqual(assistantFor('codex').parse([line]).skills, ['real']);
});

test('R36: Cursor conserva el desconocido sin indicios y reconoce lecturas cuando hay argumentos', () => {
  const cursor = assistantFor('cursor');
  assert.equal(cursor.parse([stream.at(-1)]).skills, null);
  const tr = cursor.parse([stream[1], '{"type":"tool_call","name":"Bash","input":{"command":"cat skills/docs/SKILL.md"}}']);
  assert.deepEqual(tr.skills, ['validar-informe', 'docs']);
});

test('R36: el texto citado y el destino de redirección no acreditan lectura aunque parezcan órdenes', () => {
  const bash = command => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
  const lines = [bash("echo 'ejemplo; cat skills/falsa/SKILL.md'"), bash('cat "skills/otra nota/SKILL.md" > skills/out/SKILL.md'),
    bash('sed -n "1,20p" "skills/primera/SKILL.md"|head'), bash('cat skills/segunda/SKILL.md>out')];
  assert.deepEqual(assistantFor('claude').parse(lines).skills, ['otra nota', 'primera', 'segunda']);
  assert.deepEqual(assistantFor('cursor').parse([stream[4]]).agents, ['revisor', 'editor']);
});
