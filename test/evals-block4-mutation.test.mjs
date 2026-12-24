// Spec 044, Bloque 4 (T12–T16) — pruebas complementarias, de seguridad y de mutación sobre
// `assistants/{index,claude,codex,cursor,copilot,antigravity}.mjs`, `workspace.mjs`, `plan.mjs`,
// `runner.mjs` y los subcomandos `run` y `session` de `evals.mjs` (R9–R14, R17, R19).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { runCaseChecks } from '../catalog/evals/lib/casechecks.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { copyProject, neutralize, writeSetupFiles } from '../catalog/evals/lib/workspace.mjs';
import { buildPlan, formatPlanLines, readPastRuns } from '../catalog/evals/lib/plan.mjs';
import { isBinInstalled, isPromptPortable, prepareSession, runEval, scoreSession } from '../catalog/evals/lib/runner.mjs';
import { createRun, readRun, recordTrial } from '../catalog/evals/lib/runstore.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const NO_WIN = { skip: process.platform === 'win32' };
const NOW = () => new Date('2026-12-22T12:30:00.000Z');
const j = (o) => JSON.stringify(o);

function scriptedAssistant(scriptPath, baseTarget = 'claude') {
  const real = assistantFor(baseTarget);
  return { ...real, bin: process.execPath, command: ({ prompt }) => ({ file: process.execPath, args: [scriptPath], stdin: prompt }) };
}

// ── assistants/* ────────────────────────────────────────────────────────────────────────────────────

test('R9, R10: assistantFor valida todos los objetivos soportados y rechaza claves reservadas o no-texto', () => {
  const expected = {
    claude: { bin: 'claude', observes: ['agents', 'cost', 'mcp', 'skills', 'tools', 'turns', 'usage'] },
    codex: { bin: 'codex', observes: ['mcp', 'skills', 'tools', 'turns', 'usage'] },
    cursor: { bin: 'cursor-agent', observes: ['tools'] },
    copilot: { bin: 'copilot', observes: [] },
    antigravity: { bin: 'agy', observes: ['tools'] }
  };
  for (const [id, spec] of Object.entries(expected)) {
    const a = assistantFor(id);
    assert.equal(a.id, id);
    assert.equal(a.bin, spec.bin);
    assert.deepEqual([...a.observes].sort(), spec.observes);
  }
  for (const bad of ['__proto__', 'constructor', 'toString', 'otro', '', null, 42, undefined, { toString: () => 'claude' }]) {
    assert.equal(assistantFor(bad), null, String(bad));
  }
});

test('R9, R10, R17: claude — bordes de parseo, comandos, uso parcial y tipos inválidos', () => {
  const a = assistantFor('claude');
  assert.deepEqual(a.command(), {
    file: 'claude',
    args: ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits'],
    stdin: ''
  });
  assert.ok(a.command({ prompt: 'p', model: 'm1' }).args.slice(-2).join('=') === '--model=m1');

  // Entradas vacías, sin argumentos, no-array, líneas vacías, JSON no-objeto y eventos incompletos.
  const empty = { output: null, skills: [], agents: [], tools: [], turns: null, durationMs: null, usage: null, costUsd: null, faults: [] };
  assert.deepEqual(a.parse(), empty);
  assert.deepEqual(a.parse(null), empty);

  const tr = a.parse([
    '', '   ', 123, '[]', '"hola"', 'null',
    j({ type: 'system', subtype: 'other', mcp_servers: [{ name: 'x', status: 'failed' }] }),
    j({ type: 'system', subtype: 'init', mcp_servers: 'no-array' }),
    j({ type: 'system', subtype: 'init', mcp_servers: [null, { name: 9, status: 'failed' }, { name: 'ok', status: 'connected' }] }),
    j({ type: 'assistant', message: { content: 'no-array' } }),
    j({ type: 'assistant', message: { content: [null, { type: 'text', text: 'a' }, { type: 'tool_use', name: 7 }, { type: 'tool_use', name: 'Skill' }, { type: 'tool_use', name: 'Skill', input: { skill: '' } }, { type: 'tool_use', name: 'Bash', input: {} }] } }),
    j({ type: 'result', result: 123, num_turns: '3', duration_ms: Number.NaN, total_cost_usd: Number.POSITIVE_INFINITY, usage: { input_tokens: 10 } }),
    j({ type: 'result', usage: { output_tokens: 20 } })
  ]);
  assert.deepEqual(tr, { output: null, skills: [], agents: [], tools: ['Skill', 'Skill', 'Bash'], turns: null, durationMs: null, usage: null, costUsd: null, faults: [] });
});

test('R9, R10: codex — comandos, deduplicación de skills, rutas Windows y eventos incompletos', () => {
  const a = assistantFor('codex');
  const cmd = a.command();
  assert.equal(cmd.file, 'codex');
  assert.equal(cmd.stdin, '');
  assert.equal(cmd.args.at(-1), '-');
  const withModel = a.command({ prompt: 'hola', model: 'o4' });
  assert.equal(withModel.args.slice(-3).join(' '), '-m o4 -');

  const tr = a.parse([
    '', '[]', 99, 'roto',
    j({ type: 'item.completed', item: null }),
    j({ type: 'item.completed', item: 'texto' }),
    j({ type: 'item.completed', item: { type: 'unknown' } }),
    j({ type: 'item.completed', item: { type: 'command_execution', command: 123 } }),
    j({ type: 'item.completed', item: { type: 'command_execution', command: 'type skills\\alpha\\SKILL.md && cat .agents/skills/alpha/SKILL.md .chalc/skills/beta/SKILL.md' } }),
    j({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 's', tool: 5 } }),
    j({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 5, tool: 't' } }),
    j({ type: 'item.completed', item: { type: 'agent_message', text: 42 } }),
    j({ type: 'turn.completed' }),
    j({ type: 'turn.completed', usage: { input_tokens: 5 } }),
    j({ type: 'turn.completed', usage: { output_tokens: 5 } }),
    j({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 20 } })
  ]);
  assert.equal(tr.output, null);
  assert.deepEqual(tr.skills, ['alpha', 'beta']);
  assert.deepEqual(tr.tools, ['shell', 'shell']);
  assert.equal(tr.turns, 4);
  assert.deepEqual(tr.usage, { input: 10, output: 20 });
  assert.equal(tr.durationMs, null);
  assert.equal(tr.costUsd, null);
  assert.equal(tr.agents, null);
  assert.deepEqual(a.parse().skills, []);
  assert.deepEqual(a.parse(null).skills, []);
});

