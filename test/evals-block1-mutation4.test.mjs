// Spec 044 (evals de las personalizaciones), Bloque 1 — refuerzo de mutación revisión 8 (R1e, R2q, R10c).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, symlink, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { treeDigest } from '../catalog/evals/lib/digest.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';
import { compare } from '../catalog/evals/lib/score.mjs';
import { main } from '../catalog/evals/evals.mjs';

const POSIX_ONLY = { skip: process.platform === 'win32' };
const TWENTY_MB = 20 * 1024 * 1024;

async function runCli(root, ...args) {
  const lines = [];
  const code = await main({
    argv: ['node', 'evals.mjs', ...args],
    cwd: root,
    write: (line) => lines.push(line),
    launch: async () => null
  });
  return { code, text: lines.join('\n'), lines };
}

test('R1e: .cursor/hooks.json ignora eventos no-array, claves prohibidas, hooks no-objeto y nunca se clasifica como managed-hook', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut4-cursor-');
  await writeFiles(root, {
    '.claude/settings.json': JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node .chalc/gate/guard.mjs' }] }]
      }
    }),
    '.cursor/hooks.json': JSON.stringify({
      version: 1,
      hooks: {
        PreToolUse: [{ command: 'echo cursor-override' }],
        beforeShellExecution: [{ command: 'node .chalc/gate/guard.mjs' }],
        notArray: { command: 'echo no' },
        nullVal: null,
        empty: [],
        ['__proto__']: [{ command: 'x' }],
        constructor: [{ command: 'y' }],
        prototype: [{ command: 'z' }]
      }
    })
  });

  const items = await inventory(root);
  const hooks = items.filter((item) => item.kind === 'hook');
  assert.deepEqual(hooks.map((h) => h.id), ['PreToolUse', 'beforeShellExecution']);

  const classified = await classify(items, { root });
  const byId = Object.fromEntries(classified.filter((i) => i.kind === 'hook').map((i) => [i.id, i]));
  // Evento compartido con Claude (donde solo hay comando de chalc) + Cursor: NO debe ocultarse como managed-hook.
  assert.deepEqual(byId.PreToolUse.assistants, ['claude', 'cursor']);
  assert.equal(byId.PreToolUse.origin, 'own');
  assert.equal(byId.PreToolUse.relevant, true);
  // Hook solo de Cursor aunque su comando coincida con uno de chalc: siempre propio.
  assert.deepEqual(byId.beforeShellExecution.assistants, ['cursor']);
  assert.equal(byId.beforeShellExecution.origin, 'own');
  assert.equal(byId.beforeShellExecution.relevant, true);

  // Casos donde `hooks` es array, primitivo o raíz no objeto → ignorados sin abortar.
  for (const payload of ['[]', '{"hooks":[]}', '{"hooks":"bad"}', '{"version":1}']) {
    const badRoot = await tempDir(t, 'chalc-044-mut4-cursor-shape-');
    await writeFiles(badRoot, { '.cursor/hooks.json': payload });
    assert.deepEqual((await inventory(badRoot)).filter((i) => i.kind === 'hook'), []);
  }
});

test('R1e: .cursor/hooks.json como enlace simbólico fuera del proyecto se ignora', POSIX_ONLY, async (t) => {
  const sandbox = await tempDir(t, 'chalc-044-mut4-cursor-sym-');
  const root = join(sandbox, 'proj');
  const outside = join(sandbox, 'outside.json');
  await mkdir(join(root, '.cursor'), { recursive: true });
  await writeFile(outside, JSON.stringify({ version: 1, hooks: { stop: [{ command: 'echo leak' }] } }));
  await symlink(outside, join(root, '.cursor', 'hooks.json'));
  assert.deepEqual((await inventory(root)).filter((i) => i.kind === 'hook'), []);
});

