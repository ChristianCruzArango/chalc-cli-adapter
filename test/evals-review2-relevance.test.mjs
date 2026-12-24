// Spec 044 (evals de las personalizaciones), Bloque 1, ronda 3 — tests Red de la segunda revisión
// sobre relevancia, registro equipado e ilegibilidad en disco (R2f, R2g, R2h).
//
// Contratos fijados por estos tests:
// - R2f (hooks gestionados por chalc):
//   * Un hook de `.claude/settings.json` / `.claude/settings.local.json` cuyos comandos son ÚNICAMENTE
//     herramientas de chalc (p. ej. la guarda `node .chalc/gate/guard.mjs`, o los documentados en
//     `.chalc/gate-hook.md`: `node .chalc/gate/record.mjs`, `node .chalc/gate.mjs --fast`,
//     `node .chalc/live/record.mjs`) se clasifica como:
//     `origin: 'catalog-generic'`, `relevant: false`, `reason: 'managed-hook'`.
//   * El `id` del item sigue siendo el nombre del evento (p. ej. `PreToolUse`), y la regla aplica
//     también sin `equipped.json` (respaldo R2d).
//   * Si el mismo evento mezcla un hook de chalc con cualquier comando propio (en el mismo archivo o en
//     el otro archivo de settings), o si no tiene comandos de chalc (comandos propios o entrada sin
//     comandos), el item pasa a `origin: 'own'`, `relevant: true`, `reason: 'own'`.
//   * Clave i18n nueva fijada: `MESSAGES[lang].reasons['managed-hook']` (en `es` y `en`).
// - R2f (reglas de Cursor en `equipped.json`):
//   * Al equipar `cursor`, `.chalc/evals/equipped.json` guarda también la huella (`digestOf`) de cada
//     regla `.cursor/rules/chalc-skill-*.mdc` (con `kind: 'instructions'`).
//   * Intacta (LF o CRLF vía `flipEol`) → `catalog-generic`, `relevant: false`.
//   * Con una línea propia añadida (incluso conservando `<!-- chalc:managed -->`) →
//     `origin: 'catalog-modified'`, `relevant: true`, `reason: 'catalog-modified'`.
// - R2g (entradas inválidas en `equipped.json`):
//   * Se descartan las entradas con `kind` desconocido (p. ej. `'raro'`), `path` vacío (`''`),
//     `path: '.'`, `path: '..'` o con segmentos `..` que salgan del proyecto, o `path` absoluto.
//   * `classify` nunca lee fuera de `root` (ni aunque el `digest` coincida con una carpeta hermana) y
//     devuelve exactamente la misma clasificación que sin esas entradas, manteniendo vivas las señales R2d.
// - R2h (archivos ilegibles, `skip` en win32 por regla Windows 7):
//   * Un archivo sin permiso de lectura (`chmod 000`) en la carpeta de una skill propia no hace abortar
//     `inventory` ni `classify`, y el resto de elementos se clasifica bien.
//   * Una skill del catálogo con un archivo ilegible en su carpeta no hace abortar `classify` y se
//     clasifica como `origin: 'catalog-modified'`, `relevant: true`, `reason: 'catalog-modified'`
//     (no se puede probar que siga intacta).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { flipEol } from './helpers/eol.mjs';
import { START, END, MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { enableGuard } from '../lib/guardemit.mjs';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { treeDigest } from '../catalog/evals/lib/digest.mjs';
import { EQUIPPED_REL, readEquipped } from '../catalog/evals/lib/equipped.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

async function nextProject(t, prefix) {
  const dir = await tempDir(t, prefix);
  await writeFiles(dir, {
    'package.json': JSON.stringify({
      name: 'demo-review2',
      dependencies: { next: '^15.0.0' },
      scripts: { test: 'jest' },
      devDependencies: { jest: '^29.0.0' }
    }, null, 2)
  });
  return dir;
}

async function classifyProject(dir) {
  const equipped = await readEquipped(dir);
  const items = await inventory(dir);
  return { equipped, items, classified: await classify(items, { root: dir, equipped }) };
}

test('R2f: la guarda activada con `enableGuard` clasifica PreToolUse como catalog-generic (`managed-hook`); mezclar o usar comandos propios lo marca own', async (t) => {
  const dir = await nextProject(t, 'chalc-044-rev2-guard-');
  await equipForSpec(dir, 'lite', 'claude', { specLang: 'es' });
  const guardStatus = await enableGuard(dir);
  assert.equal(guardStatus, 'added', 'enableGuard debe activar la guarda en .claude/settings.local.json');

  const localPath = join(dir, '.claude', 'settings.local.json');
  assert.ok(existsSync(localPath));

  // 1) Proyecto recién equipado + guarda: PreToolUse es catalog-generic (managed-hook) y nada sale relevante.
  const { items, classified } = await classifyProject(dir);
  const preTool = classified.find((entry) => entry.kind === 'hook' && entry.id === 'PreToolUse');
  assert.ok(preTool, 'PreToolUse debe aparecer en el inventario');
  assert.equal(preTool.path, '.claude/settings.local.json');
  assert.deepEqual(
    [preTool.origin, preTool.relevant, preTool.reason],
    ['catalog-generic', false, 'managed-hook'],
    'la guarda de chalc en PreToolUse debe clasificarse como catalog-generic con reason managed-hook'
  );
  assert.deepEqual(
    classified.filter((entry) => entry.relevant).map((entry) => `${entry.kind}:${entry.id}`),
    [],
    'ningún elemento debe salir relevante tras equipar claude y activar la guarda'
  );

  // También sin equipped.json (respaldo R2d) el hook de la guarda sigue siendo managed-hook.
  const withoutEquipped = await classify(items, { root: dir, equipped: null });
  const preNoEq = withoutEquipped.find((entry) => entry.kind === 'hook' && entry.id === 'PreToolUse');
  assert.deepEqual([preNoEq.origin, preNoEq.relevant, preNoEq.reason], ['catalog-generic', false, 'managed-hook']);

  // 2) Otros hooks documentados por chalc (.chalc/gate/record.mjs, .chalc/gate.mjs --fast, .chalc/live/record.mjs)
  //    también son managed-hook; un evento solo con comandos propios es own.
  const settingsLocal = JSON.parse(await readFile(localPath, 'utf8'));
  settingsLocal.hooks.PostToolUse = [
    { matcher: 'Write|Edit', hooks: [{ type: 'command', command: 'node .chalc/gate/record.mjs' }] }
  ];
  settingsLocal.hooks.Stop = [
    { hooks: [{ type: 'command', command: 'node .chalc/gate.mjs --fast' }] },
    { hooks: [{ type: 'command', command: 'node .chalc/live/record.mjs' }] }
  ];
  settingsLocal.hooks.Notification = [
    { hooks: [{ type: 'command', command: 'echo aviso-propio' }] }
  ];
  await writeFile(localPath, `${JSON.stringify(settingsLocal, null, 2)}\n`, 'utf8');

  const withExtra = (await classifyProject(dir)).classified;
  const byHook = Object.fromEntries(withExtra.filter((e) => e.kind === 'hook').map((e) => [e.id, e]));
  assert.deepEqual([byHook.PostToolUse.origin, byHook.PostToolUse.relevant, byHook.PostToolUse.reason], ['catalog-generic', false, 'managed-hook']);
  assert.deepEqual([byHook.Stop.origin, byHook.Stop.relevant, byHook.Stop.reason], ['catalog-generic', false, 'managed-hook']);
  assert.deepEqual([byHook.Notification.origin, byHook.Notification.relevant, byHook.Notification.reason], ['own', true, 'own']);

  // 3) Si el usuario añade un hook propio (`echo propio`) al mismo evento PreToolUse → pasa a own.
  settingsLocal.hooks.PreToolUse.push({
    matcher: 'Bash',
    hooks: [{ type: 'command', command: 'echo propio' }]
  });
  await writeFile(localPath, `${JSON.stringify(settingsLocal, null, 2)}\n`, 'utf8');

  const mixed = (await classifyProject(dir)).classified.find((e) => e.kind === 'hook' && e.id === 'PreToolUse');
  assert.ok(mixed);
  assert.equal(mixed.id, 'PreToolUse', 'el id del item sigue siendo el nombre del evento');
  assert.deepEqual(
    [mixed.origin, mixed.relevant, mixed.reason],
    ['own', true, 'own'],
    'añadir un hook propio al mismo evento PreToolUse debe pasar el item a own'
  );

  // 4) Si settings.json solo tiene un hook de chalc pero settings.local.json añade uno propio al mismo evento → own.
  const splitDir = await tempDir(t, 'chalc-044-rev2-guard-split-');
  await writeFiles(splitDir, {
    '.claude/settings.json': JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'node .chalc/live/record.mjs' }] }]
      }
    }),
    '.claude/settings.local.json': JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo propio' }] }]
      }
    })
  });
  const splitPre = (await classifyProject(splitDir)).classified.find((e) => e.kind === 'hook' && e.id === 'PreToolUse');
  assert.deepEqual([splitPre.origin, splitPre.relevant, splitPre.reason], ['own', true, 'own']);

  // Clave i18n nueva para el motivo `managed-hook` en ambos idiomas.
  assert.ok(typeof MESSAGES.es.reasons['managed-hook'] === 'string' && MESSAGES.es.reasons['managed-hook'].length > 0);
  assert.ok(typeof MESSAGES.en.reasons['managed-hook'] === 'string' && MESSAGES.en.reasons['managed-hook'].length > 0);
});

