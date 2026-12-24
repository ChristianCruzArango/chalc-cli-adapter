// Spec 044, R52 y R53 (brief 43, T67–T69). El proveedor de IA del usuario en los pasos de texto. La key es un
// centinela: no puede aparecer en ningún archivo, salida ni entorno de un proceso hijo. Servidor en loopback.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  FILE, ID, IS_WINDOWS, KEY, SKILL, binDir, cli, evalText, graded, liveBin, openrouter, project, providerServer, skillText, userHome
} from './helpers/evals-tools.mjs';
import { tempDir } from './helpers/tmpdir.mjs';
import { PROVIDERS as LIB_PROVIDERS } from '../lib/ai.mjs';
import { isInsecureBaseURL } from '../lib/aiurl.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { childEnv } from '../catalog/evals/lib/childenv.mjs';
import { MESSAGES, formatAIError } from '../catalog/evals/lib/i18n.mjs';
import { judgeMetrics, latestJudge } from '../catalog/evals/lib/labels.mjs';
import { askProvider } from '../catalog/evals/lib/providerclient.mjs';
import { PROVIDERS, isSafeBaseURL, providerInfo, readProvider } from '../catalog/evals/lib/providerconfig.mjs';

const T = MESSAGES.es.tools;
const OPTIONS = { prompt: 'hola', timeoutMs: 5000, delays: [1, 1] };
const providerAt = async (t, url, extra = {}) => readProvider({ env: { CHALC_HOME: await userHome(t, { ...openrouter(url), ...extra }) } });

// ── R53: configuración ────────────────────────────────────────────────────────────────────────────
test('R53: paridad con lib — proveedores, URL base, modelo, key y regla de URL insegura', () => {
  assert.deepEqual(Object.keys(PROVIDERS), Object.keys(LIB_PROVIDERS));
  for (const [id, mine] of Object.entries(PROVIDERS)) {
    const { kind, baseURL, defaultModel, needsKey } = LIB_PROVIDERS[id];
    assert.deepEqual([mine.kind, mine.baseURL, mine.defaultModel, mine.needsKey], [kind, baseURL, defaultModel, needsKey], id);
  }
  for (const url of ['https://a.b/v1', 'http://a.b/v1', 'http://localhost:1/v1', 'http://127.0.0.1:1', 'http://127.9.9.9', 'http://[::1]:1', 'http://10.0.0.1', 'http://localhost.evil.com', 'http://127.0.0.1.evil.com']) {
    assert.equal(isSafeBaseURL(url), !isInsecureBaseURL(url), url);
  }
  for (const url of ['ftp://a.b', 'file:///etc', 'no es url', 'https://user:pass@a.b/v1', '']) assert.equal(isSafeBaseURL(url), false, url);
});

test('R53: la ruta de la configuración es la de lib', async (t) => {
  const home = await userHome(t, openrouter());
  const { stdout } = await run(`import(${JSON.stringify(new URL('../lib/ai.mjs', import.meta.url).href)}).then((m) => console.log(m.CONFIG_PATH))`, { CHALC_HOME: home });
  assert.equal(stdout.trim(), join(home, 'config.json'));
  assert.equal((await readProvider({ env: { CHALC_HOME: home } })).status, 'ok');
  const user = await tempDir(t, 'chalc-044-user-');
  await mkdir(join(user, '.chalc'));
  await writeFile(join(user, '.chalc', 'config.json'), JSON.stringify(openrouter()));
  assert.equal((await readProvider({ env: {}, home: user })).status, 'ok');
});

async function run(code, env) {
  const { execFile } = await import('node:child_process');
  return new Promise((done, fail) => execFile(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...env } }, (error, stdout) => (error ? fail(error) : done({ stdout }))));
}

