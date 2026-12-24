// Spec 044, R47 (brief 42, T59–T60). Importar episodios de las sesiones reales de Claude y de Codex: lectura en
// flujo, episodios, etiqueta sugerida, filtro de secretos, partición por fecha y aceptación. Los registros son
// sintéticos y viven en un HOME temporal; nunca se lee la carpeta real del asistente ni se lanza IA.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { readEvalFile } from '../catalog/evals/lib/evalfile.mjs';
import { textOf } from '../catalog/evals/lib/i18n.mjs';
import { acceptEpisode, importStatus, loadBatch } from '../catalog/evals/lib/importstore.mjs';
import { examplesFor, readLabels } from '../catalog/evals/lib/labels.mjs';
import { suggestLabel } from '../catalog/evals/lib/reactions.mjs';
import { createRedactor, envSecrets } from '../catalog/evals/lib/redact.mjs';
import { claudeFolderName } from '../catalog/evals/lib/sessionfiles.mjs';
import { importSessions, suggestSplits } from '../catalog/evals/lib/sessionimport.mjs';
import { readLines } from '../catalog/evals/lib/sessionlines.mjs';

const AGENT = { kind: 'agent', id: 'revisor' };
const SKILL = { kind: 'skill', id: 'release-notes' };
const HIDDEN = '[oculto]';
const at = (minute) => new Date(Date.UTC(2026, 10, 1, 10, minute)).toISOString();

let serial = 0;
const row = (minute, type, message, extra = {}) => ({ type, uuid: `u-${serial += 1}`, timestamp: at(minute), isSidechain: false, message, ...extra });
const human = (minute, text, extra = {}) => row(minute, 'user', { role: 'user', content: text }, { origin: { kind: 'human' }, ...extra });
const says = (minute, text, extra) => row(minute, 'assistant', { role: 'assistant', content: [{ type: 'text', text }] }, extra);
const uses = (minute, name, input, id = `t-${serial += 1}`) => row(minute, 'assistant', { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] });
const result = (minute, id, text, extra = {}) => row(minute, 'user', { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] }, extra);
const jsonl = (rows) => rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';

async function project(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-import-');
  const home = await tempDir(t, 'chalc-044-home-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }), '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: notas\n---\nx\n',
    '.claude/agents/revisor.md': '---\nname: revisor\ndescription: revisa\n---\nx\n', ...files
  });
  const claude = async (name, rows) => {
    const file = join(home, '.claude', 'projects', claudeFolderName(root), name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof rows === 'string' ? rows : jsonl(rows));
    return file;
  };
  const codex = async (name, rows, cwd = root) => {
    const file = join(home, '.codex', 'sessions', '2026', '11', '01', name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, jsonl([{ timestamp: at(0), type: 'session_meta', payload: { id: 'x', cwd } }, ...rows]));
    return file;
  };
  const run = (options = {}) => importSessions({ root, home, item: AGENT, assistant: 'claude', ...options });
  return { root, home, claude, codex, run };
}

async function episodesOf(root, item, n = 1) {
  const batch = await loadBatch(root, item, n);
  assert.ok(batch, 'hay lote guardado');
  return batch.episodes;
}

// Todo lo que hay bajo una carpeta, con su tamaño y su fecha: para probar que no se escribió nada.
async function snapshot(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    const full = join(entry.parentPath ?? entry.path, entry.name);
    const info = await stat(full);
    found.push([full, info.size, info.mtimeMs]);
  }
  return found.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

test('R47: la carpeta de Claude cambia por guiones cada carácter que no es letra ni número', () => {
  assert.equal(claudeFolderName('/Users/ana/Mis_Repos/app.web'), '-Users-ana-Mis-Repos-app-web');
  assert.equal(claudeFolderName('C:\\Repos\\mi app'), 'C--Repos-mi-app');
});

