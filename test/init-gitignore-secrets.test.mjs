// Spec 046 — los secretos quedan fuera de git aunque el scaffolder ya traiga `.gitignore`.
//
// Encontrado al crear un proyecto React con `chalc init`: el `.gitignore` de create-vite solo nombra `*.local`,
// y `ensureGitignore` no escribe nada cuando ya hay uno. Un `.env` con credenciales entraba en el primer
// `git add -A`. `ensureSecretIgnores` añade al final lo que falte, sin tocar lo que había.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { lang } from '../lib/i18n.mjs';
import { ensureGitignore, ensureSecretIgnores, gitignoreFor } from '../lib/init-gitignore.mjs';
import { reshapeProject } from '../lib/init-scaffold.mjs';
import { buildArchitectureDecision } from '../lib/init.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

// El `.gitignore` que deja create-vite 9 (lo relevante: `*.local` y nada de `.env`).
const VITE = '# Logs\nlogs\n*.log\n\nnode_modules\ndist\ndist-ssr\n*.local\n';

const HEADER = {
  es: '# chalc: secretos fuera de git (las plantillas sin valores sí se versionan)',
  en: '# chalc: secrets stay out of git (value-less templates are still versioned)'
}[lang];

const TEMPLATES = ['!.env.example', '!.env.sample', '!.env.template'];

async function projectWith(t, gitignore) {
  const root = await tempDir(t, 'chalc-secrets-');
  if (gitignore !== null) await writeFile(join(root, '.gitignore'), gitignore, 'utf8');
  return root;
}

const read = (root) => readFile(join(root, '.gitignore'), 'utf8');

test('R1, R2, R6: a scaffolder .gitignore without .env gets the secrets block at the end, untouched above', async (t) => {
  const root = await projectWith(t, VITE);
  assert.equal(await ensureSecretIgnores(root), true);
  assert.equal(await read(root), `${VITE}\n${[HEADER, '.env', '.env.*', ...TEMPLATES].join('\n')}\n`);
});

test('R2: with `.env` already ignored, only `.env.*` and its template exceptions are added, in that order', async (t) => {
  const root = await projectWith(t, 'node_modules\n.env\n');
  assert.equal(await ensureSecretIgnores(root), true);
  assert.equal(await read(root), `node_modules\n.env\n\n${[HEADER, '.env.*', ...TEMPLATES].join('\n')}\n`);
});

test('R2: with `.env.*` already ignored, only `.env` is added and the user keeps their own exceptions', async (t) => {
  const root = await projectWith(t, 'node_modules\n.env.*\n');
  assert.equal(await ensureSecretIgnores(root), true);
  assert.equal(await read(root), `node_modules\n.env.*\n\n${HEADER}\n.env\n`);
});

test('R3: a .gitignore that already ignores `.env` and `.env.*` is left byte for byte', async (t) => {
  const text = 'node_modules\n.env\n.env.*\n';
  const root = await projectWith(t, text);
  assert.equal(await ensureSecretIgnores(root), false);
  assert.equal(await read(root), text);
});

test('R3: `.env*` covers both, with or without a leading slash', async (t) => {
  for (const line of ['.env*', '/.env*']) {
    const text = `node_modules\n${line}\n`;
    const root = await projectWith(t, text);
    assert.equal(await ensureSecretIgnores(root), false, line);
    assert.equal(await read(root), text, line);
  }
});

test('R3, R6: a CRLF .gitignore that already ignores the secrets is not changed', async (t) => {
  const text = 'node_modules\r\n.env\r\n.env.*\r\n';
  const root = await projectWith(t, text);
  assert.equal(await ensureSecretIgnores(root), false);
  assert.equal(await read(root), text);
});

test('R4: running it twice adds the block once', async (t) => {
  const root = await projectWith(t, VITE);
  await ensureSecretIgnores(root);
  const once = await read(root);
  assert.equal(await ensureSecretIgnores(root), false);
  assert.equal(await read(root), once);
});

test('R5: the .gitignore chalc writes already names the secrets and gets no second block', async (t) => {
  const root = await projectWith(t, null);
  await ensureGitignore(root, 'nestjs');
  assert.equal(await ensureSecretIgnores(root), false);
  assert.equal(await read(root), gitignoreFor('nestjs'));
});

test('R1: reshaping a project whose scaffolder left a .gitignore adds the secrets block', async (t) => {
  const root = await projectWith(t, VITE);
  await reshapeProject(root, buildArchitectureDecision({ stack: 'react', proposal: 'tienda', architectureId: 'feature-first' }));
  assert.equal(await read(root), `${VITE}\n${[HEADER, '.env', '.env.*', ...TEMPLATES].join('\n')}\n`);
});

test('R5: reshaping a project without .gitignore leaves exactly the one chalc writes', async (t) => {
  const root = await projectWith(t, null);
  await reshapeProject(root, buildArchitectureDecision({ stack: 'nestjs', proposal: 'API', architectureId: 'modular-feature' }));
  assert.equal(await read(root), gitignoreFor('nestjs'));
});
