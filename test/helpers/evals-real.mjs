// Spec 044, R37–R39. Proyecto y transporte locales sin procesos de IA ni puertos de red.
import assert from 'node:assert/strict';
import { join, posix } from 'node:path';
import { Readable } from 'node:stream';
import { main } from '../../catalog/evals/evals.mjs';
import { assistantFor } from '../../catalog/evals/lib/assistants/index.mjs';
import { handleEvalsPost } from '../../catalog/live/lib/evalsactions.mjs';
import { tempDir } from './tmpdir.mjs';
import { writeFiles } from './teamrepo.mjs';

export const item = { kind: 'skill', id: 'validar-informe' };
export const file = posix.join('evals', item.id, 'caso.eval.json');
export const folder = posix.join('.agents', 'skills', item.id);
export const path = posix.join(folder, 'scripts', 'medir_replica.py');
export const order = 'python3 -I ' + path + ' *';
export const expectations = ['Mide', 'Cita', 'Pide veredicto'];
export const value = { name: 'Prueba', type: 'capability', target: 'skill:' + item.id, baseline: true,
  cases: [{ name: 'caso', prompt: 'Revisa', expectations, checks: [{ kind: 'judge', scoring: 'binary', id: 'j' }] }] };

export async function project(t, doc = value, lang = 'es', target = 'claude') {
  const root = await tempDir(t);
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target }), '.chalc/gate.json': JSON.stringify({ language: lang }),
    [posix.join(folder, 'SKILL.md')]: order, [path]: '# medir', [file]: JSON.stringify(doc)
  });
  return root;
}

export async function cli(root, assistant, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, assistant, write: s => lines.push(s) });
  return { code, text: lines.join('\n') };
}

export function post(root, action = 'plan', body = { file }) {
  const token = 'abc123ef'.repeat(8);
  const req = Readable.from([Buffer.from(JSON.stringify(body))]);
  req.headers = { host: '127.0.0.1:4321', origin: 'http://127.0.0.1:4321', 'x-chalc-token': token, 'content-type': 'application/json' };
  return handleEvalsPost(req, action, { root, port: 4321, token, lang: () => 'es', spawnRun: assert.fail });
}

// Un proceso por llamada. La respuesta diferencia las copias por la presencia del script.
export async function fake(t, costs = [1, 0.25, 0.5]) {
  const dir = await tempDir(t);
  await writeFiles(dir, { 'fake.cjs': `
    const fs = require('node:fs');
    const path = require('node:path');
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => {
      const withSkill = fs.existsSync(path.join(process.cwd(), ...${JSON.stringify(path.split('/'))}));
      const main = input === 'Revisa';
      const grade = input.includes('<expectations>');
      const results = ${JSON.stringify(expectations)}.map((text, i) => ({
        text, evidence: 'dato', passed: i < (input.includes('con-script') ? 2 : 1)
      }));
      const result = main ? (withSkill ? 'con-script' : 'base') :
        JSON.stringify(grade ? { results } : { reasoning: 'ok', verdict: 'pass' });
      console.log(JSON.stringify({ type: 'result', result, total_cost_usd: ${JSON.stringify(costs)}[main ? 0 : grade ? 2 : 1] }));
    });
  ` });
  const claude = assistantFor('claude');
  const calls = [];
  return { ...claude, calls, command(options) {
    calls.push(claude.command(options).args);
    return { file: process.execPath, args: [join(dir, 'fake.cjs')], stdin: options.prompt };
  } };
}