test('R47: readLines entrega línea a línea, salta las que pasan del tope y respeta el plazo', async (t) => {
  const dir = await tempDir(t, 'chalc-044-lines-');
  const file = join(dir, 'a.jsonl');
  await writeFile(file, `uno\n${'x'.repeat(5000)}\ndós\n${'y'.repeat(100)}`);
  for (const chunkBytes of [1, 7, 65536]) {
    const seen = [];
    const stats = await readLines(file, (line) => seen.push(line), { maxLineBytes: 100, chunkBytes });
    assert.deepEqual(seen, ['uno', 'dós', 'y'.repeat(100)], `trozos de ${chunkBytes}`);
    assert.deepEqual([stats.lines, stats.skipped, stats.timedOut], [3, 1, false]);
  }
  const late = await readLines(file, () => assert.fail('no debe leer'), { deadline: 10, clock: () => 11 });
  assert.equal(late.timedOut, true);
  assert.equal(await readLines(dir, () => {}), null, 'una carpeta no se lee');
  assert.equal(await readLines(join(dir, 'falta'), () => {}), null);
});

test('R47: un episodio de agente une encargo, resultado y reacción siguiente', async (t) => {
  const { root, home, claude, run } = await project(t);
  await claude('a.jsonl', [
    human(1, 'Revisa el módulo'),
    uses(2, 'Task', { subagent_type: 'revisor', prompt: 'Revisa src/a.js y di si está bien' }, 'c1'),
    uses(2, 'Agent', { subagent_type: 'otro', prompt: 'nada que ver' }, 'c2'),
    result(3, 'c2', 'respuesta de otro'),
    result(4, 'c1', 'APROBADO sin cambios'),
    says(5, 'El revisor lo aprueba.'),
    human(6, 'No, eso no es así: falta la prueba'),
    uses(7, 'Agent', { subagent_type: 'revisor', prompt: 'Revisa otra vez' }, 'c3'),
    result(8, 'c3', 'RECHAZADO: falta la prueba'),
    human(9, 'perfecto, sigue'),
    uses(10, 'Agent', { subagent_type: 'revisor', prompt: 'Última' }, 'c4'),
    result(11, 'c4', 'APROBADO')
  ]);
  const before = await snapshot(home);
  const res = await run();
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual([res.n, res.total, res.negative, res.positive, res.unlabeled], [1, 3, 1, 1, 1]);
  const eps = await episodesOf(root, AGENT);
  assert.deepEqual(eps.map((e) => [e.prompt, e.output, e.reaction, e.suggested]), [
    ['Revisa src/a.js y di si está bien', 'APROBADO sin cambios', 'No, eso no es así: falta la prueba', 'fail'],
    ['Revisa otra vez', 'RECHAZADO: falta la prueba', 'perfecto, sigue', 'pass'],
    ['Última', 'APROBADO', null, null]
  ]);
  assert.deepEqual(eps.map((e) => e.split), ['train', 'dev', 'test'], 'lo antiguo a mejora, lo reciente a prueba');
  assert.deepEqual(await snapshot(home), before, 'nunca se escribe en la carpeta del asistente');
});

test('R47: el resultado de un agente en segundo plano llega después, por aviso o por entrega', async (t) => {
  const { root, claude, run } = await project(t);
  const launched = (agentId) => ({ toolUseResult: { isAsync: true, status: 'async_launched', agentId } });
  const notice = (id, task, body) => `<task-notification>\n<task-id>${task}</task-id>\n<tool-use-id>${id}</tool-use-id>\n<status>completed</status>\n<result>${body}</result>\n</task-notification>`;
  await claude('a.jsonl', [
    human(1, 'Lanza las revisiones'),
    uses(2, 'Agent', { subagent_type: 'revisor', prompt: 'Uno' }, 'c1'), result(2, 'c1', 'lanzado en segundo plano', launched('ag1')),
    uses(3, 'Agent', { subagent_type: 'revisor', prompt: 'Dos' }, 'c2'), result(3, 'c2', 'lanzado en segundo plano', launched('ag2')),
    human(4, notice('c1', 'ag1', 'informe uno'), { origin: { kind: 'task-notification' } }),
    { type: 'attachment', uuid: 'q1', timestamp: at(5), isSidechain: false, attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'x', origin: { kind: 'peer', senderTaskId: 'ag2', handback: true, handbackReportText: 'informe dos' } } },
    { type: 'attachment', uuid: 'q2', timestamp: at(5), isSidechain: false, attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: notice('c2', 'ag2', 'entregado'), origin: { kind: 'task-notification' } } },
    human(6, 'otra ronda del mismo agente', { isMeta: true, origin: { kind: 'peer', senderTaskId: 'ag2', handback: true, handbackReportText: 'segunda ronda' } }),
    { type: 'attachment', uuid: 'q3', timestamp: at(7), isSidechain: false, attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'gracias, correcto', origin: { kind: 'human' } } }
  ]);
  assert.equal((await run()).total, 2);
  assert.deepEqual((await episodesOf(root, AGENT)).map((e) => [e.prompt, e.output, e.reaction]), [
    ['Uno', 'informe uno', 'gracias, correcto'], ['Dos', 'informe dos', 'gracias, correcto']
  ]);
});

