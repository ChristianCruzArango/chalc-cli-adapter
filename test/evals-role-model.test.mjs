// Spec 044, R2k: el modelo que `team.json` da a cada rol forma parte de su huella esperada. Sin él, los roles
// que escribe chalc para Claude Code se tomarían por agentes modificados por el usuario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestOf } from '../catalog/gate/lib/integrity.mjs';
import { expectedForOtherTargets } from '../lib/evalsexpected.mjs';
import { evalsStateOf } from '../catalog/live/lib/evalsstate.mjs';
import { emitEvals } from '../lib/evalsemit.mjs';
import { loadRoles } from '../lib/roles.mjs';
import { writeAgentFiles } from '../lib/targetkit/agentfiles.mjs';
import { writeRole } from '../lib/targetkit/roles.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const CATALOG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'catalog');

for (const [name, models] of [['por defecto', null], ['del usuario', { economico: 'mi-modelo', medio: 'mi-modelo', alto: 'mi-modelo' }]]) {
  test(`R2k: la huella esperada de cada rol coincide con el archivo escrito con el modelo ${name}`, async (t) => {
    const root = await tempDir(t);
    if (models) {
      await mkdir(join(root, '.chalc'));
      await writeFile(join(root, '.chalc', 'team.json'), JSON.stringify({ models }));
    }
    const roles = await loadRoles();
    const expected = (await expectedForOtherTargets(root, { targetName: 'codex', roles, specLang: 'es', catalogDir: CATALOG }))
      .filter((entry) => entry.path.startsWith('.claude/agents/'));
    assert.equal(expected.length, roles.length);
    let withModel = 0;
    for (const role of roles) {
      const text = await readFile(await writeRole(root, CATALOG, role, { specLang: 'es' }), 'utf8');
      if (/^model: /m.test(text)) withModel += 1;
      assert.equal(expected.find((entry) => entry.id === role.id).digest, digestOf(text), role.id);
    }
    assert.ok(withModel > 0, 'algún rol debe llevar modelo o la prueba no comprueba nada');
  });
}

for (const target of ['codex', 'copilot', 'cursor', 'antigravity']) {
  test(`R2k: los roles que chalc escribe como agentes de ${target} tienen huella esperada, también si es el equipado`, async (t) => {
    const root = await tempDir(t);
    const roles = await loadRoles();
    const written = await writeAgentFiles(root, CATALOG, target, { roles, specLang: 'es' });
    assert.equal(written.length, roles.length);
    for (const targetName of ['claude', target]) {
      const expected = await expectedForOtherTargets(root, { targetName, roles, specLang: 'es', catalogDir: CATALOG });
      for (const path of written) {
        const text = await readFile(join(root, ...path.split('/')), 'utf8');
        assert.equal(expected.find((entry) => entry.path === path)?.digest, digestOf(text), `${targetName}: ${path}`);
      }
    }
  });
}

test('R2k: con Copilot, los roles de chalc son genéricos y un agente del usuario con el nombre de un rol sigue siendo suyo', async (t) => {
  const root = await tempDir(t);
  const roles = await loadRoles();
  const mine = '.github/agents/revisor.agent.md';
  await mkdir(join(root, '.github', 'agents'), { recursive: true });
  await writeFile(join(root, ...mine.split('/')), '---\nname: revisor\ndescription: El mío.\n---\nHaz lo mío.\n');
  const warn = t.mock.method(console, 'warn', () => {});
  await writeAgentFiles(root, CATALOG, 'copilot', { roles, specLang: 'es' });
  assert.equal(warn.mock.callCount(), 1);
  await emitEvals(root, { equipped: { targetName: 'copilot', roles, specLang: 'es' } });
  const { relevant } = await evalsStateOf(root);
  assert.deepEqual(relevant.filter((item) => item.kind === 'agent').map((item) => item.id), ['revisor']);
});

test('R2k: con la guarda de Antigravity instalada, la huella esperada incluye la línea que la activa (spec 050, R16)', async (t) => {
  const { enableHooks, disableHooks } = await import(new URL('../lib/guardtargets.mjs', import.meta.url).href);
  const root = await tempDir(t);
  const roles = await loadRoles();
  const written = await writeAgentFiles(root, CATALOG, 'antigravity', { roles, specLang: 'es' });
  const matches = async (when) => {
    const expected = await expectedForOtherTargets(root, { targetName: 'antigravity', roles, specLang: 'es', catalogDir: CATALOG });
    for (const path of written) {
      const text = await readFile(join(root, ...path.split('/')), 'utf8');
      assert.equal(expected.find((entry) => entry.path === path)?.digest, digestOf(text), `${when}: ${path}`);
    }
  };
  assert.equal((await enableHooks(root, 'antigravity')).status, 'added');
  assert.ok((await readFile(join(root, '.agents', 'agents', 'revisor.md'), 'utf8')).includes('hooks: [.agents/hooks/revisor.json]'));
  await matches('con la guarda');
  // Reequipar la conserva, y quitarla devuelve la huella de antes.
  await writeAgentFiles(root, CATALOG, 'antigravity', { roles, specLang: 'es' });
  await matches('tras reequipar');
  await disableHooks(root, 'antigravity');
  await matches('sin la guarda');
});