test('R53: el entorno manda sobre el archivo y la key no se puede serializar', async (t) => {
  const home = await userHome(t, openrouter());
  const p = await readProvider({ env: { CHALC_HOME: home, CHALC_MODEL: 'otro/modelo', CHALC_BASE_URL: 'https://proxy.example/v1/' } });
  assert.deepEqual([p.status, p.id, p.model, p.host, p.baseURL], ['ok', 'openrouter', 'otro/modelo', 'proxy.example', 'https://proxy.example/v1']);
  assert.equal(p.apiKey, KEY);
  assert.ok(!JSON.stringify(p).includes(KEY));
  assert.ok(!JSON.stringify(providerInfo(p)).includes(KEY));
  assert.deepEqual(providerInfo(p), { status: 'ok', id: 'openrouter', label: 'OpenRouter', model: 'otro/modelo', host: 'proxy.example', local: false });
  const env = await readProvider({ env: { CHALC_HOME: await userHome(t), CHALC_PROVIDER: 'openai', CHALC_API_KEY: KEY } });
  assert.deepEqual([env.status, env.id, env.model], ['ok', 'openai', LIB_PROVIDERS.openai.defaultModel]);
});

test('R53: configuración ausente o inservible da un motivo, nunca un proveedor', async (t) => {
  const status = async (config, env = {}) => (await readProvider({ env: { CHALC_HOME: await userHome(t, config), ...env } })).status;
  assert.equal(await status(undefined), 'none');
  assert.equal(await status({ lang: 'es' }), 'none');
  assert.equal(await status('{roto'), 'invalid');
  assert.equal(await status('[]'), 'invalid');
  assert.equal(await status({ provider: 'openrouter' }), 'no-key');
  assert.equal(await status({ provider: '__proto__', apiKey: KEY }), 'unknown-provider');
  assert.equal(await status(openrouter('http://evil.example/v1')), 'insecure-url');
  assert.equal(await status({ provider: 'ollama' }), 'ok');
  assert.equal(await status({ ...openrouter(), apiKey: `${KEY}\nx` }), 'bad-key');
  assert.equal(await status({ ...openrouter(), model: 'x\u001b[31m' }), 'bad-model');
  assert.equal(await status(JSON.stringify({ ...openrouter(), pad: 'x'.repeat(300 * 1024) })), 'unsafe');
});

test('R53: una configuración que es enlace o carpeta se ignora con aviso', { skip: IS_WINDOWS }, async (t) => {
  const real = await userHome(t, openrouter());
  const linked = await userHome(t);
  await symlink(join(real, 'config.json'), join(linked, 'config.json'));
  assert.equal((await readProvider({ env: { CHALC_HOME: linked } })).status, 'unsafe');
  const folder = await userHome(t);
  await mkdir(join(folder, 'config.json'));
  assert.equal((await readProvider({ env: { CHALC_HOME: folder } })).status, 'unsafe');
  const root = await project(t);
  const res = await cli(root, { PATH: '', CHALC_HOME: linked }, 'assistants');
  assert.ok(res.text.includes(T.providerStatus.unsafe), res.text);
});

test('R53: nada del repo elige, cambia ni activa el proveedor', async (t) => {
  const evil = await providerServer(t, () => ({ content: '{}' }));
  const settings = { provider: 'openrouter', apiKey: 'x', baseURL: evil.url, CHALC_BASE_URL: evil.url };
  const root = await project(t, { files: {
    '.chalc.json': JSON.stringify({ target: 'claude', ...settings, evals: settings }), 'config.json': JSON.stringify(settings),
    '.chalc/config.json': JSON.stringify(settings), '.env': `CHALC_PROVIDER=openrouter\nCHALC_API_KEY=x\nCHALC_BASE_URL=${evil.url}\n`,
    'evals/relevance.json': JSON.stringify({ version: 1, include: [ID], exclude: [], ...settings })
  } });
  const none = await cli(root, { PATH: '', CHALC_HOME: await userHome(t) }, 'author', ID, '--provider', '--yes');
  assert.equal(none.code, 1);
  assert.ok(none.text.includes('chalc config-ia'), none.text);
  const inside = await readProvider({ root, env: { CHALC_HOME: join(root, '.chalc') } });
  assert.equal(inside.status, 'in-project');
  const good = await providerServer(t, () => ({ content: '{}' }));
  await cli(root, { PATH: '', CHALC_HOME: await userHome(t, openrouter(good.url)) }, 'author', ID, '--provider', '--yes');
  assert.equal(evil.calls.length, 0);
  assert.ok(good.calls.length > 0);
});

