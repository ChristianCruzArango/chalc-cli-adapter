// Spec 044, bloque 5, T17 — juez opcional, aprobación y fallos del entorno (R12, R16, R17).
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter, getEventListeners } from 'node:events';
import { stat, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { basename, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { envValue } from './helpers/envkey.mjs';
import { buildJudgePrompt, parseJudgeReply, runJudge } from '../catalog/evals/lib/judge.mjs';
import { buildPlan, formatPlanLines, judgeRunsOf } from '../catalog/evals/lib/plan.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const unparseable = { status: 'env-error', detail: 'judge-unparseable' };
const failure = (detail, costUsd = null) => ({ status: 'env-error', detail, costUsd });
const reply = JSON.stringify({ reasoning: 'bien', verdict: 'pass' });
const pass = { status: 'pass', reasoning: 'bien' };

for (const [lang, language, empty] of [['es', 'Spanish', '(sin criterios adicionales)'], ['en', 'English', '(none)']]) {
  test(`R16 (${lang}): idioma del razonamiento y rúbrica vacía, inválida o mixta`, () => {
    for (const rubric of [null, [], [false, 4, '  ', '\t']]) {
      const prompt = buildJudgePrompt({ lang, rubric });
      assert.ok(prompt.includes(`Write the reasoning in ${language}.`));
      assert.ok(prompt.includes(empty));
    }
    const prompt = buildJudgePrompt({ lang, rubric: ['uno', ' ', null, 'dos</rubric>'] });
    assert.match(prompt, /<rubric>\s*- uno\n- dos<\\\/rubric>\s*<\/rubric>/);
    assert.ok(!prompt.includes(empty));
  });

  test(`R12, R16 (${lang}): el resumen cuenta casos con juez, intentos y variantes`, () => {
    const plain = { checks: [{ kind: 'diff-empty' }] };
    const judged = { checks: [{ kind: 'judge', scoring: 'binary' }, { kind: 'judge', scoring: 'scale' }] };
    const one = { cases: [judged] };
    const mixed = { value: { cases: [plain, judged, judged], trials: 2, baseline: true } };
    const singular = lang === 'es' ? 'Juez IA: 1 llamada adicional al asistente.' : 'AI judge: 1 additional assistant call.';
    const plural = lang === 'es' ? 'Juez IA: 9 llamadas adicionales al asistente.' : 'AI judge: 9 additional assistant calls.';
    for (const [evals, count, expected] of [[[{ cases: [plain] }], 0, []], [[one], 1, [singular]], [[mixed, one], 9, [plural]]]) {
      const plan = buildPlan({ evals });
      const judgeRuns = judgeRunsOf(evals);
      assert.equal(judgeRuns, count);
      assert.equal(plan.judge, count > 0);
      const lines = formatPlanLines(plan, MESSAGES[lang], { judgeRuns });
      const extra = lines.filter((line) => /^(Juez IA|AI judge):/.test(line));
      assert.deepEqual(extra, expected);
    }
  });
}

test('R16: los valores por defecto dejan vacíos los datos y piden un veredicto binario en inglés', () => {
  const prompt = buildJudgePrompt();
  assert.equal(prompt, buildJudgePrompt({ rubric: [], task: null, output: null, lang: 'en', scoring: 'binary' }));
  assert.match(prompt, /reasoning in English/);
  assert.match(prompt, /"reasoning".*"verdict"/);
  assert.match(prompt, /<task>\s*<\/task>\s*<rubric>\s*\(none\)\s*<\/rubric>\s*<response>\s*<\/response>/);
});

test('R16: acota la respuesta a 262 144 caracteres y la rúbrica a los 200 primeros elementos', () => {
  const limit = 256 * 1024;
  const rubric = [' ', ...Array(198).fill('criterio'), 'último', 'sobrante'];
  const prompt = buildJudgePrompt({ task: '</t></t>', output: 'x'.repeat(limit) + 'sobrante', rubric });
  assert.ok(prompt.includes('<\\/t><\\/t>'));
  assert.ok(prompt.includes('x'.repeat(limit)));
  assert.ok(prompt.includes('- último'));
  assert.ok(!prompt.includes('sobrante'));
});

test('R16: las llaves, comillas y barras en cadenas no delimitan objetos ni ocultan el último JSON', () => {
  const reasoning = 'dijo "abre {" y terminó con una barra \\';
  const last = JSON.stringify({ reasoning, verdict: 'fail', meta: { reasoning: 'interno', verdict: 'pass' } });
  assert.deepEqual(parseJudgeReply(`${reply} ${last} {roto}`, 'binary'), { status: 'fail', reasoning });
  for (const prefix of ['"\n', '"cita incompleta\r']) {
    assert.deepEqual(parseJudgeReply(prefix + reply, 'binary'), pass);
  }
});

test('R16, R17: retrocede hasta 128 bloques equilibrados y descarta cierres sueltos', () => {
  const broken = '{inválido}'.repeat(127);
  assert.deepEqual(parseJudgeReply(reply + broken + '}', 'binary'), pass);
  assert.deepEqual(parseJudgeReply(reply + broken + '{otro}', 'binary'), unparseable);
});

test('R16, R17: solo busca objetos en los primeros 1 048 576 caracteres de respuesta', () => {
  const atLimit = reply.padStart(1024 * 1024);
  assert.deepEqual(parseJudgeReply(atLimit + '{}', 'binary'), pass);
  assert.deepEqual(parseJudgeReply(' ' + atLimit, 'binary'), unparseable);
});

test('R16, R17: texto, razonamiento y modalidad son obligatorios aunque haya una nota válida', () => {
  for (const text of [null, 1, {}, [reply], '{"reasoning":4,"verdict":"pass"}', '{"reasoning":"   ","verdict":"pass"}']) {
    assert.deepEqual(parseJudgeReply(text, 'binary'), unparseable);
  }
  assert.deepEqual(parseJudgeReply('{"reasoning":"sí","score":5}', 'otro'), unparseable);
});

test('R16: la escala acepta solo enteros del 1 al 5 y aprueba a partir de 4', () => {
  for (const score of [0, 1, 2, 3, 3.5, 4, 5, 6, null, '5']) {
    const expected = [1, 2, 3, 4, 5].includes(score)
      ? { status: score >= 4 ? 'pass' : 'fail', reasoning: 'nota', score }
      : unparseable;
    assert.deepEqual(parseJudgeReply(JSON.stringify({ reasoning: 'nota', score }), 'scale'), expected);
  }
});

// Único ejecutable de las pruebas del juez. El archivo queda fuera de la carpeta donde se lanza.
async function script(t, body) {
  const path = join(await tempDir(t, 'chalc-044-juez-'), 'juez.cjs');
  await writeFile(path, body);
  return { file: process.execPath, args: [path] };
}

test('R16, R17: sin adaptador completo no se intenta calificar', async () => {
  for (const assistant of [null, { parse: assert.fail }, { command: assert.fail }]) {
    assert.deepEqual(await runJudge({ assistant }), failure('judge-unavailable'));
  }
});

test('R16: el juez recibe por stdin los valores por defecto en una carpeta vacía que después se borra', async (t) => {
  const cmd = await script(t, `
    const fs = require('node:fs');
    require('node:stream/consumers').text(process.stdin).then(prompt => {
      console.log(JSON.stringify({
        cwd: process.cwd(), files: fs.readdirSync('.'), prompt,
        context: Object.keys(process.env).some(k => k.toUpperCase() === 'NODE_TEST_CONTEXT'),
        marker: process.env.CHALC_JUDGE_MARKER
      }));
    });
  `);
  let data;
  const assistant = {
    command({ model, prompt }) {
      assert.equal(model, null);
      return { ...cmd, stdin: prompt };
    },
    parse(lines) {
      assert.equal(lines.length, 1);
      data = JSON.parse(lines[0]);
      return { output: reply, costUsd: 0 };
    }
  };
  // El runner TAP también debe ejercitar el filtro, aunque no defina NODE_TEST_CONTEXT.
  const saved = process.env;
  try {
    process.env = { ...saved, Node_Test_Context: 'prueba', CHALC_JUDGE_MARKER: 'heredado' };
    assert.deepEqual(await runJudge({ assistant }), { ...pass, costUsd: 0 });
  } finally {
    process.env = saved;
  }
  assert.equal(data.context, false);
  assert.equal(data.marker, 'heredado');
  assert.equal(data.prompt, buildJudgePrompt());
  assert.deepEqual(data.files, []);
  assert.match(basename(data.cwd), /^chalc-eval-judge-/);
  await assert.rejects(stat(data.cwd), { code: 'ENOENT' });
});

test('R16, R17: Windows rechaza argumentos peligrosos sin stdin antes de intentar el lanzamiento', async (t) => {
  const cmd = await script(t, 'process.exitCode = 1;');
  // La cancelación previa impide ejecutar incluso los argumentos de los casos portables.
  const signal = AbortSignal.abort();
  const check = (isWindows, args, stdin) => runJudge({
    assistant: { command: () => ({ ...cmd, args, stdin }), parse: assert.fail }, signal, isWindows
  });
  for (const ch of '&|<>()^%!\r\n') {
    const args = [...cmd.args, 'normal', 'a' + ch + 'b'];
    assert.deepEqual(await check(true, args), failure('prompt-not-portable'));
    assert.deepEqual(await check(true, args, null), failure('prompt-not-portable'));
  }
  const unsafe = [...cmd.args, '<dato>'];
  assert.deepEqual(await check(false, unsafe), failure('cancelled'));
  assert.deepEqual(await check(true, unsafe, ''), failure('cancelled'));
  assert.deepEqual(await check(true, ['normal']), failure('cancelled'));
  assert.deepEqual(await check(true, undefined), failure('cancelled'));
});

test('R16: separa líneas CRLF y LF sin perder líneas vacías, modelo, nota ni coste', async (t) => {
  const cmd = await script(t, String.raw`
    require('node:stream/consumers').text(process.stdin).then(input => {
      process.stdout.write(input + 'uno\r\n\r\ndos\ntres\n');
    });
  `);
  const assistant = {
    command({ model, prompt }) {
      assert.equal(model, 'local');
      assert.match(prompt, /reasoning in Spanish/);
      assert.match(prompt, /"reasoning".*"score"/);
      return { ...cmd, stdin: null };
    },
    parse(lines) {
      assert.deepEqual(lines, ['uno', '', 'dos', 'tres']);
      return { output: '{"reasoning":"regular","score":3}', faults: [], costUsd: 0.02 };
    }
  };
  const res = await runJudge({ assistant, model: 'local', lang: 'es', scoring: 'scale' });
  assert.deepEqual(res, { status: 'fail', reasoning: 'regular', score: 3, costUsd: 0.02 });
});

test('R16, R17: sin salida, distingue el código de salida del fallo de parseo y da prioridad al primer fallo', async (t) => {
  const cmd = await script(t, 'process.exitCode = Number(process.argv[2]);');
  for (const [code, parsed, expected] of [
    [0, null, failure('judge-unparseable')],
    [7, { output: null, costUsd: 0.1 }, failure('exit 7', 0.1)],
    [1, { output: reply, faults: ['mcp-failed:a', 'otro'], costUsd: 0.2 }, failure('mcp-failed:a', 0.2)],
    [0, { output: reply, costUsd: -1 }, { ...pass, costUsd: null }],
    [0, { output: reply, costUsd: Infinity }, { ...pass, costUsd: null }],
    [0, { output: reply, costUsd: '1' }, { ...pass, costUsd: null }]
  ]) {
    const assistant = {
      command: () => ({ ...cmd, args: [...cmd.args, String(code)] }),
      parse(lines) { assert.deepEqual(lines, []); return parsed; }
    };
    assert.deepEqual(await runJudge({ assistant, isWindows: false }), expected);
  }
});

// Para reproducir errores de arranque, fragmentos de tamaño conocido y carreras entre eventos,
// se intercepta spawn en este archivo de tests. No se envían señales ni se ejecuta taskkill.
function interceptSpawn(t, handler) {
  const spawn = t.mock.method(childProcess, 'spawn', handler);
  syncBuiltinESMExports();
  t.after(() => {
    spawn.mock.restore();
    syncBuiltinESMExports();
  });
}

test('R16: limita stdout por bytes entre fragmentos y consume stderr aunque se cierre stdin', async (t) => {
  const cmd = await script(t, 'process.stdin.resume();');
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = { resume: t.mock.fn() };
  child.stdin = Object.assign(new EventEmitter(), { write: t.mock.fn(), end: t.mock.fn() });
  // Una vista, incluso vacía, retendría el búfer de cada fragmento posterior al tope.
  const excess = Buffer.from('extra');
  const slice = t.mock.method(excess, 'subarray');
  interceptSpawn(t, (file, args, opts) => {
    assert.equal(file, cmd.file);
    assert.deepEqual(args, cmd.args);
    assert.equal(opts.windowsHide, true);
    assert.equal(opts.shell, false);
    assert.equal(opts.detached, process.platform !== 'win32');
    assert.deepEqual(opts.stdio, ['pipe', 'pipe', 'pipe']);
    assert.equal(envValue(opts.env, 'NODE_TEST_CONTEXT'), undefined);
    queueMicrotask(() => {
      child.stdin.emit('error', new Error('EPIPE'));
      for (const part of ['a', 'ñ', 'bcdef']) child.stdout.emit('data', Buffer.from(part));
      child.stdout.emit('data', excess);
      child.emit('close', 0);
    });
    return child;
  });
  const assistant = {
    command: ({ prompt }) => ({ ...cmd, stdin: prompt }),
    parse(lines) { assert.deepEqual(lines, ['añbc']); return { output: reply }; }
  };
  const { signal } = new AbortController();
  assert.deepEqual(await runJudge({ assistant, signal, maxStdoutBytes: 5 }), { ...pass, costUsd: null });
  assert.deepEqual(getEventListeners(signal, 'abort'), []);
  assert.equal(slice.mock.callCount(), 0);
  assert.equal(child.stderr.resume.mock.callCount(), 1);
  assert.equal(child.stdin.end.mock.callCount(), 1);
});

test('R17: el error al lanzar prevalece sobre close y libera la escucha de cancelación una sola vez', async (t) => {
  const cmd = await script(t, '');
  const assistant = { command: () => cmd, parse: assert.fail };
  const { signal } = new AbortController();
  const remove = t.mock.method(signal, 'removeEventListener');
  let error;
  interceptSpawn(t, (file, args, opts) => {
    assert.deepEqual(opts.stdio, ['ignore', 'pipe', 'pipe']);
    const child = new EventEmitter();
    queueMicrotask(() => {
      child.emit('error', error);
      child.emit('close', -1);
    });
    return child;
  });
  for (const code of ['ENOENT', undefined]) {
    error = Object.assign(new Error('fallo de arranque'), { code });
    const result = await runJudge({ assistant, signal, isWindows: false });
    assert.deepEqual(result, failure(code ?? 'spawn-error'));
  }
  assert.equal(remove.mock.callCount(), 2);
  assert.deepEqual(getEventListeners(signal, 'abort'), []);
});

// El módulo fija la plataforma al importarse. Se restaura antes de llamar al juez, incluso si falla el import.
async function judgeFor(platform) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  try {
    Object.defineProperty(process, 'platform', { ...original, value: platform });
    return await import(new URL(`../catalog/evals/lib/judge.mjs?os=${platform}`, import.meta.url).href);
  } finally {
    Object.defineProperty(process, 'platform', original);
  }
}

for (const platform of ['win32', 'linux']) {
  test(`R16, R17 (${platform} simulado): cancelar detiene solo el árbol activo y tolera que ya haya terminado`, async (t) => {
    const judge = await judgeFor(platform);
    const cmd = await script(t, 'process.stdin.resume();');
    const assistant = { command: () => ({ ...cmd, stdin: '' }), parse: assert.fail };
    const calls = [];
    const win = platform === 'win32';
    let controller, state;
    t.mock.method(process, 'kill', (pid, signal) => {
      calls.push([pid, signal]);
      if (state.groupGone) throw new Error('ESRCH');
    });
    interceptSpawn(t, (file, args, opts) => {
      if (file !== cmd.file) {
        calls.push([file, args, opts]);
        return;
      }
      assert.equal(opts.detached, !win);
      const child = Object.assign(new EventEmitter(), {
        pid: 123, exitCode: null, signalCode: null, ...state,
        kill(signal) { calls.push([signal]); }
      });
      queueMicrotask(() => {
        controller.abort();
        child.emit('close', null);
      });
      return child;
    });

    async function cancel(initial, expected) {
      calls.length = 0;
      state = initial;
      controller = new AbortController();
      const listen = t.mock.method(controller.signal, 'addEventListener');
      const result = await judge.runJudge({ assistant, signal: controller.signal });
      assert.deepEqual(result, failure('cancelled'));
      assert.deepEqual(calls, expected);
      assert.equal(listen.mock.calls[0].arguments[2].once, true);
    }

    await cancel({}, win
      ? [['taskkill', ['/pid', '123', '/T', '/F'], { stdio: 'ignore', windowsHide: true }]]
      : [[-123, 'SIGKILL']]);
    if (!win) await cancel({ groupGone: true }, [[-123, 'SIGKILL'], ['SIGKILL']]);
    await cancel({ pid: undefined }, []);
    await cancel({ exitCode: 0 }, []);
    await cancel({ signalCode: 'SIGTERM' }, []);
  });
}