test('R9, R10: cursor y antigravity — comandos, herramientas reconocidas, result con métricas y campos nulos', () => {
  for (const [id, bin] of [['cursor', 'cursor-agent'], ['antigravity', 'agy']]) {
    const a = assistantFor(id);
    assert.deepEqual(a.command({ prompt: 'P' }), { file: bin, args: ['-p', '--output-format', 'stream-json'], stdin: 'P' });
    assert.deepEqual(a.command({ prompt: 'P', model: 'm' }), { file: bin, args: ['-p', '--output-format', 'stream-json', '--model', 'm'], stdin: 'P' });
    assert.equal(a.command().stdin, '');

    const tr = a.parse([
      '', 'no-json', '[]', '"txt"', 'null', 123,
      j({ type: 'tool_call', name: 'Read' }),
      j({ type: 'tool_use', tool: 'Write' }),
      j({ type: 'tool_call', name: '' }),
      j({ type: 'tool_call', name: 7, tool: 8 }),
      j({ type: 'other', message: { content: [{ type: 'tool_use', name: 'Ignored' }] } }),
      j({ type: 'assistant', message: { content: 'no-array' } }),
      j({ type: 'assistant', message: { content: [null, { type: 'text', name: 'NoTool', text: 'x' }, { type: 'tool_use', name: 7 }, { type: 'tool_use', name: 'Edit' }] } }),
      j({ type: 'result', result: 99, num_turns: 'x', duration_ms: Number.NaN }),
      j({ type: 'result', result: 'ok', num_turns: 2, duration_ms: 150 })
    ]);
    assert.deepEqual(tr, {
      output: 'ok', skills: null, agents: null, tools: ['Read', 'Write', 'Edit'],
      turns: 2, durationMs: 150, usage: null, costUsd: null, faults: []
    });
    const empty = { output: null, skills: null, agents: null, tools: null, turns: null, durationMs: null, usage: null, costUsd: null, faults: [] };
    assert.deepEqual(a.parse(), empty);
    assert.deepEqual(a.parse(null), empty);
    assert.deepEqual(a.parse([j({ type: 'result', result: 99, num_turns: 'x', duration_ms: Number.NaN })]), empty);
  }
});

test('R9, R10: copilot — comando con/sin modelo y parseo sin trayectoria', () => {
  const a = assistantFor('copilot');
  assert.deepEqual(a.command({ prompt: 'P' }), { file: 'copilot', args: ['-p', 'P', '--allow-all-tools'], stdin: null });
  assert.deepEqual(a.command({ prompt: 'P', model: 'gpt' }), { file: 'copilot', args: ['-p', 'P', '--allow-all-tools', '--model', 'gpt'], stdin: null });
  assert.equal(a.command().args[1], '');
  assert.equal(a.parse().output, null);
  assert.equal(a.parse([]).output, null);
  assert.equal(a.parse(null).output, null);
  assert.equal(a.parse().agents, null);
  assert.equal(a.observes.size, 0);
});

// ── workspace.mjs ───────────────────────────────────────────────────────────────────────────────────

test('R13: copyProject materializa directorios enlazados internos, corta ciclos y respeta límites', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-ws-cycle-');
  await writeFiles(root, { 'real/a.txt': 'hola', 'd1/d2/d3/hondo.txt': 'profundo', 'z1.txt': '1', 'z2.txt': '2' });
  await symlink(join(root, 'real'), join(root, 'alias'));
  await symlink(join(root, 'real'), join(root, 'real', 'bucle'));
  const { dir, cleanup } = await copyProject(root);
  t.after(cleanup);
  assert.equal(await readFile(join(dir, 'alias', 'a.txt'), 'utf8'), 'hola');
  assert.equal(await readFile(join(dir, 'real', 'a.txt'), 'utf8'), 'hola');

  // Límites de profundidad y cantidad de archivos acotan la copia.
  const shallow = await copyProject(root, { maxDepth: 1 });
  t.after(shallow.cleanup);
  assert.equal(existsSync(join(shallow.dir, 'real', 'a.txt')), true);
  assert.equal(existsSync(join(shallow.dir, 'd1', 'd2', 'd3', 'hondo.txt')), false);

  const capped = await copyProject(root, { maxFiles: 2 });
  t.after(capped.cleanup);
  const { snapshotDir } = await import('../catalog/evals/lib/casechecks.mjs');
  assert.equal(Object.keys(await snapshotDir(capped.dir)).length, 2);
});

test('R13: writeSetupFiles escribe archivos anidados y rechaza nombres reservados de Windows, ADS y escapes', async (t) => {
  const dir = await tempDir(t, 'chalc-044-ws-setup-');
  assert.deepEqual(await writeSetupFiles(dir, null), { ok: true });
  assert.deepEqual(await writeSetupFiles(dir, []), { ok: true });
  assert.deepEqual(await writeSetupFiles(dir, { 'sub/a.txt': 'uno', 'raiz.txt': 'dos', 'sub/COM10.txt': 'ok' }), { ok: true });
  assert.equal(await readFile(join(dir, 'sub', 'a.txt'), 'utf8'), 'uno');
  assert.equal(await readFile(join(dir, 'raiz.txt'), 'utf8'), 'dos');

  for (const badPath of ['../fuera.txt', 'CON', 'sub/NUL.txt', 'COM1', 'LPT9.log', 'a:flujo', 'x\0y', '', 'sub//a.txt']) {
    assert.deepEqual(await writeSetupFiles(dir, { [badPath]: 'x' }), { ok: false, reason: 'unsafe' }, badPath);
  }
  assert.deepEqual(await writeSetupFiles(dir, { 'ok.txt': 123 }), { ok: false, reason: 'unsafe' });
});