test('R2f: equipar cursor guarda la huella de `.cursor/rules/chalc-skill-clean-code.mdc`; intacta es genérica y editada es catalog-modified', async (t) => {
  const dir = await nextProject(t, 'chalc-044-rev2-cursor-mdc-');
  await equipForSpec(dir, 'lite', 'cursor', { specLang: 'es' });

  const ruleRel = '.cursor/rules/chalc-skill-clean-code.mdc';
  const ruleFull = join(dir, '.cursor', 'rules', 'chalc-skill-clean-code.mdc');
  assert.ok(existsSync(ruleFull), 'equipar cursor debe generar .cursor/rules/chalc-skill-clean-code.mdc');

  const original = await readFile(ruleFull, 'utf8');
  assert.ok(original.includes(MANAGED_MARK), 'la regla generada por cursor lleva MANAGED_MARK');

  // El registro equipped.json debe guardar la huella de la regla .mdc generada.
  const equipped = await readEquipped(dir);
  assert.ok(equipped, 'debe existir equipped.json');
  const ruleEntry = equipped.items.find((entry) => entry.path === ruleRel);
  assert.ok(ruleEntry, `equipped.json debe registrar ${ruleRel} con su huella`);
  assert.equal(ruleEntry.kind, 'instructions');
  assert.equal(ruleEntry.digest, digestOf(original));

  // Intacta (también con cambio solo de CRLF vía flipEol, regla 12) → catalog-generic, no relevante.
  const intact = (await classifyProject(dir)).classified.find((e) => e.kind === 'instructions' && e.id === ruleRel);
  assert.ok(intact);
  assert.equal(intact.origin, 'catalog-generic');
  assert.equal(intact.relevant, false);

  await writeFile(ruleFull, flipEol(original), 'utf8');
  const intactCrlf = (await classifyProject(dir)).classified.find((e) => e.kind === 'instructions' && e.id === ruleRel);
  assert.equal(intactCrlf.origin, 'catalog-generic');
  assert.equal(intactCrlf.relevant, false);

  // Añadir una línea propia (manteniendo MANAGED_MARK en el archivo) → catalog-modified, relevante.
  await writeFile(ruleFull, `${original}\n- Convención propia añadida por el equipo.\n`, 'utf8');
  const modified = (await classifyProject(dir)).classified.find((e) => e.kind === 'instructions' && e.id === ruleRel);
  assert.ok(modified);
  assert.deepEqual(
    [modified.origin, modified.relevant, modified.reason],
    ['catalog-modified', true, 'catalog-modified'],
    'añadir una línea propia a una regla de Cursor de chalc debe marcarla como catalog-modified'
  );
});