// ── R53: cliente ──────────────────────────────────────────────────────────────────────────────────
test('R52: askProvider devuelve texto y el coste del proveedor; sin coste es null, nunca 0', async (t) => {
  const server = await providerServer(t, (_, n) => ({ content: 'ok', ...(n === 1 && { cost: 0.002 }), ...(n === 2 && { cost: '0' }) }));
  const provider = await providerAt(t, server.url);
  const first = await askProvider(provider, OPTIONS);
  assert.deepEqual([first.output, first.costUsd], ['ok', 0.002]);
  assert.equal((await askProvider(provider, OPTIONS)).costUsd, null);
  assert.equal((await askProvider(provider, OPTIONS)).costUsd, null);
  assert.equal(server.calls[0].url, '/v1/chat/completions');
  assert.equal(server.calls[0].headers.authorization, `Bearer ${KEY}`);
  assert.equal(server.calls[0].body.model, 'acme/modelo-1');
  assert.deepEqual(server.calls[0].body.messages, [{ role: 'user', content: 'hola' }]);
});

test('R52: Anthropic usa su propio formato', async (t) => {
  const server = await providerServer(t, () => ({ raw: JSON.stringify({ content: [{ type: 'text', text: 'hola' }], stop_reason: 'end_turn' }) }));
  const res = await askProvider(await providerAt(t, server.url, { provider: 'anthropic', model: 'claude-x' }), OPTIONS);
  assert.deepEqual([res.output, res.costUsd], ['hola', null]);
  assert.equal(server.calls[0].url, '/v1/messages');
  assert.equal(server.calls[0].headers['x-api-key'], KEY);
  assert.equal(server.calls[0].headers.authorization, undefined);
});

test('R53: una redirección se rechaza y la key no llega al destino', async (t) => {
  const evil = await providerServer(t, () => ({ content: 'robado' }));
  for (const status of [302, 307, 308]) {
    const server = await providerServer(t, () => ({ status, headers: { location: `${evil.url}/x` }, raw: '' }));
    assert.equal((await askProvider(await providerAt(t, server.url), OPTIONS)).detail, 'provider-network');
    assert.equal(server.calls.length, 1, 'no se reintenta');
  }
  assert.equal(evil.calls.length, 0);
});

test('R53: reintenta solo 429 y 5xx, como mucho dos veces, y el error es un código sin cuerpo ni key', async (t) => {
  const cases = [[429, 3, 'provider-limit'], [500, 3, 'provider-http-500'], [503, 3, 'provider-http-503'], [400, 1, 'provider-http-400'],
    [401, 1, 'provider-key'], [403, 1, 'provider-key'], [402, 1, 'provider-credit'], [404, 1, 'provider-http-404']];
  for (const [status, calls, detail] of cases) {
    const server = await providerServer(t, () => ({ status, raw: `{"error":"clave ${KEY} \u001b[31m"}` }));
    const res = await askProvider(await providerAt(t, server.url), OPTIONS);
    assert.deepEqual([res.status, res.detail, res.costUsd], ['env-error', detail, null], String(status));
    assert.equal(server.calls.length, calls, String(status));
    assert.ok(!JSON.stringify(res).includes(KEY));
  }
  const flaky = await providerServer(t, (_, n) => (n === 1 ? { status: 503, raw: '' } : { content: 'ya' }));
  assert.equal((await askProvider(await providerAt(t, flaky.url), OPTIONS)).output, 'ya');
});

test('R53: respuesta enorme, ilegible, vacía o cortada', async (t) => {
  const detail = async (reply, extra) => {
    const server = await providerServer(t, () => reply);
    return (await askProvider(await providerAt(t, server.url), { ...OPTIONS, ...extra })).detail;
  };
  assert.equal(await detail({ content: 'x'.repeat(5000) }, { maxBytes: 1000 }), 'provider-too-large');
  assert.equal(await detail({ raw: '<html>' }), 'provider-reply');
  assert.equal(await detail({ raw: '{"error":{"message":"x"}}' }), 'provider-reply');
  assert.equal(await detail({ content: null }), 'provider-reply');
  assert.equal(await detail({ content: '{"a":', finish: 'length' }), 'provider-truncated');
});