test('R14: neutralize — bordes de entrada, MCP en .vscode/JSONC, instrucciones sin bloque y seguridad', async (t) => {
  const dir = await tempDir(t, 'chalc-044-ws-neut-');
  await writeFiles(dir, {
    '.vscode/mcp.json': '// comentario\n{\n  "servers": { "a": { "command": "x" }, "b": { "command": "y" }, },\n}\n',
    '.cursor/mcp.json': '{roto',
    'otro-mcp.json': JSON.stringify({ servers: { s: { command: 'x' } } }),
    'mal-mcp.json': JSON.stringify({ mcpServers: [] }),
    'AGENTS.md': 'Solo instrucciones propias sin bloque\n',
    'CLAUDE.md': '<!-- chalc:start -->\r\nDENTRO\r\n<!-- chalc:end -->\r\nB\r\n',
    'INV.md': '<!-- chalc:end -->\n<!-- chalc:start -->\n',
    'DUP1.md': '<!-- chalc:start -->a<!-- chalc:start -->b<!-- chalc:end -->',
    'DUP2.md': '<!-- chalc:start -->a<!-- chalc:end -->b<!-- chalc:end -->',
    '.claude/skills/s1/SKILL.md': 'x'
  });

  assert.deepEqual(await neutralize(dir, null), { ok: false, reason: 'invalid' });
  assert.deepEqual(await neutralize(dir, { kind: 5, id: 'x', paths: ['AGENTS.md'] }), { ok: false, reason: 'invalid' });
  assert.deepEqual(await neutralize(dir, { kind: 'skill', id: 'x', paths: [] }), { ok: false, reason: 'invalid' });
  assert.deepEqual(await neutralize(dir, { kind: 'inventado', id: 'x', paths: ['AGENTS.md'] }), { ok: false, reason: 'unsupported' });
  assert.deepEqual(await neutralize(dir, { kind: 'skill', id: 'x', paths: [123] }), { ok: false, reason: 'unsafe' });
  assert.deepEqual(await neutralize(dir, { kind: 'skill', id: 'x', paths: ['SKILL.md'] }), { ok: false, reason: 'unsafe' });

  // Skill por carpeta directa y por ruta inexistente.
  assert.deepEqual(await neutralize(dir, { kind: 'skill', id: 's1', paths: ['.claude/skills/s1'] }), { ok: true });
  assert.equal(existsSync(join(dir, '.claude/skills/s1')), false);
  assert.deepEqual(await neutralize(dir, { kind: 'skill', id: 'absent', paths: ['.claude/skills/absent/SKILL.md'] }), { ok: true });

  // Agente/comando inexistente ok; directorio como archivo se rechaza.
  assert.deepEqual(await neutralize(dir, { kind: 'agent', id: 'no', paths: ['.claude/agents/no.md'] }), { ok: true });
  assert.deepEqual(await neutralize(dir, { kind: 'agent', id: 'dir', paths: ['.vscode'] }), { ok: false, reason: 'unsafe' });

  // MCP JSONC en .vscode/mcp.json (`servers`), archivo personalizado con `servers`, lista inválida, id reservado/vacío, JSON roto.
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: '__proto__', paths: ['.vscode/mcp.json'] }), { ok: false, reason: 'unsafe' });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: '', paths: ['.vscode/mcp.json'] }), { ok: false, reason: 'unsafe' });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 'a', paths: ['.vscode/mcp.json'] }), { ok: true });
  assert.deepEqual(JSON.parse(await readFile(join(dir, '.vscode/mcp.json'), 'utf8')), { servers: { b: { command: 'y' } } });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 's', paths: ['otro-mcp.json'] }), { ok: true });
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'otro-mcp.json'), 'utf8')), { servers: {} });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 's', paths: ['mal-mcp.json'] }), { ok: true });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 'no', paths: ['.vscode/mcp.json', '.mcp.json'] }), { ok: true });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 'a', paths: ['.cursor/mcp.json'] }), { ok: false, reason: 'invalid' });

  // Instrucciones: sin bloque, bloque en índice 0 con CRLF, marcadores invertidos y marcadores duplicados.
  assert.deepEqual(await neutralize(dir, { kind: 'instructions', id: 'AGENTS.md', paths: ['AGENTS.md'] }), { ok: true });
  assert.equal(await readFile(join(dir, 'AGENTS.md'), 'utf8'), '');
  assert.deepEqual(await neutralize(dir, { kind: 'instructions', id: 'CLAUDE.md', paths: ['CLAUDE.md'] }), { ok: true });
  assert.equal(await readFile(join(dir, 'CLAUDE.md'), 'utf8'), '<!-- chalc:start -->\nDENTRO\n<!-- chalc:end -->\n');
  for (const name of ['INV.md', 'DUP1.md', 'DUP2.md']) {
    assert.deepEqual(await neutralize(dir, { kind: 'instructions', id: name, paths: [name] }), { ok: true }, name);
    assert.equal(await readFile(join(dir, name), 'utf8'), '', name);
  }
  assert.deepEqual(await neutralize(dir, { kind: 'instructions', id: 'missing.md', paths: ['missing.md'] }), { ok: true });
});

test('R14: neutralize rechaza enlaces simbólicos en skill, comando e instrucciones', NO_WIN, async (t) => {
  const dir = await tempDir(t, 'chalc-044-ws-link-');
  const outside = await tempDir(t, 'chalc-044-ws-link-out-');
  await writeFile(join(outside, 'ext.md'), 'EXT');
  await mkdir(join(dir, '.claude', 'skills'), { recursive: true });
  await symlink(outside, join(dir, '.claude', 'skills', 'ext'));
  await symlink(join(outside, 'ext.md'), join(dir, 'cmd.md'));
  await symlink(join(outside, 'ext.md'), join(dir, 'CLAUDE.md'));
  await symlink(join(outside, 'ext.md'), join(dir, '.mcp.json'));
  assert.deepEqual(await neutralize(dir, { kind: 'skill', id: 'ext', paths: ['.claude/skills/ext/SKILL.md'] }), { ok: false, reason: 'unsafe' });
  assert.deepEqual(await neutralize(dir, { kind: 'command', id: 'cmd', paths: ['cmd.md'] }), { ok: false, reason: 'unsafe' });
  assert.deepEqual(await neutralize(dir, { kind: 'instructions', id: 'CLAUDE.md', paths: ['CLAUDE.md'] }), { ok: false, reason: 'unsafe' });
  assert.deepEqual(await neutralize(dir, { kind: 'mcp', id: 'a', paths: ['.mcp.json'] }), { ok: false, reason: 'unsafe' });
  assert.equal(await readFile(join(outside, 'ext.md'), 'utf8'), 'EXT');
});

// ── plan.mjs ────────────────────────────────────────────────────────────────────────────────────────

test('R12: buildPlan, readPastRuns y formatPlanLines — bordes, historial filtrado y saneado', async (t) => {
  assert.deepEqual(buildPlan(), {
    evals: 0, cases: 0, trials: 0, runs: 0, withBaseline: false, assistant: null, model: null, judge: false, costEstimate: null
  });
  assert.equal(buildPlan({ evals: null, pastRuns: null }).evals, 0);
  assert.equal(buildPlan({ evals: [null, { cases: 'no', trials: 0 }] }).trials, 0);

  // Juez solo en el 2.º caso y en su 2.ª comprobación (mata every vs some); coste 0 cuenta; valores inválidos se ignoran.
  const plan = buildPlan({
    evals: [{
      cases: [
        null,
        { name: 'a', checks: [{ id: 'd', kind: 'diff-empty' }] },
        { name: 'b', checks: [null, { id: 'o', kind: 'output-contains' }, { id: 'j', kind: 'judge' }] }
      ]
    }],
    assistant: 'claude',
    model: 'sonnet',
    pastRuns: [
      null,
      { trials: 'no' },
      { trials: [null, {}, { trajectory: null }, { trajectory: { costUsd: -1 } }, { trajectory: { costUsd: '0.5' } }, { trajectory: { costUsd: Number.NaN } }, { trajectory: { costUsd: 0 } }, { trajectory: { costUsd: 0.1 } }] }
    ]
  });
  assert.equal(plan.cases, 3);
  assert.equal(plan.trials, 3);
  assert.equal(plan.runs, 3);
  assert.equal(plan.judge, true);
  assert.ok(Math.abs(plan.costEstimate - 0.15) < 1e-12);

  const lines = formatPlanLines({ ...plan, assistant: 'claude\x1b[31m', model: 'm\x1b[0m' }, MESSAGES.es);
  assert.ok(lines[0].includes('claude\\x1b[31m') && lines[0].includes('m\\x1b[0m'));
  assert.ok(lines[2].includes('$0.1500'));
  const noAsst = formatPlanLines({ ...plan, assistant: null, model: null, costEstimate: null }, MESSAGES.en);
  assert.ok(noAsst[0].endsWith('assistant: '));
  assert.ok(noAsst[2].includes(MESSAGES.en.costUnknown));

  // readPastRuns filtra por asistente, ordena más reciente primero, ignora no-json, rotos y primitivos.
  const root = await tempDir(t, 'chalc-044-plan-hist-');
  assert.deepEqual(await readPastRuns(root, 'claude'), []);
  const r1 = await createRun(root, { target: { kind: 'skill', id: 'x' }, evalFile: 'e', assistant: 'claude', total: 1, now: () => new Date('2026-12-22T12:00:00.000Z') });
  await recordTrial(root, r1.id, { case: 'c', attempt: 1, variant: 'with', outcome: 'pass', results: [], output: 'ok', trajectory: { costUsd: 0.02 } });
  const r2 = await createRun(root, { target: { kind: 'skill', id: 'x' }, evalFile: 'e', assistant: 'codex', total: 1, now: () => new Date('2026-12-22T12:01:00.000Z') });
  const runsDir = join(root, '.chalc', 'evals-out', 'runs');
  await writeFile(join(runsDir, 'roto.json'), '{mal');
  await writeFile(join(runsDir, 'prim.json'), '"texto"');
  await writeFile(join(runsDir, 'nota.txt'), '{"assistant":"claude"}');
  const onlyClaude = await readPastRuns(root, 'claude');
  assert.equal(onlyClaude.length, 1);
  assert.equal(onlyClaude[0].id, r1.id);
  const all = await readPastRuns(root);
  assert.deepEqual(all.map((r) => r.id), [r2.id, r1.id]);
});

