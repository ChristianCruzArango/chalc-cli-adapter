// Spec 044, Bloque 8, T21–T23 — comando `chalc-evals` en los 5 asistentes, equipamiento y README (R25–R28).
//
// Contrato (plan.md, «Contrato del bloque 8») sobre `lib/targetkit/evalscommand.mjs`, `lib/targetkit/commands.mjs`,
// `equipForSpec` (lib/commands/equip.mjs), `lib/i18n` (`evalsInventorySummary`) y los README.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { EVALS_COMMAND, evalsCommandFile } from '../lib/targetkit/evalscommand.mjs';
import { liveCommandFile } from '../lib/targetkit/livecommand.mjs';
import { commandEntries, renderCommands } from '../lib/targetkit/commands.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { t as cliT } from '../lib/i18n.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';
import { readEquipped } from '../catalog/evals/lib/equipped.mjs';

const TARGETS = ['claude', 'codex', 'antigravity', 'cursor', 'copilot'];
const REPO = new URL('..', import.meta.url);

test('R26: chalc-evals vive junto a chalc-live en cada asistente y está en la lista de comandos', () => {
  assert.equal(EVALS_COMMAND, 'chalc-evals');
  for (const target of TARGETS) {
    const file = evalsCommandFile(target);
    assert.equal(file, liveCommandFile(target).split('chalc-live').join('chalc-evals'), target);
    assert.ok(commandEntries(target).some((e) => e.id === 'chalc-evals' && e.path === file), target);
  }
  assert.equal(evalsCommandFile('otro'), '');
});

for (const lang of ['es', 'en']) {
  test(`R26 (${lang}): el texto guía inventario → casos → lint → run con aprobación → tablero → mejora, y nunca pasa --yes por su cuenta`, () => {
    for (const target of TARGETS) {
      const rendered = renderCommands(target, lang).find((c) => c.id === 'chalc-evals');
      assert.ok(rendered, target);
      const text = rendered.content;
      for (const step of ['node .chalc/evals.mjs inventory', 'node .chalc/evals.mjs new', 'node .chalc/evals.mjs lint', 'node .chalc/evals.mjs run', 'chalc-live', 'node .chalc/evals.mjs improve', 'node .chalc/evals.mjs apply']) {
        assert.ok(text.includes(step), `${target}/${lang}: falta ${step}`);
      }
      const yesLines = text.split('\n').filter((line) => line.includes('--yes'));
      assert.ok(yesLines.length > 0, `${target}/${lang}: debe explicar --yes`);
      const never = lang === 'es' ? /nunca/i : /never/i;
      assert.ok(yesLines.every((line) => never.test(line)), `${target}/${lang}: --yes solo aparece para prohibirlo: ${yesLines.join(' | ')}`);
    }
  });
}

for (const target of TARGETS) {
  test(`R25: equipar ${target} deja chalc-evals, las herramientas de evals y evals/README.md, y muestra el resumen del inventario`, async (t) => {
    const root = await tempDir(t, `chalc-044-equip-${target}-`);
    await writeFiles(root, {
      'package.json': JSON.stringify({ name: 'p', scripts: { test: 'node --version' } }),
      '.claude/skills/mi-skill/SKILL.md': '---\nname: mi-skill\ndescription: propia\n---\nx'
    });
    const logs = [];
    const { log, warn } = console;
    console.log = (...a) => logs.push(a.join(' '));
    console.warn = () => {};
    try { await equipForSpec(root, 'lite', target, { specLang: 'es' }); } finally { console.log = log; console.warn = warn; }
    assert.ok(existsSync(join(root, evalsCommandFile(target))), 'comando chalc-evals');
    for (const rel of ['.chalc/evals.mjs', '.chalc/evals/lib/runner.mjs', '.chalc/evals/lib/judge.mjs', '.chalc/evals/lib/candidates.mjs', '.chalc/evals/lib/assistants/index.mjs', 'evals/README.md']) {
      assert.ok(existsSync(join(root, rel)), rel);
    }
    const relevantNow = (await classify(await inventory(root), { root, equipped: await readEquipped(root) })).filter((i) => i.relevant);
    assert.ok(logs.some((l) => l.includes(cliT('evalsInventorySummary', relevantNow.length, 0))), logs.join('\n'));
    assert.ok(!relevantNow.some((i) => i.id === 'chalc-evals'), 'el propio comando de chalc es genérico, no se evalúa');
  });
}

test('R25: re-equipar no sobrescribe evals/README.md ni las evals del usuario', async (t) => {
  const root = await tempDir(t, 'chalc-044-equip-again-');
  await writeFiles(root, { 'package.json': JSON.stringify({ name: 'p', scripts: { test: 'node --version' } }) });
  const quiet = async () => {
    const { log, warn } = console;
    console.log = () => {}; console.warn = () => {};
    try { await equipForSpec(root, 'lite', 'claude', { specLang: 'es' }); } finally { console.log = log; console.warn = warn; }
  };
  await quiet();
  await writeFile(join(root, 'evals/README.md'), 'MIO');
  await writeFiles(root, { 'evals/x/a.eval.yaml': 'name: a\n' });
  await quiet();
  assert.equal(await readFile(join(root, 'evals/README.md'), 'utf8'), 'MIO');
  assert.equal(await readFile(join(root, 'evals/x/a.eval.yaml'), 'utf8'), 'name: a\n');
});

test('R28: README.md y README.es.md documentan evals con los mismos comandos', async () => {
  const en = await readFile(new URL('README.md', REPO), 'utf8');
  const es = await readFile(new URL('README.es.md', REPO), 'utf8');
  for (const needle of ['chalc-evals', 'node .chalc/evals.mjs inventory', 'node .chalc/evals.mjs new', 'node .chalc/evals.mjs lint', 'node .chalc/evals.mjs run', 'node .chalc/evals.mjs improve', 'node .chalc/evals.mjs apply', 'evals/<id>/']) {
    assert.ok(en.includes(needle), `README.md: ${needle}`);
    assert.ok(es.includes(needle), `README.es.md: ${needle}`);
  }
});
