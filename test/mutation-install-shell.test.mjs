// Spec 048, T1 (R4) — un comando de instalación que necesita shell no se ejecuta: se muestra.
//
// El paso de mutación de `chalc init` lanza el comando SIN shell, partido por espacios. Con
// `dotnet new tool-manifest && dotnet tool install dotnet-stryker` el `&&` llegaba a `dotnet` como un
// argumento más y la instalación fallaba siempre (en Windows ni se lanzaba). Un comando así no se puede
// ejecutar bien: lo honesto es decirlo y enseñar el comando, no lanzarlo roto.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { installStep } from '../lib/mutationsetup.mjs';
import { runMutationStep } from '../lib/commands/mutationstep.mjs';
import { DICT, lang } from '../lib/i18n.mjs';

// Comandos que solo una shell entiende: encadenados, con tubería, redirección, comillas o sustitución.
const NEEDS_SHELL = [
  'dotnet new tool-manifest && dotnet tool install dotnet-stryker',
  'mutmut run; mutmut export-cicd-stats',
  "uv add --dev 'mutmut>=3.2'",
  'pip install "mutmut"',
  'tool install | tee log',
  'tool install > out.txt',
  'tool install < in.txt',
  'tool install $(whoami)',
  'tool install `whoami`',
  'tool install %PATH%',
  'tool install a^b',
  'tool install (x)',
  'tool install now!',
  'tool install a\nrm -rf x'
];

test('R4 — un comando con operadores de shell, comillas o sustitución no se convierte en paso ejecutable', () => {
  for (const install of NEEDS_SHELL) assert.equal(installStep(install), null, JSON.stringify(install));
});

test('R4 — un comando simple sigue siendo un paso: programa y argumentos por separado', () => {
  assert.deepEqual(installStep('dotnet tool install dotnet-stryker --version 4.16.0 --create-manifest-if-needed'), {
    label: 'dotnet tool install dotnet-stryker --version 4.16.0 --create-manifest-if-needed',
    command: 'dotnet',
    args: ['tool', 'install', 'dotnet-stryker', '--version', '4.16.0', '--create-manifest-if-needed'],
    cwd: 'project'
  });
  // Los caracteres de un paquete con ámbito y versión no son de shell.
  assert.equal(installStep('npm i -D -E @scope/pkg@1.2.3').command, 'npm');
});

// Herramientas resueltas de un repo cualquiera: el paso no conoce ningún stack.
const toolsWith = (install) => ({
  mutation: { install, probe: '.config/tool.json' },
  equip: { ignore: [], configFile: 'tool.conf.json', config: '{}' }
});

function runner(code = 0) {
  const calls = [];
  const runStep = async (step) => { calls.push(step); return { code }; };
  runStep.calls = calls;
  return runStep;
}

test('R4 — aceptada la mutación, un comando que necesita shell NO se ejecuta y se muestra para correrlo a mano', async (t) => {
  const dir = await tempDir(t, 'chalc-048-');
  const install = 'dotnet new tool-manifest && dotnet tool install dotnet-stryker';
  const runStep = runner();
  const lines = await runMutationStep(dir, { want: true, dryRun: false, tools: toolsWith(install), runStep });

  assert.deepEqual(runStep.calls, [], 'no debe lanzarse nada');
  assert.deepEqual(lines, [DICT[lang].initMutationManual(install)]);
  assert.ok(lines[0].includes(install));
});

test('R4 — sin instalar la herramienta no se escribe su configuración', async (t) => {
  const dir = await tempDir(t, 'chalc-048-');
  await runMutationStep(dir, { want: true, dryRun: false, tools: toolsWith('a && b'), runStep: runner() });
  assert.equal(existsSync(join(dir, 'tool.conf.json')), false);
});

test('R4 — el aviso existe en los dos idiomas y nombra el comando', () => {
  for (const code of ['es', 'en']) {
    const text = DICT[code].initMutationManual('a && b');
    assert.ok(text.includes('a && b'), code);
  }
  assert.notEqual(DICT.es.initMutationManual('x'), DICT.en.initMutationManual('x'));
});

test('R4 — un comando simple se sigue ejecutando como antes', async (t) => {
  const dir = await tempDir(t, 'chalc-048-');
  const runStep = runner();
  const lines = await runMutationStep(dir, { want: true, dryRun: false, tools: toolsWith('tool install x --version 1.0.0'), runStep });
  assert.deepEqual(runStep.calls.map((s) => [s.command, ...s.args].join(' ')), ['tool install x --version 1.0.0']);
  // Instalada, deja también la configuración que faltaba: dos líneas, la primera es la de la instalación.
  assert.equal(lines[0], DICT[lang].initMutationInstalled('tool install x --version 1.0.0'));
  assert.equal(existsSync(join(dir, 'tool.conf.json')), true);
});