// ── runner.mjs ──────────────────────────────────────────────────────────────────────────────────────

test('R13: isPromptPortable y isBinInstalled — reglas Windows y búsqueda en PATH sin shell', async (t) => {
  assert.equal(isPromptPortable({ args: ['-p', 'a & b'], stdin: null }, false), true);
  assert.equal(isPromptPortable({ args: ['-p', 'a & b'], stdin: 'a & b' }, true), true);
  assert.equal(isPromptPortable({ args: ['-p', 'hola mundo'], stdin: null }, true), true);
  for (const bad of ['a&b', 'a|b', 'a<b', 'a>b', 'a(b)', 'a^b', 'a%b', 'a!b', 'a\nb', 'a\rb']) {
    assert.equal(isPromptPortable({ args: ['-p', bad], stdin: null }, true), false, bad);
  }

  assert.equal(await isBinInstalled('', {}), false);
  assert.equal(await isBinInstalled('   ', {}), false);
  assert.equal(await isBinInstalled(null, {}), false);
  assert.equal(await isBinInstalled(process.execPath, {}), true);
  assert.equal(await isBinInstalled(basename(process.execPath), { PATH: dirname(process.execPath) }, false), true);
  assert.equal(await isBinInstalled('no-existe-chalc-044', { PATH: dirname(process.execPath) }, false), false);
  assert.equal(await isBinInstalled(join(dirname(process.execPath), 'binario-inexistente-chalc-044'), {}), false);
  assert.equal(await isBinInstalled('binario-sin-path', {}), false);

  const binDir = await tempDir(t, 'chalc-044-bin-');
  // Mayúsculas iguales a las de PATHEXT: en Linux, que las distingue, esta prueba simula Windows.
  await writeFile(join(binDir, 'mi-cli.CMD'), '@echo off\n');
  assert.equal(await isBinInstalled('mi-cli', { Path: binDir, PATHEXT: '.CMD;.EXE' }, true), true);
  assert.equal(await isBinInstalled('otro-cli', { Path: binDir, PATHEXT: '.CMD' }, true), false);
});