test('R47: un episodio de skill sale de la herramienta Skill o de leer su SKILL.md, y anota la activación', async (t) => {
  const { root, claude, run } = await project(t);
  await claude('a.jsonl', [
    human(1, 'Prepara las notas de la 2.1'), uses(2, 'Skill', { skill: 'release-notes' }), says(3, 'Voy a ello'), says(4, 'Notas 2.1 listas'),
    human(5, 'está mal, agrupa por tipo'), uses(6, 'Bash', { command: 'cat .claude/skills/release-notes/SKILL.md' }), says(7, 'Notas agrupadas'),
    human(8, '¿Qué hora es?'), says(9, 'Las diez'), says(9, 'ruido de un subagente', { isSidechain: true }),
    human(10, [{ type: 'text', text: '<system-reminder>interno</system-reminder>' }]),
    human(11, 'resumen de lo anterior', { isCompactSummary: true, origin: undefined }),
    human(12, 'Otra cosa'), uses(13, 'Read', { file_path: join(root, '.claude', 'skills', 'clean-code', 'SKILL.md') }), says(14, 'ok')
  ]);
  const res = await run({ item: SKILL });
  assert.equal(res.total, 2);
  const batch = await loadBatch(root, SKILL, 1);
  assert.deepEqual(batch.episodes.map((e) => [e.prompt, e.output, e.reaction, e.suggested, e.source]), [
    ['Prepara las notas de la 2.1', 'Notas 2.1 listas', 'está mal, agrupa por tipo', 'fail', 'skill'],
    ['está mal, agrupa por tipo', 'Notas agrupadas', '¿Qué hora es?', 'pass', 'read']
  ]);
  assert.deepEqual(batch.activation, {
    used: ['Prepara las notas de la 2.1', 'está mal, agrupa por tipo'], unused: ['¿Qué hora es?', 'Otra cosa']
  });
});

test('R47: las filas repetidas de una sesión reanudada, las líneas rotas y las gigantes no estorban', async (t) => {
  const { claude, run } = await project(t);
  const rows = [human(1, 'x'), uses(2, 'Task', { subagent_type: 'revisor', prompt: 'P' }, 'c1'), result(3, 'c1', 'R'), human(4, 'bien')];
  await claude('a.jsonl', rows);
  await claude('b.jsonl', [...rows, '{rota', 'null', '[]', '{"type":"user","message":null}', JSON.stringify(human(5, 'z'.repeat(1024 * 1024 + 10))),
    uses(6, 'Task', { subagent_type: 'revisor', prompt: 'Q' }, 'c2'), result(7, 'c2', 'S')]);
  const res = await run();
  assert.equal(res.total, 2, 'P una sola vez y Q');
  assert.equal(res.stats.skipped, 1);
  assert.equal(res.stats.files, 2);
});

test('R47: --since y --limit acotan; se conservan los episodios más recientes', async (t) => {
  const { root, claude, run } = await project(t);
  const rows = [];
  for (let i = 0; i < 6; i += 1) rows.push(uses(i * 3, 'Task', { subagent_type: 'revisor', prompt: `P${i}` }, `k${i}`), result(i * 3 + 1, `k${i}`, 'R'), human(i * 3 + 2, 'vale'));
  await claude('a.jsonl', rows);
  assert.equal((await run({ limit: 2 })).total, 2);
  assert.deepEqual((await episodesOf(root, AGENT)).map((e) => e.prompt), ['P4', 'P5']);
  assert.equal((await run({ since: at(9) })).total, 3);
  assert.deepEqual((await episodesOf(root, AGENT, 2)).map((e) => e.prompt), ['P3', 'P4', 'P5']);
  assert.deepEqual(await run({ since: '2027-01-01' }).then((r) => [r.ok, r.reason]), [false, 'no-episodes']);
});

