// Spec 044, R44–R46. Proyecto temporal con evals particionadas y corridas escritas a mano. El asistente es un script local.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { main } from '../../catalog/evals/evals.mjs';
import { assistantFor } from '../../catalog/evals/lib/assistants/index.mjs';
import { evalFromCase } from '../../catalog/evals/lib/author.mjs';
import { serializeEval } from '../../catalog/evals/lib/draft.mjs';
import { writeFiles } from './teamrepo.mjs';
import { tempDir } from './tmpdir.mjs';

export const ITEM = { kind: 'skill', id: 'notas', paths: ['.claude/skills/notas/SKILL.md'] };
export const EXP = ['Cita la fuente', 'No inventa'];
export const runId = (n) => `20261201-1200${String(n).padStart(2, '0')}-abcdef`;
export const fileOf = (name, folder = ITEM.id) => `evals/${folder}/${name}.eval.yaml`;

const BASE = { prompt: 'Prepara el resumen', expected: 'Una lista', expectations: EXP, files: {}, checks: [] };
export const docOf = (name, split, extra = {}, item = ITEM) => evalFromCase(item, { ...BASE, name, ...(split && { split }), ...extra });
export const yaml = (...args) => serializeEval(docOf(...args));

export async function setsProject(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-sets-');
  await writeFiles(root, {
    '.chalc.json': '{"target":"claude"}', '.chalc/gate.json': '{"language":"es"}',
    '.claude/skills/notas/SKILL.md': '---\nname: notas\ndescription: x\n---\nx\n', ...files
  });
  return root;
}

/** Escribe la corrida `n` del elemento; `minute` es cuándo terminó. */
export async function putRun(root, n, extra = {}, { minute = n, name = runId(n) } = {}) {
  const run = {
    id: runId(n), status: 'done', target: { kind: ITEM.kind, id: ITEM.id }, evalFile: fileOf('mejora'), assistant: 'claude',
    finishedAt: new Date(Date.UTC(2026, 11, 1, 12, minute)).toISOString(), trials: [{ outcome: 'fail' }], ...extra
  };
  await writeFiles(root, { [`.chalc/evals-out/runs/${name}.json`]: JSON.stringify(run) });
  return run.id;
}

/** Un asistente falso: `reply` es el cuerpo de una función que recibe el prompt y devuelve la línea JSON que imprime. */
export async function fakeAssistant(t, reply) {
  const dir = await tempDir(t, 'chalc-044-sets-tool-');
  const script = join(dir, 'fake.cjs');
  await writeFile(script, `
    const fs = require('node:fs');
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { input += d; });
    process.stdin.on('end', () => {
      fs.appendFileSync(${JSON.stringify(join(dir, 'prompts.txt'))}, input + '\\n=====\\n');
      console.log(JSON.stringify(((input) => { ${reply} })(input)));
    });
  `);
  const assistant = { ...assistantFor('claude'), bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
  const prompts = async () => (existsSync(join(dir, 'prompts.txt')) ? (await readFile(join(dir, 'prompts.txt'), 'utf8')).split('\n=====\n').filter(Boolean) : []);
  return { assistant, prompts };
}

export async function cli(root, assistant, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, assistant, write: (s) => lines.push(s) });
  return { code, lines, text: lines.join('\n') };
}