test('R13, R14, R17: runEval — prompt no portable, setup.files, baseline, entorno limpio, tope stdout, fallo y cancelación', async (t) => {
  const root = await tempDir(t, 'chalc-044-run-edge-');
  const tools = await tempDir(t, 'chalc-044-run-edge-tools-');
  const crashScript = join(tools, 'crash.cjs');
  await writeFile(crashScript, 'process.exit(2);\n');
  const crashWithOut = join(tools, 'crash-out.cjs');
  await writeFile(crashWithOut, 'console.log(JSON.stringify({ type: "result", result: "parcial", num_turns: 1 })); process.exit(2);\n');
  const mcpFailExit = join(tools, 'mcp-fail-exit.cjs');
  await writeFile(mcpFailExit, 'console.log(JSON.stringify({ type: "system", subtype: "init", mcp_servers: [{ name: "gh", status: "failed" }] })); process.exit(2);\n');
  const envScript = join(tools, 'env.cjs');
  await writeFile(envScript, 'process.stdin.resume(); process.stdin.on("end", () => { process.stderr.write("err"); console.log(JSON.stringify({ type: "result", result: JSON.stringify({ ctx: process.env.NODE_TEST_CONTEXT ?? process.env.node_test_context ?? null, hasPath: Object.keys(process.env).some((k) => k.toUpperCase() === "PATH") }), num_turns: 1 })); });\n');
  const bigScript = join(tools, 'big.cjs');
  await writeFile(bigScript, 'process.stdin.resume(); process.stdin.on("end", () => { process.stdout.write("A".repeat(30)); setTimeout(() => { process.stdout.write("B".repeat(30)); process.stdout.write("COLA"); }, 10); });\n');
  await writeFiles(root, { '.claude/skills/x/SKILL.md': '---\nname: x\n---\nx' });
  const item = { kind: 'skill', id: 'x', paths: ['.claude/skills/x/SKILL.md'] };
  const base = { name: 'e', type: 'capability', target: 'skill:x', trials: 1, timeout: 10, baseline: false };

  // 1. Prompt no portable en Windows con adaptador sin stdin → env-error sin lanzar proceso.
  const copilotFake = { ...assistantFor('copilot'), command: ({ prompt }) => ({ file: 'no-se-lanza', args: ['-p', prompt], stdin: null }) };
  const r1 = await runEval({
    root, evalFile: 'e', item, assistant: copilotFake, isWindows: true, now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'a & b', checks: [{ id: 'o', kind: 'output-contains', text: 'a' }] }] }
  });
  assert.deepEqual((await readRun(root, r1.id)).trials[0].results, [{ id: 'assistant', kind: 'env', status: 'env-error', detail: 'prompt-not-portable' }]);

  // 2. setup.files inseguro (nombre reservado Windows) → env-error exacto.
  const r2 = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(envScript), now: NOW,
    value: { ...base, setup: { files: { CON: 'x' } }, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  assert.deepEqual((await readRun(root, r2.id)).trials[0].results, [{ id: 'setup', kind: 'setup', status: 'env-error', detail: 'setup-files' }]);

  // 3. Línea base sobre hook → `unsupported`; NODE_TEST_CONTEXT (incluso minúsculas) retirado y PATH conservado; valores por defecto de trials/timeout/now.
  process.env.node_test_context = 'x';
  t.after(() => { delete process.env.node_test_context; });
  const r3 = await runEval({
    root, evalFile: 'e', item: { kind: 'hook', id: 'PreToolUse', paths: ['.claude/settings.json'] },
    assistant: scriptedAssistant(envScript),
    value: { name: 'e', type: 'capability', target: 'hook:PreToolUse', trials: 0, timeout: 0, baseline: true, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'o', kind: 'output-contains', text: '"ctx":null,"hasPath":true' }] }] }
  });
  const run3 = await readRun(root, r3.id);
  const withTrial = run3.trials.find((tr) => tr.variant === 'with');
  const withoutTrial = run3.trials.find((tr) => tr.variant === 'without');
  assert.equal(withTrial.outcome, 'pass');
  assert.deepEqual(withoutTrial.results, [{ id: 'baseline', kind: 'baseline', status: 'unsupported', detail: 'unsupported' }]);
  assert.ok(Number.isFinite(withTrial.trajectory.durationMs) && withTrial.trajectory.durationMs >= 0 && withTrial.trajectory.durationMs < 30000);

  // 4. Línea base con ruta insegura → `env-error` (`unsafe`).
  const rUnsafe = await runEval({
    root, evalFile: 'e', item: { kind: 'skill', id: 'x', paths: ['../../fuera/SKILL.md'] },
    assistant: scriptedAssistant(envScript), now: NOW,
    value: { ...base, baseline: true, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  assert.deepEqual((await readRun(root, rUnsafe.id)).trials.find((tr) => tr.variant === 'without').results, [{ id: 'baseline', kind: 'baseline', status: 'env-error', detail: 'unsafe' }]);

  // 5. Tope de captura de stdout (`maxStdoutBytes`) en varios bloques.
  const rBig = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(bigScript, 'copilot'), maxStdoutBytes: 50, now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'h', kind: 'output-contains', text: 'A'.repeat(30) + 'B'.repeat(20) }, { id: 't', kind: 'output-contains', text: 'COLA' }] }] }
  });
  const bigTrial = (await readRun(root, rBig.id)).trials[0];
  assert.equal(bigTrial.output.length, 50);
  assert.equal(bigTrial.results.find((r) => r.id === 'h').status, 'pass');
  assert.equal(bigTrial.results.find((r) => r.id === 't').status, 'fail');

  // 6. Binario inexistente → env-error exacto (ENOENT).
  const badBin = { ...assistantFor('claude'), command: ({ prompt }) => ({ file: join(tools, 'no-existe-bin'), args: [], stdin: prompt }) };
  const r4 = await runEval({
    root, evalFile: 'e', item, assistant: badBin, now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  assert.deepEqual((await readRun(root, r4.id)).trials[0].results, [{ id: 'assistant', kind: 'env', status: 'env-error', detail: 'ENOENT' }]);

  // 7. R17a: se guarda el código de salida incluso con texto parcial o un fallo de MCP.
  const r5 = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(crashScript), now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'o', kind: 'output-contains', text: 'x' }] }] }
  });
  assert.deepEqual((await readRun(root, r5.id)).trials[0].results.find((r) => r.id === 'assistant-exit'), { id: 'assistant-exit', kind: 'env', status: 'env-error', detail: 'exit 2' });

  const r5Out = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(crashWithOut), now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'o', kind: 'output-contains', text: 'parcial' }] }] }
  });
  assert.equal((await readRun(root, r5Out.id)).trials[0].outcome, 'env-error');

  const r5Fault = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(mcpFailExit), now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  const faultResults = (await readRun(root, r5Fault.id)).trials[0].results;
  assert.deepEqual(faultResults.find((r) => r.id === 'assistant-fault'), { id: 'assistant-fault', kind: 'env', status: 'env-error', detail: 'mcp-failed:gh' });
  assert.deepEqual(faultResults.map((r) => r.id), ['assistant-fault', 'assistant-exit']);

  // 8. setup.commands exitoso deja correr al asistente; uno que falla da detalle exacto; uno que excede plazo da `timeout`; stdin null envía entrada vacía.
  const stdinCheckScript = join(tools, 'stdin-empty.cjs');
  await writeFile(stdinCheckScript, 'let d=""; process.stdin.on("data",(c)=>{d+=c;}); process.stdin.on("end",()=>{ process.stdout.write("LEN=" + d.length); });\n');
  const copilotNoStdin = { ...assistantFor('copilot'), bin: process.execPath, command: () => ({ file: process.execPath, args: [stdinCheckScript], stdin: null }) };
  const rSetupOk = await runEval({
    root, evalFile: 'e', item, assistant: copilotNoStdin, now: NOW,
    value: { ...base, setup: { commands: [`"${process.execPath}" --version`] }, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'o', kind: 'output-contains', text: 'LEN=0' }] }] }
  });
  assert.equal((await readRun(root, rSetupOk.id)).trials[0].outcome, 'pass');

  const rSetupFail = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(envScript), now: NOW,
    value: { ...base, setup: { commands: [`"${process.execPath}" "${crashScript}"`] }, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  assert.deepEqual((await readRun(root, rSetupFail.id)).trials[0].results, [{ id: 'setup', kind: 'setup', status: 'env-error', detail: 'exit 2' }]);

  const hangScript = join(tools, 'hang.cjs');
  await writeFile(hangScript, 'setInterval(() => {}, 1000);\n');
  const rSetupTo = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(envScript), now: NOW,
    value: { ...base, timeout: 1, setup: { commands: [`"${process.execPath}" "${hangScript}"`] }, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  assert.deepEqual((await readRun(root, rSetupTo.id)).trials[0].results, [{ id: 'setup', kind: 'setup', status: 'env-error', detail: 'timeout' }]);

  // 9. Señal abortada durante setup.commands detiene y cierra como cancelada.
  const markFile = join(tools, 'setup-started.txt');
  const waitSetup = join(tools, 'wait-setup.cjs');
  await writeFile(waitSetup, `require('node:fs').writeFileSync(${JSON.stringify(markFile)}, '1'); setInterval(() => {}, 1000);\n`);
  const acSetup = new AbortController();
  const pendingSetup = runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(envScript), signal: acSetup.signal, now: NOW,
    value: { ...base, timeout: 30, setup: { commands: [`"${process.execPath}" "${waitSetup}"`] }, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  const dl = Date.now() + 10000;
  while (!existsSync(markFile) && Date.now() < dl) await new Promise((r) => setTimeout(r, 30));
  acSetup.abort();
  const rSetupCancel = await pendingSetup;
  assert.equal((await readRun(root, rSetupCancel.id)).status, 'cancelled');

  // 10. Señal ya abortada antes de empezar → cancelada con 0 intentos.
  const ac = new AbortController();
  ac.abort();
  const r6 = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(envScript), signal: ac.signal, now: NOW,
    value: { ...base, cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  const run6 = await readRun(root, r6.id);
  assert.equal(run6.status, 'cancelled');
  assert.equal(run6.trials.length, 0);
});

test('R13, R19: runEval y scoreSession rechazan un almacén de corridas inseguro (enlace simbólico)', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-run-unsafe-');
  const outside = await tempDir(t, 'chalc-044-run-unsafe-out-');
  await mkdir(join(root, '.chalc', 'evals-out'), { recursive: true });
  await symlink(outside, join(root, '.chalc', 'evals-out', 'runs'));
  const item = { kind: 'skill', id: 'x', paths: ['.claude/skills/x/SKILL.md'] };
  const val = { name: 'e', type: 'capability', target: 'skill:x', cases: [{ name: 'c', prompt: 'p', checks: [{ id: 'd', kind: 'diff-empty' }] }] };
  await assert.rejects(() => runEval({ root, evalFile: 'e', value: val, item, assistant: assistantFor('claude') }), /Could not create eval run/);
  assert.deepEqual(await scoreSession({ root, evalFile: 'e', value: val, target: { kind: 'skill', id: 'x' }, sessionDir: root }), { ok: false, reason: 'unsafe' });
});

test('R13: el plazo mata también al proceso nieto del asistente (árbol completo en POSIX)', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-run-tree-');
  const tools = await tempDir(t, 'chalc-044-run-tree-tools-');
  const pidFile = join(tools, 'grandchild.pid');
  const childJs = join(tools, 'nieto.cjs');
  const parentJs = join(tools, 'padre.cjs');
  await writeFile(childJs, 'setInterval(() => {}, 1000);\n');
  await writeFile(parentJs, `const { spawn } = require('node:child_process'); const { writeFileSync } = require('node:fs'); const c = spawn(process.execPath, [${JSON.stringify(childJs)}], { stdio: 'inherit' }); writeFileSync(${JSON.stringify(pidFile)}, String(c.pid)); setInterval(() => {}, 1000);\n`);
  await writeFiles(root, { '.claude/skills/x/SKILL.md': '---\nname: x\n---\nx' });
  const item = { kind: 'skill', id: 'x', paths: ['.claude/skills/x/SKILL.md'] };
  const { id } = await runEval({
    root, evalFile: 'e', item, assistant: scriptedAssistant(parentJs), now: NOW,
    value: { name: 'n', type: 'capability', target: 'skill:x', trials: 1, timeout: 1, cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'd', kind: 'diff-empty' }] }] }
  });
  const trial = (await readRun(root, id)).trials[0];
  assert.deepEqual(trial.results, [{ id: 'timeout', kind: 'timeout', status: 'fail', detail: 'timeout' }]);
  const grandchildPid = Number((await readFile(pidFile, 'utf8')).trim());
  const alive = () => { try { process.kill(grandchildPid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
  const deadline = Date.now() + 10000;
  while (alive() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  assert.equal(alive(), false, 'el proceso nieto del asistente sigue vivo tras el plazo');
});

test('R13: watchCancel detiene la corrida cuando aparece la marca <id>.cancel', NO_WIN, async (t) => {
  const root = await tempDir(t, 'chalc-044-watch-');
  const tools = await tempDir(t, 'chalc-044-watch-tools-');
  const hang = join(tools, 'hang.cjs');
  await writeFile(hang, 'setInterval(() => {}, 1000); process.stdin.resume();\n');
  await writeFiles(root, { '.claude/skills/x/SKILL.md': '---\nname: x\n---\nx' });
  const item = { kind: 'skill', id: 'x', paths: ['.claude/skills/x/SKILL.md'] };
  const value = { name: 'n', type: 'capability', target: 'skill:x', trials: 2, timeout: 60, cases: [{ name: 'a', prompt: 'P', checks: [{ id: 'd', kind: 'diff-empty' }] }] };

  const pending = runEval({ root, evalFile: 'e', value, item, assistant: scriptedAssistant(hang), watchCancel: true, now: NOW });
  const runsDir = join(root, '.chalc', 'evals-out', 'runs');
  const deadline = Date.now() + 15000;
  let runId = '';
  while (!runId && Date.now() < deadline) {
    const files = existsSync(runsDir) ? (await readdir(runsDir)).filter((n) => n.endsWith('.json')) : [];
    runId = files[0]?.replace(/\.json$/, '') ?? '';
    if (!runId) await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(runId);
  await writeFile(join(runsDir, `${runId}.cancel`), '1');
  const { id } = await pending;
  assert.equal((await readRun(root, id)).status, 'cancelled');
});

test('R11: prepareSession y scoreSession — nombres duplicados/reservados, instantánea guardada, setup fallido y carpetas faltantes', async (t) => {
  const root = await tempDir(t, 'chalc-044-sess-mut-');
  await writeFiles(root, { 'base.txt': 'original' });
  const out = await tempDir(t, 'chalc-044-sess-out-');
  const val = {
    name: 's', type: 'capability', target: 'skill:x',
    setup: { files: { 'init.txt': 'v1' } },
    cases: [
      { name: 'CON', prompt: 'p1', checks: [{ id: 'orig', kind: 'file-unchanged', path: 'base.txt' }, { id: 'u', kind: 'file-unchanged', path: 'init.txt' }] },
      { name: 'CON', prompt: 'p2', checks: [{ id: 'u', kind: 'file-unchanged', path: 'init.txt' }] },
      { name: 'CON', prompt: 'p3', checks: [{ id: 'u', kind: 'file-unchanged', path: 'init.txt' }] },
      { name: '...a..b/c', prompt: 'p4', checks: [{ id: 'u', kind: 'file-unchanged', path: 'init.txt' }] },
      { name: 'myCON', prompt: 'p5', checks: [{ id: 'u', kind: 'file-unchanged', path: 'init.txt' }] },
      { name: 'COM10', prompt: 'p6', checks: [{ id: 'u', kind: 'file-unchanged', path: 'init.txt' }] },
      { name: '...', prompt: 'p7', checks: [{ id: 'u', kind: 'file-unchanged', path: 'init.txt' }] }
    ]
  };
  const emptyPrep = await prepareSession({ root, value: null, outDir: await tempDir(t, 'chalc-044-sess-empty-') });
  assert.deepEqual(emptyPrep, { ok: true, cases: [] });

  const prep = await prepareSession({ root, value: val, outDir: out });
  assert.deepEqual(prep, { ok: true, cases: ['case-CON', 'case-CON-2', 'case-CON-3', 'a..b-c', 'myCON', 'COM10', 'case'] });
  assert.ok((await readFile(join(out, 'case-CON', 'TASK.md'), 'utf8')).startsWith('# Task: CON'));

  // Con .chalc-session.json presente, `base.txt` (archivo del proyecto, no en setup.files) pasa `file-unchanged`.
  const scoredWithMeta = await scoreSession({ root, evalFile: 'e', value: val, target: { kind: 'skill', id: 'x' }, sessionDir: out, now: NOW });
  assert.equal(scoredWithMeta.ok, true);
  const runMeta = await readRun(root, scoredWithMeta.id);
  assert.equal(runMeta.status, 'done');
  assert.equal(runMeta.passRate, 1);
  assert.equal(runMeta.trials[0].variant, 'with');
  assert.deepEqual(runMeta.trials[0].trajectory, { output: null, skills: null, agents: null, tools: null, turns: null, durationMs: null, usage: null, costUsd: null, faults: [] });
  assert.equal(runMeta.trials[0].results.find((r) => r.id === 'orig').status, 'pass');

  // Con .chalc-session.json inválido (`null`, `cases` no-objeto) y una carpeta faltante: respaldo usa setup.files (`u` pasa) y la ausente es env-error.
  await writeFile(join(out, '.chalc-session.json'), 'null');
  await rm(join(out, 'case-CON-2'), { recursive: true, force: true });
  const scored = await scoreSession({ root, evalFile: 'e', value: val, target: { kind: 'skill', id: 'x' }, sessionDir: out });
  assert.equal(scored.ok, true);
  const run = await readRun(root, scored.id);
  assert.equal(run.trials[0].results.find((r) => r.id === 'orig').status, 'fail', 'sin instantánea guardada solo se conoce setup.files');
  assert.equal(run.trials[0].results.find((r) => r.id === 'u').status, 'pass', 'fallbackInitial proviene de setup.files');
  assert.equal(run.trials[1].outcome, 'env-error');
  assert.equal(run.trials[1].case, 'CON');
  assert.equal(run.trials[1].variant, 'with');
  assert.deepEqual(run.trials[1].results, [{ id: 'session', kind: 'env', status: 'env-error', detail: 'missing-case-dir' }]);

  await writeFile(join(out, '.chalc-session.json'), '{"cases":"no"}');
  const scoredStr = await scoreSession({ root, evalFile: 'e', value: val, target: { kind: 'skill', id: 'x' }, sessionDir: out, now: NOW });
  assert.equal((await readRun(root, scoredStr.id)).trials[0].results.find((r) => r.id === 'u').status, 'pass');

  // prepareSession sin `setup` funciona limpiamente.
  const noSetupPrep = await prepareSession({ root, outDir: await tempDir(t, 'chalc-044-sess-nosetup-'), value: { cases: [{ name: 'a', prompt: 'p', checks: [] }] } });
  assert.deepEqual(noSetupPrep, { ok: true, cases: ['a'] });

  // setup.files inseguro y setup.commands que falla hacen fallar prepareSession con detalle exacto.
  const out2 = await tempDir(t, 'chalc-044-sess-fail-');
  assert.deepEqual(await prepareSession({ root, outDir: out2, value: { ...val, setup: { files: { CON: 'x' } } } }), { ok: false, reason: 'setup-files', cases: [] });
  const out3 = await tempDir(t, 'chalc-044-sess-fail2-');
  const badPrep = await prepareSession({ root, outDir: out3, value: { ...val, setup: { commands: ['comando-inexistente-chalc-044'] } } });
  assert.equal(badPrep.ok, false);
  assert.deepEqual(badPrep.cases, []);
  assert.match(badPrep.reason, /^exit \d+$/);

  // scoreSession sin `setup` usa `{}` como respaldo y JSON corrupto en .chalc-session.json se tolera.
  await writeFile(join(out, '.chalc-session.json'), '{roto');
  const noSetup = await scoreSession({ root, evalFile: 'e', value: { cases: [{ name: 'CON', prompt: 'p', checks: [{ id: 'd', kind: 'file-exists', path: 'base.txt' }] }] }, target: { kind: 'skill', id: 'x' }, sessionDir: out, now: NOW });
  assert.equal(noSetup.ok, true);
  assert.equal((await readRun(root, noSetup.id)).trials[0].outcome, 'pass');
});

// ── CLI run & session (evals.mjs) ───────────────────────────────────────────────────────────────────

test('R11, R12: CLI run y session — errores de uso, modelo, --yes con asistente inyectado y carpeta ocupada', async (t) => {
  const root = await tempDir(t, 'chalc-044-cli-mut-');
  const tools = await tempDir(t, 'chalc-044-cli-tools-');
  const fake = join(tools, 'fake.cjs');
  await writeFile(fake, 'process.stdin.resume(); process.stdin.on("end", () => console.log(JSON.stringify({ type: "result", result: "ok", num_turns: 1, total_cost_usd: 0.01 })));\n');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }),
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/x/SKILL.md': '---\nname: x\n---\nx',
    'evals/x/a.eval.json': JSON.stringify({
      name: 'a', type: 'capability', target: 'x', trials: 1,
      cases: [{ name: 'c', prompt: 'P', checks: [{ id: 'o', kind: 'output-contains', text: 'ok' }] }]
    }),
    'evals/x/bad.eval.json': '{roto'
  });

  const cli = async (args, extra = {}) => {
    const lines = [];
    const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, write: (l) => lines.push(l), now: NOW, ...extra });
    return { code, text: lines.join('\n') };
  };

  const noArg = await cli(['run']);
  assert.deepEqual([noArg.code, noArg.text], [1, MESSAGES.es.usage]);
  const badEval = await cli(['run', 'evals/x/bad.eval.json']);
  assert.equal(badEval.code, 1);
  assert.ok(badEval.text.includes('evals/x/bad.eval.json'));

  for (const badSess of [['session', 'otra', 'evals/x/a.eval.json', '--out', 'x'], ['session', 'prepare', '--out', 'x'], ['session', 'prepare', 'evals/x/a.eval.json'], ['session', 'score', 'evals/x/a.eval.json']]) {
    const res = await cli(badSess);
    assert.deepEqual([res.code, res.text], [1, MESSAGES.es.usage], badSess.join(' '));
  }
  assert.equal((await cli(['session', 'prepare', 'evals/x/bad.eval.json', '--out', await tempDir(t, 'chalc-044-cli-badeval-')])).code, 1);

  // Plan con --model muestra el modelo; --yes sin binario en PATH sugiere modo sesión; --yes con asistente inyectado corre.
  const planOut = await cli(['run', 'evals/x/a.eval.json', '--model', 'sonnet-x']);
  assert.equal(planOut.code, 0);
  assert.ok(planOut.text.includes('sonnet-x'));

  const missingBin = await cli(['run', 'evals/x/a.eval.json', '--yes'], { env: {} });
  assert.equal(missingBin.code, 1);
  assert.ok(missingBin.text.includes(MESSAGES.es.useSessionMode));

  const realRun = await cli(['run', 'evals/x/a.eval.json', '--yes'], { assistant: scriptedAssistant(fake) });
  assert.equal(realRun.code, 0, realRun.text);
  assert.ok(realRun.text.includes('(done)') && realRun.text.includes('100 %'), realRun.text);

  // Tras la corrida con coste, el plan ya estima un coste en dólares en vez de desconocido.
  const planWithCost = await cli(['run', 'evals/x/a.eval.json']);
  assert.equal(planWithCost.code, 0);
  assert.ok(planWithCost.text.includes('$0.0100'), planWithCost.text);

  // --yes con elemento inexistente en el inventario devuelve código 1.
  await writeFiles(root, {
    'evals/x/ghost.eval.json': JSON.stringify({ name: 'g', type: 'capability', target: 'fantasma', trials: 1, cases: [{ name: 'c', prompt: 'P', checks: [{ id: 'd', kind: 'diff-empty' }] }] }),
    'evals/x/unsafe-setup.eval.json': JSON.stringify({ name: 'u', type: 'capability', target: 'x', setup: { files: { CON: 'x' } }, cases: [{ name: 'c', prompt: 'P', checks: [{ id: 'd', kind: 'diff-empty' }] }] })
  });
  const ghostRes = await cli(['run', 'evals/x/ghost.eval.json', '--yes'], { assistant: scriptedAssistant(fake) });
  assert.equal(ghostRes.code, 1);
  assert.ok(ghostRes.text.includes('fantasma'));

  // session prepare/score con target sin prefijo de tipo (encontrado en inventario y ausente) + mensajes visibles.
  const sOut = await tempDir(t, 'chalc-044-cli-sess-ok-');
  const prepOk = await cli(['session', 'prepare', 'evals/x/a.eval.json', '--out', sOut]);
  assert.equal(prepOk.code, 0);
  assert.ok(prepOk.text.includes(MESSAGES.es.sessionPrepared(1, sOut)));
  const scoreOk = await cli(['session', 'score', 'evals/x/a.eval.json', '--dir', sOut]);
  assert.equal(scoreOk.code, 0);
  assert.ok(scoreOk.text.includes('desconocido'));
  const ghostOut = await tempDir(t, 'chalc-044-cli-sess-ghost-');
  await cli(['session', 'prepare', 'evals/x/ghost.eval.json', '--out', ghostOut]);
  const scoreGhost = await cli(['session', 'score', 'evals/x/ghost.eval.json', '--dir', ghostOut]);
  assert.equal(scoreGhost.code, 0);
  assert.ok(scoreGhost.text.includes('100 %'));
  const runsFiles = (await readdir(join(root, '.chalc', 'evals-out', 'runs'))).sort();
  const savedTargets = await Promise.all(runsFiles.map(async (f) => JSON.parse(await readFile(join(root, '.chalc', 'evals-out', 'runs', f), 'utf8')).target));
  assert.ok(savedTargets.some((tg) => tg.kind === 'skill' && tg.id === 'x'));
  assert.ok(savedTargets.some((tg) => tg.kind === '' && tg.id === 'fantasma'));

  // session prepare falla limpiamente con setup.files inseguro; rechaza carpeta ocupada.
  const failPrep = await cli(['session', 'prepare', 'evals/x/unsafe-setup.eval.json', '--out', await tempDir(t, 'chalc-044-cli-sess-fail-')]);
  assert.equal(failPrep.code, 1);
  assert.ok(failPrep.text.includes(MESSAGES.es.sessionFailed('setup-files')));

  const busy = await tempDir(t, 'chalc-044-cli-busy-');
  await writeFile(join(busy, 'algo.txt'), 'ya existe');
  const busyRes = await cli(['session', 'prepare', 'evals/x/a.eval.json', '--out', busy]);
  assert.equal(busyRes.code, 1);
  assert.ok(busyRes.text.includes(MESSAGES.es.notEmpty(busy)));

  // .chalc.json ausente, roto o con target no-string → sugiere modo sesión.
  for (const content of [null, '{roto', JSON.stringify({ target: 123 })]) {
    if (content === null) await rm(join(root, '.chalc.json'));
    else await writeFile(join(root, '.chalc.json'), content);
    const badCfg = await cli(['run', 'evals/x/a.eval.json']);
    assert.equal(badCfg.code, 1);
    assert.ok(badCfg.text.includes(MESSAGES.es.useSessionMode));
  }
});