test('R47: agotar el plazo guarda lo leído y lo dice', async (t) => {
  const { claude, run } = await project(t);
  await claude('a.jsonl', [uses(1, 'Task', { subagent_type: 'revisor', prompt: 'P' }, 'c1'), result(2, 'c1', 'R')]);
  const none = await run({ budgetMs: -1 });
  assert.deepEqual([none.ok, none.reason, none.stats.timedOut], [false, 'no-episodes', true]);
});

test('R47: Codex: solo sesiones cuyo cwd es el proyecto, con lectura del SKILL.md en shell o en un script', async (t) => {
  const { root, home, codex, run } = await project(t);
  const message = (minute, role, text) => ({ timestamp: at(minute), type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
  const call = (minute, payload) => ({ timestamp: at(minute), type: 'response_item', payload });
  const skill = '.chalc/skills/release-notes/SKILL.md';
  await codex('rollout-1.jsonl', [
    message(1, 'user', '# AGENTS.md instructions\nreglas'), message(1, 'user', '<environment_context>x</environment_context>'),
    message(2, 'user', 'Notas de la 3.0'),
    call(3, { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: `cat ${skill}` }) }), message(4, 'assistant', 'Notas 3.0'),
    message(5, 'user', 'te dije que en inglés'),
    call(6, { type: 'custom_tool_call', name: 'exec', input: `const r = await tools.exec_command({ cmd: "sed -n '1,80p' ${skill}" });` }), message(7, 'assistant', 'Release notes 3.0'),
    message(8, 'user', 'Genial. Y ahora otra cosa'),
    call(9, { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', `head ${skill}`] }) }), message(10, 'assistant', 'Hecho')
  ]);
  await codex('rollout-2.jsonl', [message(1, 'user', 'De otro proyecto'), call(2, { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['cat', skill] }) }), message(3, 'assistant', 'ajeno')], join(home, 'otro'));
  const res = await run({ item: SKILL, assistant: 'codex' });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.deepEqual((await episodesOf(root, SKILL)).map((e) => [e.prompt, e.output, e.suggested]), [
    ['Notas de la 3.0', 'Notas 3.0', 'fail'], ['te dije que en inglés', 'Release notes 3.0', 'pass'], ['Genial. Y ahora otra cosa', 'Hecho', null]
  ]);
  assert.equal((await run({ item: AGENT, assistant: 'codex' })).reason, 'unsupported-kind');
  assert.equal((await run({ assistant: 'cursor' })).reason, 'unsupported-assistant');
  assert.equal((await run({ item: { kind: 'mcp', id: 'x' } })).reason, 'unsupported-kind');
});

test('R47: no se siguen enlaces dentro de la carpeta del asistente', { skip: process.platform === 'win32' }, async (t) => {
  const { claude, home, root, run } = await project(t);
  const outside = join(await tempDir(t, 'chalc-044-out-'), 'x.jsonl');
  await writeFile(outside, jsonl([uses(1, 'Task', { subagent_type: 'revisor', prompt: 'P' }, 'c1'), result(2, 'c1', 'R')]));
  await claude('vacia.jsonl', '');
  await symlink(outside, join(home, '.claude', 'projects', claudeFolderName(root), 'enlace.jsonl'));
  assert.equal((await run()).reason, 'no-episodes');
});

test('R47: la reacción sugiere la etiqueta en es y en, sin confundir un «no» que aprueba', () => {
  for (const text of ['No, así no', 'mal, vuelve a hacerlo', 'te dije que no tocaras eso', 'eso no', 'sale un error', 'otra vez lo mismo', 'no es así',
    'Wrong, try again', "that's not right", 'I told you to skip it', 'still broken', 'no']) assert.equal(suggestLabel(text), 'fail', text);
  for (const text of ['sí, dale', 'perfecto', 'ahora haz el PR', 'no hay problema, sigue', 'no está mal', 'sin errores, gracias', 'no problem, go on', 'looks good', 'normal, continúa']) {
    assert.equal(suggestLabel(text), 'pass', text);
  }
  for (const text of [null, undefined, '', '   ']) assert.equal(suggestLabel(text), null);
});

