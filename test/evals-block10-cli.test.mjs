// Spec 044, T29, R33–R35. La vista previa no llama al asistente ni prepara candidatos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const path = '.claude/skills/notas/SKILL.md';
const output = '.chalc/evals-out';
const item = { kind: 'skill', id: 'notas' };
const queries = Array.from({ length: 16 }, (_, i) => ({ query: 'pedido ' + i, should: i < 8 }));
const runId = '20261222-120000-abcxyz';
const record = { id: runId, assistant: 'claude', target: item, status: 'done', finishedAt: '2026-12-22T12:01:00Z', trials: [{ trajectory: { costUsd: 0.25 } }] };

async function project(t, lang) {
  const root = await tempDir(t);
  await writeFiles(root, {
    [path]: '---\nname: notas\ndescription: antes\n---\nFin',
    '.claude/agents/lector.md': '# leer',
    '.chalc/gate.json': JSON.stringify({ language: lang }),
    [output + '/proposals/skill.notas/queries-1.json']: JSON.stringify({ item, queries }),
    [output + '/runs/' + runId + '.json']: JSON.stringify(record)
  });
  const calls = [];
  const assistant = { id: 'claude', command: ({ prompt }) => {
    calls.push(prompt);
    return { file: process.execPath, args: ['--version'] };
  }, parse: () => ({ output: JSON.stringify({ queries }), costUsd: 1 }) };
  async function cli(...args) {
    const lines = [];
    const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, assistant, write: s => lines.push(s) });
    return { code, text: lines.join('\n') };
  }
  return { root, calls, cli, assistant };
}

for (const lang of ['es', 'en']) test('R33–R35: plan acotado, coste y última corrida, ' + lang, async t => {
  const { root, calls, cli } = await project(t, lang);
  const messages = MESSAGES[lang];
  const newer = '20261222-130000-abcdef';
  const old = '20261222-100000-abcdef';
  await writeFiles(root, {
    [output + '/runs/' + newer + '.json']: JSON.stringify({ ...record, id: newer, status: 'running' }),
    [output + '/runs/' + old + '.json']: JSON.stringify({ ...record, id: old, finishedAt: '2026-12-20T12:01:00Z' })
  });
  for (const [args, pieces] of [
    [['queries', 'notas'], ['1', '$0.2500']], [['improve', 'notas', '--ai'], [runId, '$0.2500']],
    [['improve', 'notas', '--ai', '--run', old], [old]],
    [['optimize', 'notas', '--queries', '1'], ['192', '3', '$48.7500']],
    [['optimize', 'notas', '--iterations', '2', '--queries', '1'], ['144', '2', '$36.5000']]
  ]) {
    const res = await cli(...args);
    assert.equal(res.code, 0, res.text);
    for (const piece of [...pieces, 'claude', 'skill:notas', messages.planConfirm]) assert.ok(res.text.includes(piece), piece + ' ' + res.text);
  }
  for (const args of [['queries'], ['queries', 'lector'], ['queries', 'notas', '--ai'], ['queries', 'notas', '--yes', '--yes'],
    ['optimize', 'notas'], ['optimize', 'notas', '--queries', '--yes'], ['optimize', 'notas', '--queries', '1', '--iterations', '0'],
    ['optimize', 'notas', '--queries', '21'], ['optimize', 'notas', '--queries', '2'], ['improve', 'notas', '--run', old],
    ['improve', 'notas', '--ai', '--run', newer], ['improve', 'lector', '--ai'], ['improve', 'notas', '--ai', '--run', '--yes']]) {
    assert.equal((await cli(...args)).code, 1, String(args));
  }
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(root, output, 'candidates')), false);
});

test('R33–R35: consultas persistidas, error del editor y fallo del asistente de optimización', async t => {
  const { root, cli, calls, assistant } = await project(t, 'en');
  const result = await cli('queries', 'skill:notas', '--yes');
  assert.equal(result.code, 0);
  for (const part of ['queries-2.json', 'pedido 0', 'pedido 15', '$1.0000']) assert.ok(result.text.includes(part));
  const tEn = MESSAGES.en;
  assert.equal((await cli('improve', 'notas', '--ai', '--yes')).text, tEn.aiWaiting(10) + '\n' + tEn.proposalErrors.unparseable);
  assistant.parse = () => ({ output: 'hello', faults: ['failure'] });
  const res = await cli('optimize', 'notas', '--queries', '2', '--yes', '--iterations', '1');
  assert.equal(res.code, 1);
  assert.equal(res.text, tEn.aiOptimizing(3, 5) + '\n' + tEn.proposalErrors['env-error'] + ' (failure)');
  assert.equal(calls.length, 3);
  const progress = JSON.parse(await readFile(join(root, output, 'optimize/skill.notas.json')));
  assert.equal(progress.reason, 'env-error');
  assert.equal(progress.detail, 'failure');
});
