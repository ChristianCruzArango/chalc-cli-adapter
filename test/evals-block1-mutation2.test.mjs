// Spec 044 (evals de las personalizaciones), Bloque 1 — refuerzo de mutación sobre R2k, R2l, R1b, R27b y R1c.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { contentLang } from '../lib/contentlang.mjs';
import { loadRoles, toolsFor } from '../lib/roles.mjs';
import { renderCommand, writeCommand } from '../lib/targetkit/command.mjs';
import { renderLiveCommand } from '../lib/targetkit/livecommand.mjs';
import { renderSpecCommand } from '../lib/targetkit/speccommand.mjs';
import { renderTeamsCommand } from '../lib/targetkit/teamscommand.mjs';
import { renderRole } from '../lib/targetkit/roles.mjs';
import { blockText } from '../lib/targetkit/blocktext.mjs';
import { MANAGED_MARK } from '../lib/targetkit/formats.mjs';
import { formatMcpServer } from '../targets/copilot.mjs';
import { renderSkillRules } from '../targets/cursor.mjs';
import { expectedForOtherTargets } from '../lib/evalsexpected.mjs';
import { sanitizeTerminal } from '../catalog/evals/lib/sanitize.mjs';
import { configDigest } from '../catalog/evals/lib/digest.mjs';
import { realPathInsideRoot } from '../catalog/evals/lib/fsutil.mjs';
import { inventory } from '../catalog/evals/lib/inventory.mjs';
import { classify } from '../catalog/evals/lib/relevance.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_DIR = join(ROOT, 'catalog');

test('R27b: sanitizeTerminal escapa C0, DEL y C1 con cero a la izquierda y tolera null/undefined', () => {
  assert.equal(sanitizeTerminal(null), '');
  assert.equal(sanitizeTerminal(undefined), '');
  assert.equal(sanitizeTerminal('\x00\x07\x09\x0a\x0d\x1b\x1f'), '\\x00\\x07\\x09\\x0a\\x0d\\x1b\\x1f');
  assert.equal(sanitizeTerminal('\x7f\x80\x9b\x9f'), '\\x7f\\x80\\x9b\\x9f');
  assert.equal(sanitizeTerminal(' !~áñ—·«»'), ' !~áñ—·«»');
});

test('R2k: renderCommand, writeCommand y render*Command respetan valores por defecto (claudeExtra y specLang)', async (t) => {
  const sample = {
    name: 'chalc-demo',
    text: {
      es: { description: 'Desc ES', body: ['Cuerpo ES'] },
      en: { description: 'Desc EN', body: ['Body EN'] }
    }
  };
  const active = contentLang('');
  const rendered = renderCommand('claude', sample);
  assert.equal(rendered.path, '.claude/skills/chalc-demo/SKILL.md');
  assert.ok(rendered.content.startsWith(`---\nname: chalc-demo\ndescription: ${sample.text[active].description}\n---\n`), rendered.content);
  assert.ok(rendered.content.includes(sample.text[active].body[0]));
  assert.equal(renderCommand('desconocido', sample), null);

  const dir = await tempDir(t, 'chalc-044-mut2-cmd-');
  const writtenPath = await writeCommand(dir, 'cursor', sample);
  assert.equal(writtenPath, join(dir, '.cursor', 'commands', 'chalc-demo.md'));
  assert.equal(await readFile(writtenPath, 'utf8'), renderCommand('cursor', sample).content);
  assert.equal(await writeCommand(dir, 'desconocido', sample), null);

  const liveDef = renderLiveCommand('claude');
  const specDef = renderSpecCommand('claude');
  const teamsDef = renderTeamsCommand('claude');
  assert.equal(liveDef.content, renderLiveCommand('claude', active).content);
  assert.equal(specDef.content, renderSpecCommand('claude', active).content);
  assert.equal(teamsDef.content, renderTeamsCommand('claude', active).content);
  assert.notEqual(renderLiveCommand('claude', 'es').content, renderLiveCommand('claude', 'en').content);
  assert.notEqual(renderSpecCommand('claude', 'es').content, renderSpecCommand('claude', 'en').content);
  assert.notEqual(renderTeamsCommand('claude', 'es').content, renderTeamsCommand('claude', 'en').content);
});

test('R2k: renderRole genera frontmatter completo, lista de skills e idioma por defecto y explícito', async () => {
  const roles = await loadRoles();
  const revisor = roles.find((role) => role.id === 'revisor');
  assert.ok(revisor);
  const active = contentLang('');

  const byDefault = await renderRole(CATALOG_DIR, revisor);
  assert.equal(byDefault.path, '.claude/agents/revisor.md');
  assert.ok(byDefault.content.startsWith('---\nname: revisor\n'), byDefault.content);
  assert.ok(byDefault.content.includes(`description: `), byDefault.content);
  assert.ok(byDefault.content.includes(`tools: ${toolsFor(revisor).join(', ')}\n---\n`), byDefault.content);
  assert.ok(byDefault.content.includes(active === 'es' ? '(ninguna skill equipada)' : '(no skills equipped)'));

  const withSkillsEn = await renderRole(CATALOG_DIR, revisor, { skills: ['clean-code'], specLang: 'en' });
  const withSkillsEs = await renderRole(CATALOG_DIR, revisor, { skills: ['clean-code'], specLang: 'es' });
  assert.ok(withSkillsEn.content.includes('- `clean-code`'));
  assert.ok(withSkillsEs.content.includes('- `clean-code`'));
  assert.notEqual(withSkillsEn.content, withSkillsEs.content);
  assert.ok(withSkillsEn.content.includes(revisor.summary.en));
  assert.ok(withSkillsEs.content.includes(revisor.summary.es));
});

