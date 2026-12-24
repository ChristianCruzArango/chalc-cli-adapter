// Spec 044, R50–R53. Asistentes falsos en un PATH temporal y un proveedor http en loopback. Sin red ni IA.
import { once } from 'node:events';
import { chmod, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { main } from '../../catalog/evals/evals.mjs';
import { evalFromCase } from '../../catalog/evals/lib/author.mjs';
import { serializeEval } from '../../catalog/evals/lib/draft.mjs';
import { handleEvalsPost } from '../../catalog/live/lib/evalsactions.mjs';
import { writeFiles } from './teamrepo.mjs';
import { tempDir } from './tmpdir.mjs';

export const IS_WINDOWS = process.platform === 'win32';
export const KEY = 'sk-or-centinela-044-no-debe-salir';
export const SKILL = { kind: 'skill', id: 'notas' };
export const ID = 'skill:notas';
export const FILE = 'evals/notas/caso.eval.yaml';
export const EXPECTATION = 'Cita el número';
export const CASE = {
  name: 'caso', prompt: 'Prepara el resumen', expected: 'Lista', expectations: [EXPECTATION], files: {},
  reference: { good: 'cita el 1', bad: 'no cita' }
};
export const evalText = (extra = {}) => serializeEval({ ...evalFromCase(SKILL, CASE), ...extra });
export const skillText = (description = 'antes') => `---\nname: notas\ndescription: ${description}\n---\nCuerpo\n`;

export async function project(t, { target = 'claude', files = {}, dir = '.claude/skills' } = {}) {
  const root = await tempDir(t, 'chalc-044-tools-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target }), '.chalc/gate.json': '{"language":"es"}',
    [`${dir}/notas/SKILL.md`]: skillText(), [FILE]: evalText(), ...files
  });
  return root;
}

/** Una carpeta con binarios que nadie ejecuta: basta con que existan. */
export async function binDir(t, ...names) {
  const dir = await tempDir(t, 'chalc-044-bin-');
  for (const name of names) {
    const file = join(dir, IS_WINDOWS ? `${name}.exe` : name);
    await writeFile(file, '');
    await chmod(file, 0o755);
  }
  return dir;
}

/** Asistente falso ejecutable (POSIX). Deja constancia de su entorno y responde según `answer(input)`. */
export async function liveBin(t, name, answer) {
  const dir = await tempDir(t, 'chalc-044-live-bin-');
  const log = join(dir, 'calls.jsonl');
  const script = `#!${process.execPath}
const fs = require('node:fs');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ input, args: process.argv.slice(2), env: process.env, cwd: process.cwd() }) + '\\n');
  const result = (${answer})(input);
  if (${JSON.stringify(name)} === 'codex') console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: result } }));
  else console.log(JSON.stringify({ type: 'result', result, total_cost_usd: 0.01 }));
});
`;
  await writeFile(join(dir, name), script);
  await chmod(join(dir, name), 0o755);
  return { dir, log };
}

/** Lo que responde un calificador o juez: todo cumple. */
export const graded = (passed = true) => JSON.stringify({ results: [{ text: EXPECTATION, passed, evidence: 'cita' }], critique: [] });

/** Proveedor compatible con OpenAI en loopback. `reply(body, n)` → `{ status, headers, raw, content, cost }`. */
export async function providerServer(t, reply) {
  const calls = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    calls.push({ url: req.url, headers: req.headers, body });
    const r = reply(body, calls.length);
    if (r === null) return;   // no contesta nunca
    res.writeHead(r.status ?? 200, { 'content-type': 'application/json', ...r.headers });
    res.end(r.raw ?? JSON.stringify({
      choices: [{ message: { content: r.content }, finish_reason: r.finish ?? 'stop' }],
      ...(r.cost !== undefined && { usage: { cost: r.cost } })
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise((done) => server.close(done)); });
  return { calls, url: `http://127.0.0.1:${server.address().port}/v1` };
}

/** CHALC_HOME temporal con la configuración del usuario. Nunca se usa la real. */
export async function userHome(t, config) {
  const home = await tempDir(t, 'chalc-044-home-');
  if (config !== undefined) await writeFile(join(home, 'config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  return home;
}
export const openrouter = (baseURL) => ({ provider: 'openrouter', apiKey: KEY, model: 'acme/modelo-1', ...(baseURL && { baseURL }) });

export async function cli(root, env, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, env, write: (s) => lines.push(s) });
  return { code, text: lines.join('\n') };
}

export function board(root, env) {
  const token = 'abc123ef'.repeat(8);
  const spawned = [];
  const post = (action, data = {}) => {
    const req = Readable.from([Buffer.from(JSON.stringify(data))]);
    req.headers = { 'content-type': 'application/json', host: 'localhost:1024', origin: 'http://localhost:1024', 'x-chalc-token': token };
    return handleEvalsPost(req, action, { root, port: 1024, token, lang: async () => 'es', env, spawnRun: (args) => { spawned.push(args); } });
  };
  return { post, spawned };
}