test('R2g: entradas inválidas en equipped.json (`..`, `.`, `""`, ruta absoluta, `kind:"raro"`) se descartan sin leer fuera del proyecto y conservan R2d', async (t) => {
  const parent = await tempDir(t, 'chalc-044-rev2-r2g-');
  const project = join(parent, 'proyecto');
  const sibling = join(parent, 'hermana');

  await writeFiles(sibling, {
    'testigo.txt': 'archivo-fuera-del-proyecto\n'
  });
  await writeFiles(project, {
    '.claude/skills/clean-code/SKILL.md': '---\nname: Clean Code\n---\n# Clean\n',
    '.claude/skills/clean-code/.chalc-managed': `${MANAGED_MARK}\n`,
    '.claude/skills/mi-skill/SKILL.md': '---\nname: Mi Skill\n---\n# Propia\n',
    'CLAUDE.md': `${START}\n## Chalc\n${END}\n`,
    '.cursor/commands/chalc-live.md': `<!-- ${MANAGED_MARK}: auto -->\n`
  });

  const cleanDigest = await treeDigest(join(project, '.claude', 'skills', 'clean-code'));
  const miSkillDigest = await treeDigest(join(project, '.claude', 'skills', 'mi-skill'));
  const parentDigest = await treeDigest(parent);
  const projectDigest = await treeDigest(project);
  const siblingDigest = await treeDigest(sibling);

  const items = await inventory(project);
  const validEquipped = {
    version: 1,
    items: [
      { kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: cleanDigest }
    ]
  };
  const baseline = await classify(items, { root: project, equipped: validEquipped });

  // Entradas maliciosas o inválidas colocadas ANTES de la entrada válida.
  // Si classify leyera `..` (carpeta padre que contiene `hermana/testigo.txt`), `parentDigest` coincidiría
  // y clasificaría `mi-skill` como `catalog-generic` en lugar de `own` (y rompería `clean-code`).
  const invalidEntries = [
    { kind: 'skill', id: 'zz', path: '..', digest: parentDigest },
    { kind: 'skill', id: 'escape', path: '../hermana', digest: siblingDigest },
    { kind: 'skill', id: 'nested-escape', path: '.claude/../../hermana', digest: siblingDigest },
    { kind: 'skill', id: 'punto', path: '.', digest: projectDigest },
    { kind: 'skill', id: 'vacia', path: '', digest: projectDigest },
    { kind: 'skill', id: 'abs-hermana', path: sibling, digest: siblingDigest },
    { kind: 'skill', id: 'abs-posix', path: '/etc/fuera', digest: parentDigest },
    { kind: 'skill', id: 'abs-mi-skill', path: join(project, '.claude', 'skills', 'mi-skill'), digest: miSkillDigest },
    { kind: 'raro', id: 'mi-skill', path: '.claude/skills/mi-skill', digest: miSkillDigest }
  ];

  // 0) Prueba directa del testigo fuera del proyecto: SOLO `{ kind: 'skill', id: 'zz', path: '..', digest: parentDigest }`.
  //    Si `classify` leyera `..` (que incluye `hermana/testigo.txt`), `parentDigest` coincidiría y marcaría
  //    `mi-skill` como `catalog-generic` en lugar de `own`.
  const onlyParentEscape = { version: 1, items: [{ kind: 'skill', id: 'zz', path: '..', digest: parentDigest }] };
  const afterParentEscape = await classify(items, { root: project, equipped: onlyParentEscape });
  const miSkillAlone = afterParentEscape.find((e) => e.kind === 'skill' && e.id === 'mi-skill');
  assert.deepEqual(
    [miSkillAlone.origin, miSkillAlone.relevant, miSkillAlone.reason],
    ['own', true, 'own'],
    'path:".." debe descartarse sin leer la carpeta padre ni hermana/testigo.txt'
  );

  // 1) Pasando el objeto `equipped` directamente a `classify` (con entrada válida + inválidas).
  const mixedEquipped = { version: 1, items: [...invalidEntries, ...validEquipped.items] };
  const fromRaw = await classify(items, { root: project, equipped: mixedEquipped });
  assert.deepEqual(fromRaw, baseline, 'las entradas inválidas deben descartarse sin alterar el resto de la clasificación');

  // 2) Leyendo `.chalc/evals/equipped.json` desde disco con `readEquipped` + `classify`.
  await writeFiles(project, { [EQUIPPED_REL]: JSON.stringify(mixedEquipped, null, 2) });
  const loaded = await readEquipped(project);
  assert.ok(loaded, 'equipped.json con una entrada válida y otras inválidas sigue devolviendo objeto');
  assert.deepEqual(loaded.items, validEquipped.items, 'readEquipped debe descartar todas las entradas inválidas');
  assert.deepEqual(await classify(items, { root: project, equipped: loaded }), baseline);

  // 3) Si TODAS las entradas son inválidas, se descartan todas y siguen activas las señales de respaldo R2d
  //    (bloque gestionado en CLAUDE.md, chalc-live con MANAGED_MARK, clean-code con .chalc-managed)
  //    y `mi-skill` sigue siendo `own` (sin leer `hermana/testigo.txt`).
  const onlyInvalid = { version: 1, items: invalidEntries };
  await writeFiles(project, { [EQUIPPED_REL]: JSON.stringify(onlyInvalid, null, 2) });
  const baselineNoEntries = await classify(items, { root: project, equipped: null });
  const classifiedOnlyInvalidDisk = await classify(items, { root: project, equipped: await readEquipped(project) });
  const classifiedOnlyInvalidRaw = await classify(items, { root: project, equipped: onlyInvalid });

  assert.deepEqual(classifiedOnlyInvalidDisk, baselineNoEntries);
  assert.deepEqual(classifiedOnlyInvalidRaw, baselineNoEntries);

  const byId = Object.fromEntries(classifiedOnlyInvalidRaw.map((e) => [`${e.kind}:${e.id}`, e]));
  assert.deepEqual([byId['skill:mi-skill'].origin, byId['skill:mi-skill'].relevant], ['own', true]);
  assert.deepEqual([byId['skill:clean-code'].origin, byId['skill:clean-code'].relevant], ['catalog-generic', false]);
  assert.deepEqual([byId['instructions:CLAUDE.md'].origin, byId['instructions:CLAUDE.md'].relevant], ['catalog-generic', false]);
  assert.deepEqual([byId['command:chalc-live'].origin, byId['command:chalc-live'].relevant], ['catalog-generic', false]);
});

