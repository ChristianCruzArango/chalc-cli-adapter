// `chalc init` — un stack o una arquitectura mal escritos terminan con un error claro, sin traza.
// R3: un stack desconocido (incluidos los nombres heredados de Object.prototype) da «stack no soportado».
// R4: un `--architecture` que no es del stack lista las válidas y no crea nada; sin la flag, nada cambia.
// El CLI corre en dry-run y con `--no-ai`: no se descarga nada ni se llama a ningún modelo.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getStack, listStacks, suggestArchitectures, resolveArchitecture, scaffoldSteps, verifySteps } from '../lib/init.mjs';
import { requestedArchitecture } from '../lib/commands/initarch.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CLI = fileURLToPath(new URL('../bin/chalc.mjs', import.meta.url));
const INHERITED = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'prototype'];
const UNSUPPORTED = { es: /Stack no soportado: /, en: /Unsupported stack: / };
const BAD_ARCH = { es: /Arquitectura no válida/, en: /Invalid architecture/ };

async function runCli(t, args, lang) {
  const home = await tempDir(t, 'chalc-init-args-');
  const r = spawnSync(process.execPath, [CLI, 'init', ...args, '--no-ai', '--yes', '--dry-run'], {
    encoding: 'utf8', cwd: home, input: '', timeout: 60000,
    env: { ...process.env, HOME: home, USERPROFILE: home, CHALC_LANG: lang, LANG: 'C', LC_ALL: '' }
  });
  return { ...r, out: `${r.stdout}\n${r.stderr}`, home };
}

test('R3: getStack ignores names inherited from Object.prototype', () => {
  for (const name of INHERITED) {
    assert.equal(getStack(name), null, name);
    assert.deepEqual(suggestArchitectures(name, null), [], name);
    assert.equal(resolveArchitecture(name, 'x'), null, name);
    assert.deepEqual(verifySteps(name), [], name);
    assert.throws(() => scaffoldSteps(name, 'x', 'demo'), /stack/i, name);
  }
  for (const { id } of listStacks()) assert.equal(getStack(id.toUpperCase()).label, getStack(id).label);
});

for (const lang of ['es', 'en']) {
  test(`R3: the CLI rejects an inherited stack name like any unknown one (${lang})`, async (t) => {
    for (const name of ['constructor', '__proto__', 'noexiste']) {
      const r = await runCli(t, [`--stack=${name}`, '--name', 'demo'], lang);
      assert.notEqual(r.status, 0, `${name}: salió con 0`);
      assert.match(r.out, UNSUPPORTED[lang], `${name}: ${r.out}`);
      assert.match(r.out, /angular, nestjs/, 'debe listar los stacks disponibles');
      assert.doesNotMatch(r.out, /is not a function|\n\s+at .+:\d+:\d+/, `${name}: traza o error interno`);
    }
  });

  test(`R4: an unknown --architecture fails listing the valid ones and creates nothing (${lang})`, async (t) => {
    const r = await runCli(t, ['fastify', 'demo', '--architecture', 'clean-hexagnal'], lang);
    assert.notEqual(r.status, 0);
    assert.match(r.out, BAD_ARCH[lang], r.out);
    assert.match(r.out, /clean-hexagnal/);
    for (const a of getStack('fastify').architectures) assert.ok(r.out.includes(a.id), `falta ${a.id}`);
    assert.doesNotMatch(r.out, /\n\s+at .+:\d+:\d+/);
    assert.doesNotMatch(r.out, /fastify-cli@/, 'no debe llegar al resumen ni al plan');
    assert.deepEqual(readdirSync(r.home), [], 'no debe crear nada en disco');
  });
}

test('R4: the architecture is checked BEFORE the proposal document is read', async (t) => {
  // Con el documento inexistente Y la arquitectura mal escrita, manda el error de la arquitectura:
  // se valida nada más conocer el stack, antes de leer o preguntar otra cosa.
  const r = await runCli(t, ['fastify', 'demo', '--doc', 'no-existe.docx', '--architecture', 'clean-hexagnal'], 'es');
  assert.notEqual(r.status, 0);
  assert.match(r.out, BAD_ARCH.es, r.out);
  assert.doesNotMatch(r.out, /no-existe\.docx/, r.out);
});

test('R4: an architecture of ANOTHER stack is rejected too', () => {
  assert.throws(() => requestedArchitecture('dotnet', 'modular-feature-first'), (e) => e.message.includes('clean-architecture') && e.message.includes('modular-feature-first'));
  assert.throws(() => requestedArchitecture('angular', true));   // `--architecture` sin valor
  assert.throws(() => requestedArchitecture('angular', 'constructor'));
});

test('R4: a valid architecture is accepted, also with other casing or spaces', () => {
  assert.equal(requestedArchitecture('fastify', 'clean-hexagonal'), 'clean-hexagonal');
  assert.equal(requestedArchitecture('fastify', '  Clean-Hexagonal '), 'clean-hexagonal');
});

test('R4: without the flag nothing changes — no id requested, the default is used', async (t) => {
  for (const empty of [undefined, '', false, null]) assert.equal(requestedArchitecture('angular', empty), '');
  const r = await runCli(t, ['fastify', 'demo'], 'es');
  assert.equal(r.status, 0, r.out);
  const expected = suggestArchitectures('fastify', { complexity: 'baja', signals: [] }).find((a) => a.recommended);
  assert.ok(r.out.includes(typeof expected.label === 'string' ? expected.label : expected.label.es), r.out);
});

test('R4: with a valid flag the CLI uses that architecture', async (t) => {
  const r = await runCli(t, ['fastify', 'demo', '--architecture', 'clean-hexagonal'], 'en');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /Fastify Clean \/ Hexagonal/);
});