test('R47: el filtro oculta claves, tokens, contraseñas y valores de .env, y anonimiza las rutas', async (t) => {
  // Las claves se arman por trozos: son falsas y así ningún escáner de secretos las confunde.
  const secrets = [
    ['sk-', 'a1B2c3D4e5F6g7H8i9J0'], ['sk-ant-', 'api03-a1B2c3D4e5F6g7H8'], ['gh', 'p_a1B2c3D4e5F6g7H8i9J0k1L2'], ['github', '_pat_a1B2c3D4e5F6g7H8i9J0'], ['AK', 'IAABCDEFGHIJKLMNOP'],
    ['xo', 'xb-1234567890-abcdef'], ['ey', 'JhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.c2lnbmF0dXJh'], ['AI', 'zaSyA1234567890abcdefghijklmnopqrstu']
  ].map((parts) => parts.join(''));
  const { root } = await project(t, {
    '.env': 'DB_PASS_X="valor-muy-privado"\nPORT=3000\n# nota\nexport API=otro.valor.largo\n', '.env.local': 'K=tercer_valor_1\n'
  });
  const values = await envSecrets(root);
  const clean = createRedactor(values);
  for (const secret of secrets) {
    const out = clean(`antes ${secret} después`, 4000);
    assert.equal(out, `antes ${HIDDEN} después`);
  }
  for (const text of ['password=hunter2x', 'DB_PASSWORD: "con espacios dentro"', '{\\"api_key\\": \\"abc123def\\"}', 'secret: zzz999', 'Authorization: Bearer abcdefghijkl123']) {
    const out = clean(text, 4000);
    assert.ok(out.includes(HIDDEN) && !/hunter2x|espacios|abc123def|zzz999|abcdefghijkl123/.test(out), out);
  }
  assert.equal(clean('usa https://ana:clave9@host/x', 4000), `usa https://${HIDDEN}@host/x`);
  const pem = clean('-----BEGIN RSA PRIVATE KEY-----\nMIIE\nabc\n-----END RSA PRIVATE KEY-----\nfin', 4000);
  assert.equal(pem, `${HIDDEN}\nfin`);
  assert.equal(clean('-----BEGIN PRIVATE KEY-----\nMIIE sin final', 4000), HIDDEN);
  assert.equal(clean('a valor-muy-privado b otro.valor.largo c tercer_valor_1 d 3000', 4000), `a ${HIDDEN} b ${HIDDEN} c ${HIDDEN} d 3000`);
  assert.equal(clean('/Users/ana/repo/a.js /home/luis/b C:\\Users\\eva\\c /Users/ana', 4000), '~/repo/a.js ~/b ~/c ~');
  assert.equal(clean('x/-Users-ana-Repos-web/a.jsonl', 4000), 'x/~-Repos-web/a.jsonl');
  assert.equal(clean('a\u0000b\u001b[31mc\r\nd', 4000), 'ab[31mc\nd', 'sin caracteres de control');
  const long = clean('x'.repeat(50), 10);
  assert.deepEqual([long.length, long.at(-1)], [10, '…']);
  // Se filtra antes de recortar: un secreto partido por el recorte no deja un trozo a la vista.
  assert.ok(!clean(`${'x'.repeat(20)} ${secrets[0]}`, 30).includes('a1B2'));
  const start = Date.now();
  clean('eyJ'.repeat(300_000) + 'password'.repeat(20_000) + '://a:'.repeat(20_000), 100);
  assert.ok(Date.now() - start < 5000, 'coste lineal con texto hostil');
});

test('R47: en el lote guardado no quedan secretos ni el nombre del usuario', async (t) => {
  const { root, claude, run } = await project(t, { '.env': 'TOKEN_X=valor-del-env-9\n' });
  const key = ['gh', 'p_a1B2c3D4e5F6g7H8i9J0k1L2'].join('');
  await claude('a.jsonl', [
    uses(1, 'Task', { subagent_type: 'revisor', prompt: `Mira /Users/ana/x con ${key}` }, 'c1'),
    result(2, 'c1', 'usa valor-del-env-9'), human(3, `password=${'supersecreta'}`)
  ]);
  assert.equal((await run()).ok, true);
  const saved = await readFile(join(root, '.chalc', 'evals-out', 'imports', 'agent.revisor', '1.json'), 'utf8');
  for (const leak of [key, 'valor-del-env-9', 'supersecreta', '/Users/ana']) assert.ok(!saved.includes(leak), leak);
  assert.ok(saved.includes('~/x'));
});