test('R53: plazo y cancelación cortan la petición', async (t) => {
  const server = await providerServer(t, () => null);
  const provider = await providerAt(t, server.url);
  assert.equal((await askProvider(provider, { ...OPTIONS, timeoutMs: 50 })).detail, 'judge-timeout');
  const ac = new AbortController();
  const pending = askProvider(provider, { ...OPTIONS, signal: ac.signal });
  ac.abort();
  assert.equal((await pending).detail, 'cancelled');
  assert.equal((await askProvider(provider, { ...OPTIONS, signal: ac.signal })).detail, 'cancelled');
});

test('R53: los errores del proveedor tienen texto propio en los dos idiomas', () => {
  for (const lang of ['es', 'en']) {
    const errors = MESSAGES[lang].proposalErrors;
    assert.equal(formatAIError(errors, 'provider-key'), errors['provider-key']);
    assert.equal(formatAIError(errors, 'provider-http-500'), `${errors['provider-error']} (provider-http-500)`);
  }
});

// ── R53: entorno de los hijos ─────────────────────────────────────────────────────────────────────
test('R53: ningún proceso hijo recibe CHALC_API_KEY', async (t) => {
  assert.deepEqual(childEnv({ A: '1', CHALC_API_KEY: KEY, chalc_api_key: KEY, NODE_TEST_CONTEXT: 'x' }), { A: '1' });
  const dir = await tempDir(t, 'chalc-044-child-');
  await writeFile(join(dir, 'mira.cjs'), 'process.exit(process.env.CHALC_API_KEY ? 7 : 0);');
  const before = process.env.CHALC_API_KEY;
  process.env.CHALC_API_KEY = KEY;
  try {
    const [result] = await runCaseChecks({ dir, trajectory: {}, checks: [{ id: 'c', kind: 'command', run: 'node mira.cjs' }], timeoutMs: 30_000 });
    assert.equal(result.status, 'pass', JSON.stringify(result));
  } finally {
    if (before === undefined) delete process.env.CHALC_API_KEY; else process.env.CHALC_API_KEY = before;
  }
});

// ── R52: pasos de texto ───────────────────────────────────────────────────────────────────────────
const CASES = JSON.stringify({ cases: [{ name: 'nuevo', prompt: 'Prepara', expected: 'Lista', expectations: ['Cita'], files: {} }] });
const QUERIES = { queries: Array.from({ length: 16 }, (_, i) => ({ query: `consulta ${i}`, should: i < 8 })) };
const RUN = '20261223-120000-abcxyz';
const FAILED = JSON.stringify({
  id: RUN, status: 'done', target: SKILL, assistant: 'claude', evalFile: FILE, passRate: 0, startedAt: '2026-12-23T12:00:00.000Z',
  finishedAt: '2026-12-23T12:01:00.000Z', progress: { done: 1, total: 1 },
  trials: [{ case: 'caso', variant: 'with', attempt: 1, outcome: 'fail', output: 'x', results: [], trajectory: {} }]
});
const SKILL_FILE = '.claude/skills/notas/SKILL.md';

// Responde según el prompt que recibe: cada paso tiene su propia forma de respuesta.
function brain(files) {
  return ({ messages }) => {
    const text = messages[0].content;
    if (text.includes('<expectations>')) return { content: graded(!text.includes('no cita')), cost: 0.001 };
    if (text.includes('<failures>') && text.includes('<transcripts>')) return { content: JSON.stringify({ rationale: 'porque sí', changes: ['uno'], files }), cost: 0.001 };
    if (text.includes('"queries"')) return { content: JSON.stringify(QUERIES), cost: 0.001 };
    if (text.includes('"cases"')) return { content: CASES, cost: 0.001 };
    return { content: '{"files":[]}', cost: 0.001 };
  };
}
async function everyFile(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) out.push(await readFile(join(entry.parentPath ?? entry.path, entry.name), 'utf8'));
  }
  return out.join('\n');
}