test('R2h: archivo sin permiso de lectura (chmod 000) no aborta inventory/classify y marca catalog-modified en skill del catálogo', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
  const root = await tempDir(t, 'chalc-044-rev2-unreadable-');

  await writeFiles(root, {
    // Skill propia con archivo auxiliar ilegible (SKILL.md legible).
    '.claude/skills/propia-extra/SKILL.md': '---\nname: Propia Extra\n---\n# Propia\n',
    '.claude/skills/propia-extra/refs/secreto.md': 'no legible\n',
    // Skill propia cuyo SKILL.md no se puede leer.
    '.claude/skills/propia-cerrada/SKILL.md': '---\nname: Cerrada\n---\n# Cerrada\n',
    // Skill del catálogo a la que se le vuelve ilegible un archivo ya existente.
    '.claude/skills/clean-code/SKILL.md': '---\nname: Clean Code\n---\n# Clean\n',
    '.claude/skills/clean-code/refs/guia.md': 'guia original\n',
    // Skill del catálogo a la que se le añade un archivo ilegible extra después de equipar.
    '.claude/skills/modular-architecture/SKILL.md': '---\nname: Modular\n---\n# Modular\n',
    // Skill del catálogo intacta de control.
    '.claude/skills/solid-principles/SKILL.md': '---\nname: SOLID\n---\n# SOLID\n'
  });

  // Calcular huellas ANTES de quitar permisos o añadir el archivo ilegible extra.
  const equipped = {
    version: 1,
    items: [
      { kind: 'skill', id: 'clean-code', path: '.claude/skills/clean-code', digest: await treeDigest(join(root, '.claude', 'skills', 'clean-code')) },
      { kind: 'skill', id: 'modular-architecture', path: '.claude/skills/modular-architecture', digest: await treeDigest(join(root, '.claude', 'skills', 'modular-architecture')) },
      { kind: 'skill', id: 'solid-principles', path: '.claude/skills/solid-principles', digest: await treeDigest(join(root, '.claude', 'skills', 'solid-principles')) }
    ]
  };

  // Añadir un archivo extra a modular-architecture que luego será ilegible.
  await writeFiles(root, {
    '.claude/skills/modular-architecture/refs/bloqueado.md': 'contenido bloqueado\n'
  });

  const lockedFiles = [
    join(root, '.claude', 'skills', 'propia-extra', 'refs', 'secreto.md'),
    join(root, '.claude', 'skills', 'propia-cerrada', 'SKILL.md'),
    join(root, '.claude', 'skills', 'clean-code', 'refs', 'guia.md'),
    join(root, '.claude', 'skills', 'modular-architecture', 'refs', 'bloqueado.md')
  ];

  // Regla Windows 7: restaurar permisos en finally para que tempDir limpie siempre sin error.
  try {
    for (const file of lockedFiles) await chmod(file, 0o000);

    const items = await inventory(root);
    const classified = await classify(items, { root, equipped });
    const byId = Object.fromEntries(classified.map((entry) => [`${entry.kind}:${entry.id}`, entry]));

    // La skill propia con archivo auxiliar ilegible sale own; la de control del catálogo sigue intacta.
    assert.ok(byId['skill:propia-extra'], 'propia-extra debe sobrevivir en inventory+classify');
    assert.deepEqual([byId['skill:propia-extra'].origin, byId['skill:propia-extra'].relevant], ['own', true]);

    assert.ok(byId['skill:solid-principles'], 'solid-principles de control debe salir intacta');
    assert.deepEqual([byId['skill:solid-principles'].origin, byId['skill:solid-principles'].relevant], ['catalog-generic', false]);

    // Skills del catálogo con archivo ilegible → catalog-modified (no se puede probar que estén intactas), sin abortar.
    assert.ok(byId['skill:clean-code']);
    assert.deepEqual(
      [byId['skill:clean-code'].origin, byId['skill:clean-code'].relevant, byId['skill:clean-code'].reason],
      ['catalog-modified', true, 'catalog-modified'],
      'skill del catálogo con archivo existente ilegible debe ser catalog-modified'
    );

    assert.ok(byId['skill:modular-architecture']);
    assert.deepEqual(
      [byId['skill:modular-architecture'].origin, byId['skill:modular-architecture'].relevant, byId['skill:modular-architecture'].reason],
      ['catalog-modified', true, 'catalog-modified'],
      'skill del catálogo con archivo añadido ilegible no puede declararse catalog-generic'
    );
  } finally {
    for (const file of lockedFiles) await chmod(file, 0o644).catch(() => {});
  }
});