test('R2q: treeDigest respeta el tope exacto de 20 MB (≤ 20 MB devuelve huella, > 20 MB devuelve null) y recorre árboles anidados', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut4-bytes-');
  const exactDir = join(root, 'exact');
  const overDir = join(root, 'over');
  await mkdir(exactDir, { recursive: true });
  await mkdir(overDir, { recursive: true });

  const half = TWENTY_MB / 2;
  const f1 = join(exactDir, 'a.bin');
  const f2 = join(exactDir, 'b.bin');
  await writeFile(f1, '');
  await writeFile(f2, '');
  await truncate(f1, half);
  await truncate(f2, half);
  assert.match(await treeDigest(exactDir), /^[0-9a-f]{64}$/);

  const o1 = join(overDir, 'a.bin');
  const o2 = join(overDir, 'b.bin');
  await writeFile(o1, '');
  await writeFile(o2, '');
  await truncate(o1, half);
  await truncate(o2, half + 1);
  assert.equal(await treeDigest(overDir), null);

  // Árbol profundamente anidado (recorrido iterativo).
  const nested = join(root, 'nested');
  const segs = Array.from({ length: 40 }, (_, i) => `d${i}`);
  await mkdir(join(nested, ...segs), { recursive: true });
  await writeFile(join(nested, ...segs, 'leaf.txt'), 'ok');
  assert.equal(await treeDigest(nested), digestOf(`${segs.join('/')}/leaf.txt\n${digestOf('ok')}`));
});

test('R2q: treeDigest acepta exactamente 5 000 archivos y rechaza 5 001', async (t) => {
  const root = await tempDir(t, 'chalc-044-mut4-5k-');
  await mkdir(root, { recursive: true });
  for (let start = 0; start < 5000; start += 500) {
    const batch = [];
    for (let i = start; i < start + 500; i += 1) batch.push(writeFile(join(root, `f${i}.txt`), ''));
    await Promise.all(batch);
  }
  assert.match(await treeDigest(root), /^[0-9a-f]{64}$/);
  await writeFile(join(root, 'f5000.txt'), '');
  assert.equal(await treeDigest(root), null);
});

test('R10c: compare agrupa múltiples corridas en el mismo grupo y readRuns ignora líneas inválidas y no-objeto', async (t) => {
  const rows = compare([
    { label: 'b', case: 'c1', percent: 20 },
    { label: 'b', case: 'c1', percent: 50 },
    { label: 'b', case: 'c1', percent: 80 },
    { label: 'a', case: 'c2', percent: 100 }
  ]);
  assert.deepEqual(rows, [
    { label: 'a', case: 'c2', runs: 1, average: 100 },
    { label: 'b', case: 'c1', runs: 3, average: 50 }
  ]);

  const root = await tempDir(t, 'chalc-044-mut4-compare-');
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.chalc/evals-out/results.jsonl': [
      'null',
      '123',
      '"texto"',
      '["array"]',
      '{roto',
      JSON.stringify({ label: 'etiqueta-muy-larga-para-ancho', case: 'c1', percent: 40 }),
      JSON.stringify({ label: 'etiqueta-muy-larga-para-ancho', case: 'c1', percent: 60 }),
      ''
    ].join('\n')
  });
  const out = await runCli(root, 'compare');
  assert.equal(out.code, 0);
  assert.equal(out.lines.length, 2);
  assert.match(out.lines[1], /^etiqueta-muy-larga-para-ancho  c1    2         50 %$/);
});

test('R2h: un fallo inesperado al clasificar un elemento lo deja como catalog-modified sin abortar el resto', async () => {
  const items = [
    { kind: 'instructions', id: 'CLAUDE.md', name: 'CLAUDE.md', description: '', path: 'CLAUDE.md', assistants: ['claude'] },
    { kind: 'instructions', id: 'AGENTS.md', name: 'AGENTS.md', description: '', path: 'AGENTS.md', assistants: ['codex'] }
  ];
  const classified = await classify(items, {
    readText: async (rel) => {
      if (rel === 'CLAUDE.md') throw new Error('fallo inesperado');
      return '<!-- chalc:start -->\nbloque\n<!-- chalc:end -->\n';
    },
    overrides: { exclude: ['instructions:CLAUDE.md'] }
  });
  assert.equal(classified.length, 2);
  assert.equal(classified[0].origin, 'catalog-modified');
  assert.equal(classified[0].relevant, false);
  assert.equal(classified[0].reason, 'override-exclude');
  assert.equal(classified[1].origin, 'catalog-generic');
  assert.equal(classified[1].relevant, false);

  // Sin override queda relevante con motivo catalog-modified.
  const withoutOverride = await classify([items[0]], {
    readText: async () => { throw new Error('fallo inesperado'); }
  });
  assert.deepEqual(
    [withoutOverride[0].origin, withoutOverride[0].relevant, withoutOverride[0].reason],
    ['catalog-modified', true, 'catalog-modified']
  );
});
