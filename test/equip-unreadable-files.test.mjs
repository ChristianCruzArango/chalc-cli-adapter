// Spec 045 (equipar sin escribir a través de enlaces) — test Red de la revisión final: un archivo del usuario que
// existe dentro del proyecto pero no se puede leer (p. ej. creado por root con 0600) no se vacía ni se sobrescribe;
// equipar lo salta, avisa con su ruta y termina (R2b).

import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { equipForSpec } from '../lib/commands/equip.mjs';

const POSIX_NOT_ROOT = { skip: process.platform === 'win32' || process.getuid?.() === 0 };
const CONTENT = 'CONTENIDO DEL USUARIO\n';

for (const [target, files] of [
  ['claude', ['CLAUDE.md', '.gitignore', '.chalc/gate.json', 'specs/constitution.md']],
  ['codex', ['AGENTS.md']]
]) {
  test(`R2b: equipar ${target} no vacía ni sobrescribe archivos ilegibles del usuario y avisa`, POSIX_NOT_ROOT, async (t) => {
    const root = await tempDir(t, `chalc-045-unreadable-${target}-`);
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'r045', scripts: { test: 'node --version' } }));
    for (const rel of files) {
      await mkdir(dirname(join(root, rel)), { recursive: true });
      await writeFile(join(root, rel), CONTENT);
      await chmod(join(root, rel), 0o000);
    }
    const warnings = [];
    t.mock.method(console, 'warn', (...args) => { warnings.push(args.join(' ')); });
    t.mock.method(console, 'log', () => {});
    try {
      await equipForSpec(root, 'lite', target, { specLang: 'es' });
    } finally {
      for (const rel of files) await chmod(join(root, rel), 0o644);
    }
    for (const rel of files) {
      assert.equal(await readFile(join(root, rel), 'utf8'), CONTENT, `${rel} debe quedar intacto`);
      assert.ok(warnings.some((line) => line.includes(rel)), `debe avisar de ${rel}:\n${warnings.join('\n').slice(0, 800)}`);
    }
  });
}