test('R9, R10, R17a: solo delegaciones válidas y motivos de error saneados y acotados', () => {
  const a = assistantFor('claude');
  const tool = (name, subagent_type) => ({ type: 'tool_use', name, input: { subagent_type } });
  const content = [tool('Bash', 'no'), tool('Agent', ''), tool('Task', 9), { type: 'tool_use', name: 'Agent' },
    tool('Task', 'one'), tool('Agent', 'two')];
  const event = (result, is_error = true) => j({ type: 'result', result, is_error });
  const tr = a.parse([j({ type: 'assistant', message: { content } }), event('ok', 'true'), event('ok', false)]);
  assert.deepEqual(tr.agents, ['one', 'two']);
  assert.deepEqual(tr.faults, []);
  assert.deepEqual(a.parse([event(123)]).faults, ['assistant-error']);
  const error = a.parse([event('  Not logged in\x1b\n\u202e  ')]);
  assert.deepEqual(error.faults, ['assistant-error: Not logged in\\x1b\\x0a\\u202e']);
  assert.deepEqual(a.parse([event('\n'.repeat(3) + 'x' + '\x1b'.repeat(300))]).faults, ['assistant-error: ' + ('x' + '\\x1b'.repeat(300)).slice(0, 240)]);
  assert.deepEqual(a.parse([event(' '.repeat(10) + 'a'.repeat(600))]).faults, ['assistant-error: ' + 'a'.repeat(230)]);
});

