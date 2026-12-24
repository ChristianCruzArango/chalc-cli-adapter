// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 4 — tests Red de la tercera revisión
// sobre atribución de asistentes en inventario y huellas de archivos binarios (R1, R2).
//
// Contratos fijados por estos tests:
// - R1 (atribución de `assistants` usando `.chalc/evals/equipped.json`):
//   * Al equipar un proyecto, `.chalc/evals/equipped.json` registra y acumula en `assistants` los
//     asistentes equipados (p. ej. `['codex']`, o `['claude', 'codex']` tras equipar ambos), en orden
//     alfabético sin duplicados.
//   * Para skills en la carpeta compartida `.chalc/skills/` (compartida en LAYOUT por codex, copilot y
//     cursor, nunca claude): cuando existe registro con asistentes que intersectan ese grupo, `inventory`
//     atribuye únicamente esa intersección (p. ej. equipar solo `codex` → `['codex']`, nunca `claude` ni
//     asistentes no equipados; equipar `codex` + `claude` → sigue `['codex']`, nunca `claude`). Sin
//     registro en disco conserva el respaldo de LAYOUT (`['codex', 'copilot', 'cursor']`).
//   * Para una skill en `skills/` de la raíz del proyecto: recibe los asistentes registrados en
//     `equipped.json` (p. ej. `['codex']` tras equipar solo codex; `['claude', 'codex']` tras equipar
//     ambos), y `[]` SOLO si no hay registro `equipped.json` con asistentes.
// - R2 (archivos binarios en `treeDigest`):
//   * Dos archivos binarios distintos cuyos bytes decodifican igual en UTF-8 (p. ej. `0xff` vs `0xfe`,
//     ambos U+FFFD en `utf8`) producen huellas de carpeta (`treeDigest`) distintas y permiten a `classify`
//     detectar cambios binarios como `catalog-modified`, manteniendo invariancia CRLF en archivos de texto.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { treeDigest } from '../catalog/evals/lib/digest.mjs';
import { readEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

const SHA256_RE = /^[0-9a-f]{64}$/;

async function nextProject(t, prefix) {
  const dir = await tempDir(t, prefix);
  await writeFiles(dir, {
    'package.json': JSON.stringify({
      name: 'demo-review3',
      dependencies: { next: '^15.0.0' },
      scripts: { test: 'jest' },
      devDependencies: { jest: '^29.0.0' }
    }, null, 2)
  });
  return dir;
}

test('R1: equipar solo codex atribuye .chalc/skills solo a codex (no claude) y skills/ de raíz a los asistentes de equipped.json (o [] sin registro)', async (t) => {
  const dir = await nextProject(t, 'chalc-044-rev3-attr-codex-');
  await equipForSpec(dir, 'lite', 'codex', { specLang: 'es' });

  // Añadir una skill propia en `skills/` en la raíz del proyecto.
  await writeFiles(dir, {
    'skills/dominio-raiz/SKILL.md': '---\nname: Dominio Raíz\ndescription: Reglas del dominio\n---\n# Dominio\n'
  });

  const itemsCodex = await inventory(dir);
  const chalcClean = itemsCodex.find((item) => item.kind === 'skill' && item.id === 'clean-code');
  assert.ok(chalcClean, 'clean-code en .chalc/skills debe aparecer en el inventario');
  assert.equal(chalcClean.path, '.chalc/skills/clean-code/SKILL.md');
  assert.ok(chalcClean.assistants.includes('codex'), 'debe incluir codex');
  assert.equal(chalcClean.assistants.includes('claude'), false, 'no debe incluir claude');
  assert.deepEqual(
    chalcClean.assistants,
    ['codex'],
    'al equipar solo codex, .chalc/skills debe atribuirse solo a codex'
  );

  // Una skill en `skills/` de la raíz recibe los asistentes registrados en `equipped.json`, no `[]`.
  const rootSkillCodex = itemsCodex.find((item) => item.kind === 'skill' && item.id === 'dominio-raiz');
  assert.ok(rootSkillCodex, 'dominio-raiz en skills/ debe aparecer en el inventario');
  assert.equal(rootSkillCodex.path, 'skills/dominio-raiz/SKILL.md');
  assert.deepEqual(
    rootSkillCodex.assistants,
    ['codex'],
    'con equipped.json presente, skills/ de raíz debe recibir los asistentes registrados'
  );

  // `equipped.json` debe registrar los asistentes equipados (`['codex']`).
  const equippedCodex = await readEquipped(dir);
  assert.ok(equippedCodex, 'debe existir .chalc/evals/equipped.json tras equipar codex');
  assert.deepEqual(equippedCodex.assistants, ['codex']);

  // Al equipar además `claude` en el mismo proyecto:
  // - `equipped.json` acumula `['claude', 'codex']`.
  // - Una skill exclusiva de `.chalc/skills/` sigue con `['codex']` (nunca `claude`).
  // - `skills/dominio-raiz` pasa a `['claude', 'codex']`.
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  await writeFiles(dir, {
    '.chalc/skills/solo-chalc/SKILL.md': '---\nname: Solo Chalc\n---\n# Solo en .chalc/skills\n'
  });

  const equippedBoth = await readEquipped(dir);
  assert.deepEqual(equippedBoth.assistants, ['claude', 'codex']);

  const itemsBoth = await inventory(dir);
  const soloChalc = itemsBoth.find((item) => item.kind === 'skill' && item.id === 'solo-chalc');
  assert.ok(soloChalc);
  assert.deepEqual(soloChalc.assistants, ['codex'], '.chalc/skills nunca debe atribuirse a claude');

  const rootSkillBoth = itemsBoth.find((item) => item.kind === 'skill' && item.id === 'dominio-raiz');
  assert.ok(rootSkillBoth);
  assert.deepEqual(rootSkillBoth.assistants, ['claude', 'codex']);

  // Sin registro `equipped.json`, una skill en `skills/` de raíz sí queda con `assistants: []`.
  const plainDir = await tempDir(t, 'chalc-044-rev3-attr-plain-');
  await writeFiles(plainDir, {
    'skills/sin-registro/SKILL.md': '---\nname: Sin Registro\n---\n# Sin registro\n'
  });
  const plainItems = await inventory(plainDir);
  assert.equal(plainItems.length, 1);
  assert.deepEqual(plainItems[0].assistants, []);
});

test('R2: treeDigest distingue archivos binarios distintos que decodifican igual en UTF-8 (0xff vs 0xfe) y classify detecta el cambio', async (t) => {
  const bytesA = Buffer.from([0xff]);
  const bytesB = Buffer.from([0xfe]);
  // Precondición: ambos bytes colisionan en U+FFFD al decodificar con UTF-8.
  assert.equal(bytesA.toString('utf8'), bytesB.toString('utf8'));

  const dirA = await tempDir(t, 'chalc-044-rev3-bin-a-');
  const dirB = await tempDir(t, 'chalc-044-rev3-bin-b-');

  const skillText = '---\nname: Binaria\ndescription: Skill con recurso binario\n---\n# Binaria\n';
  await writeFiles(dirA, { 'SKILL.md': skillText });
  await writeFiles(dirB, { 'SKILL.md': skillText });
  await mkdir(join(dirA, 'assets'), { recursive: true });
  await mkdir(join(dirB, 'assets'), { recursive: true });
  await writeFile(join(dirA, 'assets', 'datos.bin'), bytesA);
  await writeFile(join(dirB, 'assets', 'datos.bin'), bytesB);

  const digestA = await treeDigest(dirA);
  const digestB = await treeDigest(dirB);
  assert.match(digestA, SHA256_RE);
  assert.match(digestB, SHA256_RE);
  assert.notEqual(
    digestA,
    digestB,
    'dos archivos binarios distintos (0xff vs 0xfe) deben producir huellas de carpeta distintas'
  );

  // Cambiar solo fin de línea en el archivo de texto sigue dando la misma huella (regla Windows 12).
  const skillPathA = join(dirA, 'SKILL.md');
  await writeFile(skillPathA, flipEol(await readFile(skillPathA, 'utf8')), 'utf8');
  assert.equal(await treeDigest(dirA), digestA, 'CRLF y LF en texto deben mantener la misma huella');

  // También en un proyecto real con `classify`: cambiar 0xff por 0xfe marca la skill como `catalog-modified`.
  const root = await tempDir(t, 'chalc-044-rev3-bin-classify-');
  const skillDir = join(root, '.claude', 'skills', 'binaria');
  await writeFiles(root, { '.claude/skills/binaria/SKILL.md': skillText });
  await mkdir(join(skillDir, 'assets'), { recursive: true });
  const pngA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff]);
  const pngB = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xfe]);
  await writeFile(join(skillDir, 'assets', 'logo.png'), pngA);

  const initialDigest = await treeDigest(skillDir);
  const equipped = {
    version: 1,
    items: [{ kind: 'skill', id: 'binaria', path: '.claude/skills/binaria', digest: initialDigest }]
  };

  await writeFile(join(skillDir, 'assets', 'logo.png'), pngB);
  const [classified] = await classify(await inventory(root), { root, equipped });
  assert.deepEqual(
    [classified.origin, classified.relevant, classified.reason],
    ['catalog-modified', true, 'catalog-modified'],
    'modificar un byte binario (0xff -> 0xfe) en una skill equipada debe marcarla como catalog-modified'
  );
});
