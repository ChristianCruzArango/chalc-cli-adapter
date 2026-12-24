// R33, R35. La CLI usa la corrida elegida, deja el candidato y cita el motivo sin inyección de terminal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

test('R33: mejora aprobada, caracteres de control y diff del candidato', async t => {
  const root = await tempDir(t);
  const script = join(await tempDir(t), 'editar.cjs');
  const path = '.claude/agents/lector.md';
  const id = '20261222-120000-000000';
  const target = { kind: 'agent', id: 'lector' };
  const run = { id, target, status: 'done', finishedAt: '2026-12-22', trials: [] };
  await writeFiles(root, { [path]: 'antes', ['.chalc/evals-out/runs/' + id + '.json']: JSON.stringify(run) });
  await writeFile(script, "require('node:fs').writeFileSync('.claude/agents/lector.md','después')");
  const assistant = { id: 'fake', command: () => ({ file: process.execPath, args: [script] }),
    parse: () => ({ output: JSON.stringify({ rationale: 'criterio\x1b', changes: ['uno'] }) }) };
  async function cli(...args) {
    const lines = [];
    const code = await main({ cwd: root, argv: ['node','evals.mjs',...args], assistant, write: s => lines.push(s) });
    return [code, ...lines];
  }
  const l = MESSAGES.en;
  assert.deepEqual(await cli('queries','lector'), [1,l.proposalErrors['skill-only']]);
  assert.deepEqual(await cli('optimize','lector','--queries','1'), [1,l.proposalErrors['skill-only']]);
  assert.deepEqual(await cli('improve','lector','--ai','--run',id,'--yes'), [0,l.aiWaiting(10),'criterio\\x1b',l.aiCandidate(1)]);
  assert.deepEqual(await cli('apply','lector','1'),[0,l.candidateStatuses.modified+' '+path,'-antes\n+después',l.applyNeedsYes]);
  assert.equal(await readFile(join(root,path),'utf8'),'antes');
});
