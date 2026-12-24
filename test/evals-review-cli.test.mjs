// Spec 044 (evals de las personalizaciones), Bloque 1 — tests Red de los hallazgos de revisión
// sobre el CLI de inventario/relevancia e i18n (R4b, R27).
//
// Contratos fijados por estos tests sobre `catalog/evals/evals.mjs` y `catalog/evals/lib/i18n.mjs`:
// - R4b (desambiguación `kind:id` en CLI y atribución de corridas):
//   * `relevance --include|--exclude <id>` cuando `<id>` coincide con más de un `kind` en el inventario
//     (p. ej. `skill:x` y `mcp:x`) → sale con código 1, NO modifica `evals/relevance.json` e imprime
//     `MESSAGES[lang].ambiguousItem(id, candidates)` (donde `candidates` es la lista ordenada de `'kind:id'`,
//     p. ej. `['mcp:x', 'skill:x']`, y el mensaje nombra explícitamente cada candidato).
//   * `relevance --include|--exclude <kind:id>` (p. ej. `skill:x`) → escribe `'skill:x'` en
//     `evals/relevance.json`, imprime `MESSAGES[lang].relevanceUpdated(action, 'skill:x')` y sale con 0.
//   * Un `<kind:id>` que no existe en el inventario (p. ej. `agent:x`) → código 1 y `MESSAGES[lang].unknownItem('agent:x')`.
//   * En `inventory` / `inventory --json`, las corridas en `.chalc/evals-out/runs/*.json` que incluyen
//     `target.kind` se atribuyen ÚNICAMENTE al elemento con ese `kind` y ese `id` (no se mezclan entre
//     `skill:x` y `mcp:x`).
// - R27 (etiquetas de tipo traducidas y paridad es/en):
//   * `MESSAGES.es.kinds` = `{ skill: 'skill', agent: 'agente', command: 'comando', hook: 'hook', instructions: 'instrucciones', mcp: 'MCP' }`.
//   * `MESSAGES.en.kinds` = `{ skill: 'skill', agent: 'agent', command: 'command', hook: 'hook', instructions: 'instructions', mcp: 'MCP' }`.
//   * `inventory` imprime `[${MESSAGES[lang].kinds[item.kind]}]` tanto en la sección de relevantes como
//     en la de genéricos, nunca el identificador interno sin traducir.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { START, END, MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { configDigest } from '../catalog/evals/lib/digest.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const EXPECTED_KINDS = {
  es: {
    skill: 'skill',
    agent: 'agente',
    command: 'comando',
    hook: 'hook',
    instructions: 'instrucciones',
    mcp: 'MCP'
  },
  en: {
    skill: 'skill',
    agent: 'agent',
    command: 'command',
    hook: 'hook',
    instructions: 'instructions',
    mcp: 'MCP'
  }
};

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

for (const lang of ['es', 'en']) {
  test(`R4b, R27 (${lang}): \`relevance\` rechaza un id ambiguo pidiendo \`skill:x\` o \`mcp:x\` y acepta \`skill:x\``, async (t) => {
    const root = await tempDir(t, `chalc-044-rev-amb-${lang}-`);
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.claude/skills/x/SKILL.md': '---\nname: Skill X\n---\n# X\n',
      '.mcp.json': JSON.stringify({ mcpServers: { x: { command: 'node', args: ['x.js'] } } })
    });
    const relPath = join(root, 'evals', 'relevance.json');
    const msg = MESSAGES[lang];

    assert.equal(typeof msg.ambiguousItem, 'function', `falta MESSAGES.${lang}.ambiguousItem`);

    // Excluir o incluir `x` a secas cuando existen `skill:x` y `mcp:x` → código 1 y pide `kind:id`.
    for (const flag of ['--exclude', '--include']) {
      const amb = await runCli(root, 'relevance', flag, 'x');
      assert.equal(amb.code, 1, `relevance ${flag} x debe fallar por ambigüedad`);
      assert.equal(amb.text, msg.ambiguousItem('x', ['mcp:x', 'skill:x']));
      assert.ok(amb.text.includes('skill:x'), `el mensaje debe sugerir skill:x: ${amb.text}`);
      assert.ok(amb.text.includes('mcp:x'), `el mensaje debe sugerir mcp:x: ${amb.text}`);
      assert.equal(existsSync(relPath), false, 'un id ambiguo no debe crear evals/relevance.json');
    }

    // `kind:id` inexistente → código 1 y `unknownItem`.
    const unknown = await runCli(root, 'relevance', '--exclude', 'agent:x');
    assert.deepEqual([unknown.code, unknown.text], [1, msg.unknownItem('agent:x')]);
    assert.equal(existsSync(relPath), false);

    // `relevance --exclude skill:x` → código 0, escribe `skill:x` y excluye solo la skill.
    const ok = await runCli(root, 'relevance', '--exclude', 'skill:x');
    assert.equal(ok.code, 0, ok.text);
    assert.equal(ok.text, msg.relevanceUpdated('exclude', 'skill:x'));
    assert.deepEqual(JSON.parse(await readFile(relPath, 'utf8')), { include: [], exclude: ['skill:x'] });

    const inv = await runCli(root, 'inventory', '--json');
    assert.equal(inv.code, 0, inv.text);
    const byKey = Object.fromEntries(JSON.parse(inv.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
    assert.deepEqual([byKey['skill:x'].relevant, byKey['skill:x'].reason], [false, 'override-exclude']);
    assert.deepEqual([byKey['mcp:x'].relevant, byKey['mcp:x'].reason], [true, 'own']);
  });
}