test('R17a, R18: is_error con salida 0 no puntúa el near-miss ni invoca al juez y se conserva el motivo', async (t) => {
  const root = await tempDir(t);
  const tools = await tempDir(t);
  const fake = join(tools, 'assistant.cjs');
  await writeFile(fake, 'console.log(JSON.stringify({type:"result", is_error:true, result:"Not logged in"}));\n');
  const assistant = scriptedAssistant(fake);
  const calls = [];
  const cmd = assistant.command;
  assistant.command = (args) => { calls.push(args.prompt); return cmd(args); };
  const checks = [{ id: 'quiet', kind: 'agent-used', agent: 'a', used: false }, { id: 'judge', kind: 'judge', scoring: 'binary' }];
  const value = { cases: [{ name: 'near-miss', prompt: 'Q', checks }] };
  const { id } = await runEval({ root, evalFile: 'e', item: { kind: 'agent', id: 'a' }, assistant, value });
  const run = await readRun(root, id);
  assert.deepEqual(calls, ['Q']);
  assert.equal(run.passRate, null);
  assert.equal(run.trials[0].outcome, 'env-error');
  assert.deepEqual(run.trials[0].results, [{ id: 'assistant-fault', kind: 'env', status: 'env-error', detail: 'assistant-error: Not logged in' }]);
});