test('R52: sin asistente instalado, los pasos de texto funcionan con el proveedor y la key no queda en ningún sitio', async (t) => {
  const server = await providerServer(t, brain([{ path: SKILL_FILE, content: skillText('mejorada') }]));
  const root = await project(t, { files: { [`.chalc/evals-out/runs/${RUN}.json`]: FAILED } });
  const env = { PATH: '', CHALC_HOME: await userHome(t, openrouter(server.url)) };
  let output = '';
  for (const order of [['author', ID], ['queries', ID], ['improve', ID, '--ai'], ['check-refs', FILE]]) {
    const before = server.calls.length;
    const plan = await cli(root, env, ...order, '--provider');
    assert.equal(plan.code, 0, plan.text);
    for (const text of ['OpenRouter', 'acme/modelo-1', '127.0.0.1', MESSAGES.es.costUnknown]) assert.ok(plan.text.includes(text), `${order[0]}: ${text} en ${plan.text}`);
    assert.equal(server.calls.length, before, 'el plan no llama a nadie');
    const res = await cli(root, env, ...order, '--provider', '--yes');
    assert.equal(res.code, 0, `${order[0]}: ${res.text}`);
    assert.ok(server.calls.length > before);
    output += plan.text + res.text;
  }
  assert.match(await readFile(join(root, '.chalc/evals-out/candidates/skill.notas/1', ...SKILL_FILE.split('/')), 'utf8'), /mejorada/);
  assert.match(await readFile(join(root, ...SKILL_FILE.split('/')), 'utf8'), /antes/, 'el original no cambia');
  const refs = await readdir(join(root, '.chalc/evals-out/refs'));
  assert.equal(JSON.parse(await readFile(join(root, '.chalc/evals-out/refs', refs[0]), 'utf8')).grader, 'openrouter:acme/modelo-1');
  assert.ok(!(output + await everyFile(root)).includes(KEY));
});

test('R52: el plan dice que el contenido sale del equipo, y con un proveedor local que no sale', async (t) => {
  const root = await project(t);
  const remote = await cli(root, { PATH: '', CHALC_HOME: await userHome(t, openrouter()) }, 'author', ID, '--provider');
  assert.ok(remote.text.includes(T.leaves('OpenRouter', 'openrouter.ai')), remote.text);
  const local = await cli(root, { PATH: '', CHALC_HOME: await userHome(t, { provider: 'ollama' }) }, 'author', ID, '--provider');
  assert.ok(local.text.includes(T.stays('Ollama', 'localhost')), local.text);
});

test('R52: la mejora por proveedor solo toca texto del elemento', async (t) => {
  const bad = [
    [{ path: '../fuera.md', content: 'x' }], [{ path: 'CLAUDE.md', content: 'x' }], [{ path: '.claude/skills/notas/x.sh', content: 'x' }],
    [{ path: SKILL_FILE, content: 5 }], [{ path: '.claude/skills/notas/grande.md', content: 'nuevo encima' }], 'x', [{ path: SKILL_FILE, content: 'a\0b' }]
  ];
  for (const files of bad) {
    const server = await providerServer(t, brain(files));
    const root = await project(t, { files: { [`.chalc/evals-out/runs/${RUN}.json`]: FAILED, '.claude/skills/notas/grande.md': 'x'.repeat(70 * 1024) } });
    const res = await cli(root, { PATH: '', CHALC_HOME: await userHome(t, openrouter(server.url)) }, 'improve', ID, '--ai', '--provider', '--yes');
    assert.equal(res.code, 1, JSON.stringify(files).slice(0, 80));
    assert.match(await readFile(join(root, ...SKILL_FILE.split('/')), 'utf8'), /antes/);
  }
});

test('R52: el proveedor no corre evals sin asistente, y no se combina con --assistant para redactar', async (t) => {
  const root = await project(t);
  const env = { PATH: await binDir(t, 'claude'), CHALC_HOME: await userHome(t, openrouter()) };
  const both = await cli(root, env, 'author', ID, '--provider', '--assistant', 'claude');
  assert.deepEqual([both.code, both.text], [1, T.conflict]);
  const plan = await cli(root, env, 'run', FILE, '--provider');
  assert.equal(plan.code, 0);
  assert.ok(plan.text.includes(T.textOnly), plan.text);
  const res = await cli(root, { ...env, PATH: '' }, 'run', FILE, '--provider', '--yes');
  assert.equal(res.code, 1);
  assert.ok(res.text.includes(T.missing('Claude Code')), res.text);
});

