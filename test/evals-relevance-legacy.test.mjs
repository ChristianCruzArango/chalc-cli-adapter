// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 5 — tests Red de la cuarta revisión
// sobre proyectos legados con copias de otros asistentes sin entrada en `equipped.json` (R2j).
//
// Contrato fijado por estos tests sobre `catalog/evals/lib/relevance.mjs`:
// - R2j (ubicaciones sin entrada propia en `equipped.json`):
//   * Cuando un elemento existe en varias ubicaciones de distintos asistentes (p. ej.
//     `.claude/skills/chalc-live/SKILL.md` y `.agents/skills/chalc-live/SKILL.md`), pero solo una
//     de ellas está registrada en `.chalc/evals/equipped.json` (caso real de un proyecto equipado
//     con `claude` y `antigravity` antes de la spec 044 y re-equipado luego solo con `claude`),
//     `classify` NO debe comparar la ubicación no registrada contra la huella de otro asistente
//     (los comandos `chalc-*` difieren en frontmatter según el asistente), sino evaluarla con las
//     marcas de respaldo de R2d (`MANAGED_MARK` / `.chalc-managed`).
//   * Tras `equipForSpec` claude → `equipForSpec` antigravity → borrar `.chalc/evals/equipped.json`
//     → re-equipar claude, `chalc-live`, `chalc-spec`, `chalc-teams` (y todo lo escrito por chalc)
//     se clasifican como `catalog-generic` y NO relevantes.
//   * Control: si el usuario edita `.agents/skills/chalc-live/SKILL.md` quitando la marca
//     `MANAGED_MARK`, `chalc-live` pasa a ser relevante (`relevant: true`), mientras `chalc-spec` y
//     `chalc-teams` (y el resto de chalc) siguen sin ser relevantes.
//   * Control adicional: si el usuario edita la copia que SÍ está registrada en `equipped.json`
//     (`.claude/skills/chalc-spec/SKILL.md`), aunque conserve `MANAGED_MARK`, se detecta por huella
//     como `catalog-modified` (`relevant: true`).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { EQUIPPED_REL, readEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

async function classifyProject(dir) {
  const equipped = await readEquipped(dir);
  const items = await inventory(dir);
  return { equipped, items, classified: await classify(items, { root: dir, equipped }) };
}

test('R2j: proyecto legado (claude + antigravity, sin equipped.json y re-equipado con claude) no marca relevante nada de chalc; quitar la marca en .agents/skills/chalc-live sí la marca relevante', async (t) => {
  const dir = await tempDir(t, 'chalc-044-r2j-legacy-');
  await writeFiles(dir, {
    'package.json': JSON.stringify({ name: 'legacy-proj', dependencies: { next: '^15.0.0' } }, null, 2)
  });

  // 1) Equipar claude y luego antigravity, borrar equipped.json (simula proyecto previo a spec 044) y re-equipar claude.
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  await equipForSpec(dir, 'lite', 'antigravity', { specLang: 'es' });
  await rm(join(dir, ...EQUIPPED_REL.split('/')));
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });

  // Precondiciones: existen las copias de ambos asistentes y `equipped.json` solo conoce las rutas de claude.
  const { equipped, classified } = await classifyProject(dir);
  assert.ok(equipped, 'debe existir .chalc/evals/equipped.json tras re-equipar claude');
  assert.ok(
    equipped.items.some((entry) => entry.path === '.claude/skills/chalc-live/SKILL.md'),
    'equipped.json debe registrar la copia de claude'
  );
  assert.equal(
    equipped.items.some((entry) => entry.path === '.agents/skills/chalc-live/SKILL.md'),
    false,
    'equipped.json no debe contener la copia legada de antigravity'
  );

  const claudeLive = await readFile(join(dir, '.claude', 'skills', 'chalc-live', 'SKILL.md'), 'utf8');
  const agLivePath = join(dir, '.agents', 'skills', 'chalc-live', 'SKILL.md');
  assert.ok(existsSync(agLivePath), 'debe existir la copia legada de antigravity');
  const agLive = await readFile(agLivePath, 'utf8');
  assert.notEqual(claudeLive, agLive, 'las copias de chalc-live en claude y antigravity difieren por asistente');
  assert.ok(agLive.includes(MANAGED_MARK), 'la copia de antigravity conserva la marca de chalc');

  // 2) `chalc-live`, `chalc-spec`, `chalc-teams` (y todo lo de chalc) deben quedar NO relevantes.
  for (const id of ['chalc-live', 'chalc-spec', 'chalc-teams']) {
    const entry = classified.find((item) => item.id === id);
    assert.ok(entry, `debe aparecer ${id} en el inventario`);
    assert.deepEqual(
      [entry.origin, entry.relevant],
      ['catalog-generic', false],
      `${id} no debe salir relevante cuando la copia de antigravity conserva MANAGED_MARK (reason=${entry.reason})`
    );
  }
  assert.deepEqual(
    classified.filter((item) => item.relevant).map((item) => `${item.kind}:${item.id}:${item.reason}`),
    [],
    'ningún elemento escrito por chalc debe salir relevante tras re-equipar claude en un proyecto legado con antigravity'
  );

  // 3) Control: si el usuario edita `.agents/skills/chalc-live/SKILL.md` quitando la marca, esa sí sale relevante.
  const withoutMark = `${agLive.split('\n').filter((line) => !line.includes(MANAGED_MARK)).join('\n')}\nInstrucción propia del equipo.\n`;
  assert.equal(withoutMark.includes(MANAGED_MARK), false);
  await writeFile(agLivePath, withoutMark, 'utf8');

  const afterRemoveMark = (await classifyProject(dir)).classified;
  const editedLive = afterRemoveMark.find((item) => item.id === 'chalc-live');
  assert.ok(editedLive, 'chalc-live debe seguir en el inventario');
  assert.equal(
    editedLive.relevant,
    true,
    'al quitar la marca MANAGED_MARK de .agents/skills/chalc-live/SKILL.md, chalc-live debe pasar a relevante'
  );
  assert.notEqual(editedLive.origin, 'catalog-generic');

  // El resto de comandos/elementos de chalc siguen sin ser relevantes.
  assert.deepEqual(
    afterRemoveMark.filter((item) => item.relevant).map((item) => item.id),
    ['chalc-live'],
    'solo chalc-live debe salir relevante tras quitar su marca en .agents/skills'
  );

  // 4) Control adicional: editar la copia SÍ registrada en equipped.json (`.claude/skills/chalc-spec/SKILL.md`),
  //    aun conservando MANAGED_MARK, sigue detectándose como `catalog-modified`.
  const claudeSpecPath = join(dir, '.claude', 'skills', 'chalc-spec', 'SKILL.md');
  const claudeSpecOrig = await readFile(claudeSpecPath, 'utf8');
  assert.ok(claudeSpecOrig.includes(MANAGED_MARK));
  await writeFile(claudeSpecPath, `${claudeSpecOrig}\nRegla adicional del equipo.\n`, 'utf8');

  const afterEditClaudeSpec = (await classifyProject(dir)).classified;
  const editedSpec = afterEditClaudeSpec.find((item) => item.id === 'chalc-spec');
  assert.deepEqual(
    [editedSpec.origin, editedSpec.relevant, editedSpec.reason],
    ['catalog-modified', true, 'catalog-modified'],
    'la copia registrada en equipped.json debe seguir comparándose por huella'
  );
});