test('R47: suggestSplits reparte por antigüedad con calibración en medio', () => {
  assert.deepEqual(suggestSplits(1), ['train']);
  assert.deepEqual(suggestSplits(2), ['train', 'test']);
  assert.deepEqual(suggestSplits(5), ['train', 'train', 'dev', 'test', 'test']);
  const ten = suggestSplits(10);
  assert.deepEqual(['train', 'dev', 'test'].map((s) => ten.filter((x) => x === s).length), [4, 2, 4]);
});

async function imported(t) {
  const ctx = await project(t);
  await ctx.claude('a.jsonl', [
    human(1, 'x'), uses(2, 'Task', { subagent_type: 'revisor', prompt: 'Revisa A' }, 'c1'), result(3, 'c1', 'Respuesta A'), human(4, 'perfecto'),
    uses(5, 'Task', { subagent_type: 'revisor', prompt: 'Revisa B' }, 'c2'), result(6, 'c2', 'Respuesta B'), human(7, 'eso no'),
    uses(8, 'Task', { subagent_type: 'revisor', prompt: 'Revisa C' }, 'c3'), result(9, 'c3', 'Respuesta C')
  ]);
  assert.equal((await ctx.run()).total, 3);
  return ctx;
}

test('R47: aceptar crea la eval con su partición y la respuesta como referencia, o una etiqueta de calibración', async (t) => {
  const { root } = await imported(t);
  const accept = (fields) => acceptEpisode({ root, item: AGENT, shared: false, n: 1, ...fields });
  const missing = await accept({ k: 1, verdict: 'good', split: 'train', name: 'caso-a', expectations: [] });
  assert.deepEqual([missing.ok, missing.errors], [false, [{ field: 'expectations', code: 'required' }]], 'las expectativas las escribe el usuario');
  const good = await accept({ k: 1, verdict: 'good', split: 'train', name: 'caso-a', expectations: ['Dice si aprueba'] });
  assert.deepEqual(good, { ok: true, file: 'evals/revisor/caso-a.eval.yaml' });
  const saved = (await readEvalFile(root, good.file)).value;
  assert.deepEqual([saved.split, saved.trials, saved.cases[0].prompt, saved.cases[0].reference], ['train', 1, 'Revisa A', { good: 'Respuesta A' }]);
  const bad = await accept({ k: 3, verdict: 'bad', split: 'test', name: 'caso-c', prompt: 'Revisa C, editado', expectations: ['Cita la prueba'] });
  const other = (await readEvalFile(root, bad.file)).value;
  assert.deepEqual([other.split, other.trials, other.cases[0].prompt, other.cases[0].reference], ['test', 3, 'Revisa C, editado', { bad: 'Respuesta C' }]);
  const dev = await accept({ k: 2, verdict: 'bad', split: 'dev', expectations: ['Cita la prueba'], note: 'no la cita' });
  assert.deepEqual(dev, { ok: true, labels: 1 });
  const [label] = await readLabels(root, AGENT);
  assert.deepEqual([label.split, label.ai, label.human, label.output, label.note], ['dev', null, 'fail', 'Respuesta B', 'no la cita']);
  assert.equal((await examplesFor(root, AGENT)).length, 1, 'la calibración importada sirve de ejemplo');
  assert.equal((await accept({ k: 2, verdict: 'discard' })).reason, 'already-decided');
  assert.deepEqual((await episodesOf(root, AGENT)).map((e) => e.decided), ['train', 'dev', 'test']);
  assert.equal((await importStatus(root, AGENT)).pending, 0);
});

test('R47: aceptar valida episodio, veredicto y destino, y descartar no crea nada', async (t) => {
  const { root } = await imported(t);
  const accept = (fields) => acceptEpisode({ root, item: AGENT, shared: false, n: 1, k: 1, verdict: 'good', split: 'train', name: 'a', expectations: ['x'], ...fields });
  for (const [fields, reason] of [[{ n: 9 }, 'no-import'], [{ n: '1' }, 'no-import'], [{ k: 0 }, 'no-episode'], [{ k: 4 }, 'no-episode'], [{ k: '1' }, 'no-episode'],
    [{ verdict: 'ok' }, 'invalid-decision'], [{ split: 'otra' }, 'invalid-decision'], [{ item: { kind: 'agent', id: '../x' } }, 'no-import']]) {
    assert.deepEqual(await accept(fields), { ok: false, reason }, JSON.stringify(fields));
  }
  assert.equal((await accept({ split: 'dev', expectations: [] })).errors[0].field, 'expectations');
  assert.deepEqual(await accept({ verdict: 'discard', split: undefined }), { ok: true, discarded: true });
  assert.equal(existsSync(join(root, 'evals')), false);
  assert.equal((await importStatus(root, AGENT)).pending, 2);
});