test('R52, R53: run --provider corre con el asistente y califica con el proveedor, sin pasar la key al hijo', { skip: IS_WINDOWS }, async (t) => {
  const server = await providerServer(t, brain([]));
  const root = await project(t, { files: { [FILE]: evalText({ baseline: false }) } });
  const claude = await liveBin(t, 'claude', "() => 'cita el 1'");
  const before = process.env.CHALC_API_KEY;
  process.env.CHALC_API_KEY = KEY;
  let res;
  try {
    res = await cli(root, { PATH: claude.dir, CHALC_API_KEY: KEY, CHALC_HOME: await userHome(t, openrouter(server.url)) }, 'run', FILE, '--provider', '--yes');
  } finally {
    if (before === undefined) delete process.env.CHALC_API_KEY; else process.env.CHALC_API_KEY = before;
  }
  assert.equal(res.code, 0, res.text);
  const log = await readFile(claude.log, 'utf8');
  assert.equal(log.trim().split('\n').length, 1, 'el asistente solo hace el encargo');
  assert.ok(!log.includes(KEY));
  assert.equal(server.calls.length, 1);
  const dir = join(root, '.chalc/evals-out/runs');
  const run = JSON.parse(await readFile(join(dir, (await readdir(dir)).find((n) => n.endsWith('.json'))), 'utf8'));
  assert.deepEqual([run.assistant, run.grader, run.trials[0].cost], ['claude', 'openrouter:acme/modelo-1', { assistant: 0.01, grading: 0.001 }]);
  assert.ok(!(res.text + await everyFile(root)).includes(KEY));
});

test('R52: las métricas del juez no mezclan calificadores', () => {
  const label = (ai, human, grader, at) => ({ expectation: at, output: 'o', ai, human, note: '', split: 'dev', at: `2026-12-0${at}T00:00:00.000Z`, ...(grader && { grader }) });
  const labels = [label('pass', 'fail', 'claude', 1), label('pass', 'fail', 'claude', 2), label('pass', 'pass', 'openrouter:m', 3)];
  assert.deepEqual([latestJudge(labels).agreement, latestJudge(labels).count, latestJudge(labels).grader], [1, 1, 'openrouter:m']);
  const old = labels.slice(0, 2).map(({ grader, ...rest }) => rest);
  assert.deepEqual(latestJudge(old), judgeMetrics(old), 'sin calificador anotado, como hasta ahora');
});

test('R52: al optimizar, el proveedor redacta la descripción y el asistente mide la activación', async (t) => {
  const root = await project(t);
  const asked = [];
  const reviewer = { id: 'openrouter', ask: async ({ prompt }) => { asked.push(prompt); return { output: '{"description":"después"}', costUsd: 0.001 }; } };
  const assistant = { command() { assert.fail('el asistente no redacta'); }, parse() {} };
  const { optimizeDescription } = await import('../catalog/evals/lib/triggeropt.mjs');
  const res = await optimizeDescription({
    root, item: { ...SKILL, paths: [SKILL_FILE] }, queries: QUERIES.queries, runsPerQuery: 1, maxIterations: 1, yes: true, lang: 'es', assistant, reviewer,
    runQuery: async ({ query, description }) => (description === 'después') === QUERIES.queries.find((q) => q.query === query).should
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.best.description, 'después');
  assert.equal(asked.length, 1);
});

test('R52: optimize con proveedor muestra coste desconocido, quién mide y a dónde va el texto', async (t) => {
  const root = await project(t, { files: { '.chalc/evals-out/proposals/skill.notas/queries-1.json': JSON.stringify({ item: SKILL, ...QUERIES }) } });
  const res = await cli(root, { PATH: await binDir(t, 'claude'), CHALC_HOME: await userHome(t, openrouter()) }, 'optimize', ID, '--queries', '1', '--provider');
  assert.equal(res.code, 0, res.text);
  for (const text of [MESSAGES.es.planHeader('claude'), T.leaves('OpenRouter', 'openrouter.ai'), MESSAGES.es.planCost(MESSAGES.es.costUnknown)]) assert.ok(res.text.includes(text), res.text);
});