test('R10, R15: una trayectoria ausente no demuestra que el agente no se haya usado', async () => {
  const checks = [{ kind: 'agent-used', id: 'a', agent: 'review', used: false }];
  for (const trajectory of [null, {}, { agents: 'review' }]) {
    assert.deepEqual(await runCaseChecks({ checks, trajectory }),
      [{ kind: 'agent-used', id: 'a', status: 'unsupported', detail: 'agents' }]);
  }
  const result = async (agents) => (await runCaseChecks({ checks, trajectory: { agents } }))[0];
  assert.equal((await result([])).status, 'pass');
  assert.deepEqual(await result(['review']), { kind: 'agent-used', id: 'a', status: 'fail', detail: 'review' });
});

test('R17a: un adaptador sin lista de faults sigue puntuando las respuestas válidas', async (t) => {
  const root = await tempDir(t);
  const assistant = { id: 'fake', command: () => ({ file: process.execPath, args: ['--version'] }), parse: () => ({ output: 'ok' }) };
  const checks = [{ id: 'response', kind: 'output-contains', text: 'ok' }];
  const value = { cases: [{ name: 'case', prompt: 'Q', checks }] };
  const { id } = await runEval({ root, evalFile: 'e', item: { kind: 'agent', id: 'a' }, assistant, value });
  assert.equal((await readRun(root, id)).passRate, 1);
});