test('R47: un lote manipulado se ignora en vez de romper', async (t) => {
  const { root } = await imported(t);
  const file = join(root, '.chalc', 'evals-out', 'imports', 'agent.revisor', '1.json');
  const original = JSON.parse(await readFile(file, 'utf8'));
  for (const text of ['', 'null', '[]', '{"episodes":5}', JSON.stringify({ ...original, item: { kind: 'agent', id: 'otro' } })]) {
    await writeFile(file, text);
    assert.equal(await loadBatch(root, AGENT, 1), null, text.slice(0, 20));
  }
  await writeFile(file, JSON.stringify({ ...original, episodes: [{ prompt: 1 }, original.episodes[0], null] }));
  assert.deepEqual((await loadBatch(root, AGENT, 1)).episodes.map((e) => e.prompt), ['Revisa A']);
});

test('R47: las órdenes import-sessions e import-accept en el terminal, en es y en en', async (t) => {
  for (const lang of ['es', 'en']) {
    const { root, home, claude } = await project(t, { '.chalc/gate.json': JSON.stringify({ language: lang }) });
    await claude('a.jsonl', [uses(1, 'Task', { subagent_type: 'revisor', prompt: 'Revisa\u001b[31m A' }, 'c1'), result(2, 'c1', 'R'), human(3, 'mal')]);
    const cli = async (...argv) => {
      const lines = [];
      const code = await main({ argv: ['node', 'evals.mjs', ...argv], cwd: root, home, write: (s) => lines.push(s) });
      return { code, text: lines.join('\n') };
    };
    const T = textOf(lang);
    const D = T.datasets;
    const out = await cli('import-sessions', 'revisor', '--since', '2026-01-01', '--limit', '5');
    assert.equal(out.code, 0, out.text);
    assert.ok(out.text.includes(D.importReading(1, 1)), out.text);
    assert.ok(out.text.includes(D.importDone({ total: 1, positive: 0, negative: 1, unlabeled: 0 })), out.text);
    assert.ok(out.text.includes(D.importNoAI));
    const listed = await cli('import-accept', 'revisor', '1');
    assert.equal(listed.code, 0);
    assert.ok(listed.text.includes('Revisa') && !listed.text.includes('\u001b'));
    const ok = await cli('import-accept', 'revisor', '1', '1', 'bad', '--to', 'train', '--case', 'caso-a', '--expect', 'Dice si aprueba');
    assert.equal(ok.code, 0, ok.text);
    assert.ok(ok.text.includes('evals/revisor/caso-a.eval.yaml') && ok.text.includes(D.importVersioned));
    assert.equal((await cli('import-accept', 'revisor', '1', '1', 'discard')).text, D.importErrors['already-decided']);
    for (const wrong of [[], ['revisor', '--limit', '0'], ['revisor', '--limit', 'x'], ['revisor', '--since', 'ayer'], ['revisor', '--since', '2026-13-40'], ['revisor', '--otra', '1'], ['revisor', '--since']]) {
      assert.deepEqual(await cli('import-sessions', ...wrong), { code: 1, text: T.usage }, wrong.join(' '));
    }
    for (const wrong of [[], ['revisor'], ['revisor', 'x'], ['revisor', '1', '1'], ['revisor', '1', '1', 'good', '--to'], ['revisor', '1', '1', 'quizá']]) {
      assert.deepEqual(await cli('import-accept', ...wrong), { code: 1, text: T.usage }, wrong.join(' '));
    }
    assert.equal((await cli('import-sessions', 'revisor', '--assistant', 'cursor')).text, D.importErrors['unsupported-assistant']);
    assert.ok(T.usage.includes('import-sessions') && T.usage.includes('import-accept'));
  }
});
