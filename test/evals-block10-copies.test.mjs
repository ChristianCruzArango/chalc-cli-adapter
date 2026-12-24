// Spec 044, T29. Límites del bucle y copias de trabajo con un proceso local simulado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { candidateDiff } from '../catalog/evals/lib/candidates.mjs';
import { optimizeDescription } from '../catalog/evals/lib/triggeropt.mjs';

const path = '.claude/skills/notas/SKILL.md';
const item = { kind: 'skill', id: 'notas', paths: [path] };
const queries = Array.from({ length: 17 }, (_, i) => ({ query: 'pedido ' + i, should: i < 8 }));
const original = '---\r\nname: notas\r\ndescription: >-\r\n  antes\r\n  larga\r\nx: conservar\r\n---\r\ndescription: no tocar\r\n';

async function project(t) {
  const root = await tempDir(t);
  await writeFiles(root, { [path]: original, 'sample.txt': 'archivo' });
  return { root, item, queries, yes: true, runsPerQuery: 1, maxIterations: 1 };
}

test('R34: usa el adaptador y mide skill-used en copias independientes, también al reescribir', async t => {
  const opts = await project(t);
  const script = join(await tempDir(t), 'fake.cjs');
  await writeFile(script, `
    const fs = require('node:fs');
    const skill = fs.readFileSync(${JSON.stringify(path)}, 'utf8');
    fs.writeFileSync('marca', '1', { flag: 'wx' });
    if (fs.readFileSync('sample.txt','utf8') !== 'archivo') process.exit(1);
    const p = fs.readFileSync(0, 'utf8');
    const rewrite = p.includes('<failures>');
    if (rewrite && (!p.includes('Spanish') || !p.includes('antes larga') || !p.includes('pedido'))) process.exit(2);
    if (skill.includes('description: nueva') && Number(p.split(' ')[1]) < 8) {
      console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'notas' } }] } }));
    }
    console.log(JSON.stringify({ type: 'result', result: rewrite ? '{"description":"nueva"}' : 'respuesta' }));
  `);
  const assistant = { ...assistantFor('claude'), command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
  const result = await optimizeDescription({ ...opts, assistant, lang: 'es' });
  assert.equal(result.best?.test, 1, JSON.stringify(result));
  assert.equal(result.n, 1);
  assert.equal((await candidateDiff(opts.root, item, 1)).length, 1);
});