test('R4b: `inventory` atribuye la última corrida por `target.kind` + `target.id` cuando la corrida trae `kind`', async (t) => {
  // Caso 1: corridas distintas para `skill:x` y `mcp:x`.
  const root = await tempDir(t, 'chalc-044-rev-runs-kind-');
  await writeFiles(root, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/x/SKILL.md': '---\nname: Skill X\n---\n',
    '.mcp.json': JSON.stringify({ mcpServers: { x: { command: 'node', args: ['x.js'] } } }),
    '.chalc/evals-out/runs/skill-old.json': JSON.stringify({
      target: { kind: 'skill', id: 'x' },
      finishedAt: '2026-12-17T10:00:00.000Z',
      passRate: 0.4
    }),
    '.chalc/evals-out/runs/skill-new.json': JSON.stringify({
      target: { kind: 'skill', id: 'x' },
      finishedAt: '2026-12-18T12:00:00.000Z',
      passRate: 0.9
    }),
    '.chalc/evals-out/runs/mcp-only.json': JSON.stringify({
      target: { kind: 'mcp', id: 'x' },
      finishedAt: '2026-12-18T08:00:00.000Z',
      passRate: 0.5
    })
  });

  const out = await runCli(root, 'inventory', '--json');
  assert.equal(out.code, 0, out.text);
  const byKey = Object.fromEntries(JSON.parse(out.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
  assert.deepEqual(byKey['skill:x'].lastRun, { finishedAt: '2026-12-18T12:00:00.000Z', passRate: 0.9 });
  assert.deepEqual(byKey['mcp:x'].lastRun, { finishedAt: '2026-12-18T08:00:00.000Z', passRate: 0.5 });

  // Caso 2: si solo `skill:x` tiene corrida con `target.kind: 'skill'`, `mcp:x` debe quedar con `lastRun: null`.
  const oneSide = await tempDir(t, 'chalc-044-rev-runs-one-');
  await writeFiles(oneSide, {
    '.chalc/gate.json': JSON.stringify({ language: 'es' }),
    '.claude/skills/x/SKILL.md': '---\nname: Skill X\n---\n',
    '.mcp.json': JSON.stringify({ mcpServers: { x: { command: 'node', args: ['x.js'] } } }),
    '.chalc/evals-out/runs/skill-only.json': JSON.stringify({
      target: { kind: 'skill', id: 'x' },
      finishedAt: '2026-12-18T12:00:00.000Z',
      passRate: 0.75
    })
  });

  const oneOut = await runCli(oneSide, 'inventory', '--json');
  assert.equal(oneOut.code, 0, oneOut.text);
  const oneByKey = Object.fromEntries(JSON.parse(oneOut.text).items.map((item) => [`${item.kind}:${item.id}`, item]));
  assert.deepEqual(oneByKey['skill:x'].lastRun, { finishedAt: '2026-12-18T12:00:00.000Z', passRate: 0.75 });
  assert.equal(oneByKey['mcp:x'].lastRun, null, 'una corrida con target.kind skill no debe atribuirse al MCP homónimo');
});

for (const lang of ['es', 'en']) {
  test(`R27 (${lang}): \`inventory\` muestra la etiqueta de tipo traducida vía MESSAGES.${lang}.kinds en relevantes y genéricos`, async (t) => {
    const root = await tempDir(t, `chalc-044-rev-kinds-${lang}-`);
    const nextServer = { command: 'npx', args: ['-y', 'next-devtools-mcp@0.4.0'] };
    await writeFiles(root, {
      '.chalc/gate.json': JSON.stringify({ language: lang }),
      '.chalc/evals/equipped.json': JSON.stringify({
        version: 1,
        items: [{ kind: 'mcp', id: 'next-devtools', path: '.mcp.json', digest: configDigest(nextServer), mcpKind: 'npx' }]
      }),
      '.claude/skills/mi-skill/SKILL.md': '---\nname: Mi Skill\n---\n',
      '.claude/agents/auditor.md': '---\nname: Auditor\n---\n',
      '.cursor/commands/desplegar.md': '# Desplegar\n',
      '.cursor/commands/chalc-live.md': `<!-- ${MANAGED_MARK}: auto -->\n`,
      '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash' }] } }),
      'CLAUDE.md': `${START}\n## Chalc\n${END}\n`,
      'AGENTS.md': '# Reglas propias\n',
      '.mcp.json': JSON.stringify({
        mcpServers: {
          'mi-mcp': { command: 'node', args: ['mcp.js'] },
          'next-devtools': nextServer
        }
      })
    });

    const out = await runCli(root, 'inventory');
    assert.equal(out.code, 0, out.text);
    const kinds = MESSAGES[lang].kinds;
    assert.deepEqual(kinds, EXPECTED_KINDS[lang]);

    const lineFor = (needle) => {
      const line = out.lines.find((entry) => entry.includes(needle));
      assert.ok(line, `falta línea para ${needle} en:\n${out.text}`);
      return line;
    };

    // Relevantes con etiqueta traducida.
    assert.ok(lineFor('mi-skill').includes(`[${kinds.skill}]`), lineFor('mi-skill'));
    assert.ok(lineFor('auditor').includes(`[${kinds.agent}]`), lineFor('auditor'));
    assert.ok(lineFor('desplegar').includes(`[${kinds.command}]`), lineFor('desplegar'));
    assert.ok(lineFor('PreToolUse').includes(`[${kinds.hook}]`), lineFor('PreToolUse'));
    assert.ok(lineFor('AGENTS.md').includes(`[${kinds.instructions}]`), lineFor('AGENTS.md'));
    assert.ok(lineFor('mi-mcp').includes(`[${kinds.mcp}]`), lineFor('mi-mcp'));

    // Genéricos también usan la etiqueta traducida.
    assert.ok(lineFor('CLAUDE.md').includes(`[${kinds.instructions}]`), lineFor('CLAUDE.md'));
    assert.ok(lineFor('chalc-live').includes(`[${kinds.command}]`), lineFor('chalc-live'));
    assert.ok(lineFor('next-devtools').includes(`[${kinds.mcp}]`), lineFor('next-devtools'));

    // Nunca debe imprimirse el valor interno sin traducir.
    assert.equal(out.text.includes('[mcp]'), false, `no debe mostrar [mcp] en ${lang}:\n${out.text}`);
    if (lang === 'es') {
      for (const internal of ['[agent]', '[command]', '[instructions]']) {
        assert.equal(out.text.includes(internal), false, `no debe mostrar ${internal} en es:\n${out.text}`);
      }
    }
  });
}

test('R27: `MESSAGES.es` y `MESSAGES.en` tienen `kinds` (6 tipos) y `ambiguousItem` con paridad exacta de claves', () => {
  const keys = (obj, prefix = '') => Object.entries(obj)
    .flatMap(([key, val]) => (val && typeof val === 'object' ? keys(val, `${prefix}${key}.`) : [`${prefix}${key}`]))
    .sort();

  assert.deepEqual(MESSAGES.es.kinds, EXPECTED_KINDS.es);
  assert.deepEqual(MESSAGES.en.kinds, EXPECTED_KINDS.en);
  assert.equal(typeof MESSAGES.es.ambiguousItem, 'function');
  assert.equal(typeof MESSAGES.en.ambiguousItem, 'function');
  assert.deepEqual(keys(MESSAGES.es), keys(MESSAGES.en));
});