test('R2k: renderSkillRules y formatMcpServer cubren defaults, descripción vacía, alwaysApply: false e idioma', async (t) => {
  assert.deepEqual(await renderSkillRules({ CATALOG: CATALOG_DIR }), []);

  const fakeCatalog = await tempDir(t, 'chalc-044-mut2-cat-');
  await writeFiles(fakeCatalog, {
    'skills/con-desc/SKILL.md': '---\nname: Con Desc\ndescription: Descripción propia\n---\n# Body\n',
    'skills/sin-desc/SKILL.md': '---\nname: Solo Nombre\n---\n# Body\n'
  });

  const active = contentLang('');
  const defRules = await renderSkillRules({ CATALOG: fakeCatalog, skills: ['con-desc', 'sin-desc'] });
  assert.equal(defRules.length, 2);
  assert.equal(defRules[0].id, '.cursor/rules/chalc-skill-con-desc.mdc');
  assert.equal(defRules[0].path, '.cursor/rules/chalc-skill-con-desc.mdc');
  assert.ok(defRules[0].content.includes('description: Descripción propia\n'), defRules[0].content);
  assert.ok(defRules[0].content.includes('alwaysApply: false\n'), defRules[0].content);
  assert.ok(defRules[0].content.includes(blockText(active).skillRuleBody('Con Desc', 'con-desc')));
  assert.ok(defRules[0].content.includes(`<!-- ${MANAGED_MARK} -->`));

  assert.ok(defRules[1].content.includes('description: Solo Nombre\n'), defRules[1].content);
  assert.ok(defRules[1].content.includes('alwaysApply: false\n'), defRules[1].content);

  const enRules = await renderSkillRules({ CATALOG: fakeCatalog, skills: ['con-desc'], specLang: 'en' });
  const esRules = await renderSkillRules({ CATALOG: fakeCatalog, skills: ['con-desc'], specLang: 'es' });
  assert.notEqual(enRules[0].content, esRules[0].content);

  assert.deepEqual(formatMcpServer({ command: 'npx', args: ['-y', 'x'] }), { type: 'stdio', command: 'npx', args: ['-y', 'x'] });
  assert.deepEqual(formatMcpServer({ type: 'http', url: 'https://example.invalid' }), { type: 'http', url: 'https://example.invalid' });
});

test('R2k, R2l, R1b: expectedForOtherTargets defaults, MCP sin entrada para ubicación secundaria, cursor rule nula y realPathInsideRoot vacío', async (t) => {
  const dir = await tempDir(t, 'chalc-044-mut2-misc-');

  // expectedForOtherTargets con opciones mínimas (defaults de skills, mcps, roles, specLang).
  const minimalExpected = await expectedForOtherTargets(dir, { targetName: 'claude', catalogDir: CATALOG_DIR });
  assert.ok(minimalExpected.every((entry) => entry.kind === 'command'), 'sin skills/mcps/roles solo debe emitir comandos');
  assert.ok(minimalExpected.length > 0);

  // Skill inexistente en disco se omite limpiamente.
  const missingSkillExpected = await expectedForOtherTargets(dir, {
    targetName: 'claude',
    skills: ['no-existe'],
    catalogDir: CATALOG_DIR
  });
  assert.deepEqual(missingSkillExpected.filter((entry) => entry.kind === 'skill'), []);

  // MCP sin root ni digestOfItem → catalog-modified; MCP en otra ubicación sin expected → catalog-modified.
  const fakeHash = 'a'.repeat(64);
  const mcpItem = { kind: 'mcp', id: 'srv', name: 'srv', description: '', path: '.mcp.json', assistants: ['claude'] };
  const [noRootMcp] = await classify([mcpItem], {
    equipped: { version: 1, items: [{ kind: 'mcp', id: 'srv', path: '.mcp.json', digest: fakeHash }] }
  });
  assert.deepEqual([noRootMcp.origin, noRootMcp.relevant, noRootMcp.reason], ['catalog-modified', true, 'catalog-modified']);

  await writeFiles(dir, {
    '.mcp.json': JSON.stringify({ mcpServers: { srv: { command: 'node', args: ['a.js'] } } }),
    '.cursor/mcp.json': JSON.stringify({ mcpServers: { srv: { command: 'node', args: ['a.js'] } } })
  });
  const srvDigest = configDigest({ command: 'node', args: ['a.js'] });
  const mcpItems = await inventory(dir);
  const [untrackedLocMcp] = await classify(mcpItems, {
    root: dir,
    equipped: {
      version: 1,
      items: [{ kind: 'mcp', id: 'srv', path: '.mcp.json', digest: srvDigest }]
    }
  });
  assert.deepEqual([untrackedLocMcp.origin, untrackedLocMcp.relevant, untrackedLocMcp.reason], ['catalog-modified', true, 'catalog-modified']);

  // Regla .cursor/rules/chalc-*.mdc con readText devolviendo null → own.
  const [nullRule] = await classify(
    [{ kind: 'instructions', id: '.cursor/rules/chalc-x.mdc', name: '.cursor/rules/chalc-x.mdc', description: '', path: '.cursor/rules/chalc-x.mdc', assistants: ['cursor'] }],
    { equipped: null, readText: () => null }
  );
  assert.deepEqual([nullRule.origin, nullRule.relevant, nullRule.reason], ['own', true, 'instructions-own']);

  // R1b: realPathInsideRoot con argumentos vacíos o raíz inexistente.
  assert.equal(await realPathInsideRoot('', dir), null);
  assert.equal(await realPathInsideRoot(dir, ''), null);
  assert.deepEqual(await inventory(join(dir, 'no-existe')), []);
});
