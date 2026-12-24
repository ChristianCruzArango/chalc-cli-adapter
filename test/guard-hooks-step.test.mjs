// Spec 050, bloque D — `--guard` y `--no-guard` con cada asistente: qué se escribe y qué se le dice al usuario (R16, R20).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runGuardStep } from '../lib/commands/guardstep.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';
import { integrityProblems } from '../catalog/gate/lib/integrity.mjs';
import { DICT, t as tr } from '../lib/i18n.mjs';
import { agentFile } from '../lib/targetkit/agentfiles.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const step = (dir, want, targetName, dryRun = false) => runGuardStep(dir, { want, targetName, dryRun });
const CODEX = '.codex/hooks.json';
const AGY = '.agents/hooks/';

test('R16: en Codex se escribe su archivo y nada de Claude Code, y se dice lo que falta', async (t) => {
  const dir = await tempDir(t, 'chalc-guard-step-');
  assert.deepEqual(await step(dir, true, 'codex', true), [tr('guardHookDryAdd', CODEX)]);
  assert.equal(existsSync(join(dir, '.codex')), false);
  assert.deepEqual(await step(dir, true, 'codex'), [tr('guardCodexAdded', CODEX)]);
  assert.deepEqual(await step(dir, true, 'codex'), [tr('guardHookUnchanged', CODEX)]);
  assert.equal(existsSync(join(dir, '.claude')), false);
  assert.equal(existsSync(join(dir, '.gitignore')), false);
});

test('R16: quitarla la retira de todos los asistentes, y solo nombra donde había algo', async (t) => {
  const dir = await tempDir(t, 'chalc-guard-step-');
  await step(dir, true, 'codex');
  assert.deepEqual(await step(dir, false, 'cursor', true), [tr('guardDryRemove'), tr('guardHookDryRemove', CODEX)]);
  assert.ok(existsSync(join(dir, '.codex', 'hooks.json')));
  assert.deepEqual(await step(dir, false, 'cursor'), [tr('guardHookRemoved', CODEX)]);
  assert.equal(existsSync(join(dir, '.codex', 'hooks.json')), false);
  assert.deepEqual(await step(dir, false, 'codex'), [tr('guardAbsent')]);
  await step(dir, true, 'codex');
  await step(dir, true, 'claude');
  assert.deepEqual(await step(dir, false, 'claude'), [tr('guardRemoved'), tr('guardHookRemoved', CODEX)]);
});

test('R16: un archivo que no se entiende se avisa y se deja, al activar y al quitar', async (t) => {
  const dir = await tempDir(t, 'chalc-guard-step-');
  await mkdir(join(dir, '.codex'));
  await writeFile(join(dir, '.codex', 'hooks.json'), '{ roto');
  for (const want of [true, false]) assert.deepEqual(await step(dir, want, 'codex'), [tr('guardHookInvalid', CODEX)]);
  assert.equal(await readFile(join(dir, '.codex', 'hooks.json'), 'utf8'), '{ roto');
});

test('R16: en un proyecto equipado para Antigravity la guarda va por rol, y las herramientas emitidas siguen íntegras', async (t) => {
  const dir = await tempDir(t, 'chalc-guard-step-');
  await writeFile(join(dir, 'package.json'), '{"name":"x"}');
  await equipForSpec(dir, 'lite', 'antigravity', { specLang: 'es' });
  await writeFile(join(dir, ...agentFile('antigravity', 'revisor').split('/')), 'mío');
  assert.deepEqual(await step(dir, true, 'antigravity'), [tr('guardAntigravityAdded', AGY), tr('guardHookInvalid', agentFile('antigravity', 'revisor'))]);
  assert.ok(existsSync(join(dir, '.chalc', 'gate', 'lib', 'guard-adapt.mjs')));
  assert.ok(existsSync(join(dir, '.chalc', 'gate', 'lib', 'guard-patch.mjs')));
  assert.deepEqual(await integrityProblems(dir), []);
  assert.deepEqual(await step(dir, false, 'antigravity'), [tr('guardHookRemoved', AGY)]);
});

test('R16: donde el hook no dice qué rol actúa, o no se conoce su formato, no se escribe nada y se avisa', async (t) => {
  const dir = await tempDir(t, 'chalc-guard-step-');
  for (const target of ['cursor', 'copilot']) assert.deepEqual(await step(dir, true, target), [tr('guardUnsupported', target)]);
  assert.equal(existsSync(join(dir, '.github')) || existsSync(join(dir, '.cursor')) || existsSync(join(dir, '.claude')), false);
});

test('R20: los avisos nombran el archivo y dicen la verdad en los dos idiomas', () => {
  const keys = ['guardCodexAdded', 'guardAntigravityAdded', 'guardHookUnchanged', 'guardHookRemoved', 'guardHookInvalid', 'guardHookDryAdd', 'guardHookDryRemove', 'guardUnsupported'];
  for (const lang of ['es', 'en']) {
    for (const key of keys) assert.ok(DICT[lang][key]('x/y.json').includes('x/y.json'), `${lang}.${key}`);
    assert.match(DICT[lang].guardCodexAdded('x'), /\/hooks/, 'aprobarlo es cosa del usuario');
    // Dice con qué versión se probó y su límite: no mira los comandos de la shell.
    assert.match(DICT[lang].guardAntigravityAdded('x'), /1\.6\.4/);
    assert.match(DICT[lang].guardAntigravityAdded('x'), /shell/);
  }
});
