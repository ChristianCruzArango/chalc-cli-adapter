// Spec 044, T27. Fronteras y flujo local, sin servicios externos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { itemSources, projectTree } from '../catalog/evals/lib/aisources.mjs';
import { buildAuthorPrompt, parseAuthorReply, evalFromCase, proposeEvals, acceptProposal } from '../catalog/evals/lib/author.mjs';
import { main } from '../catalog/evals/evals.mjs';
import { assistantFor } from '../catalog/evals/lib/assistants/index.mjs';
import { readEvalFile, parseYamlSubset } from '../catalog/evals/lib/evalfile.mjs';
import { lintEval } from '../catalog/evals/lib/evallint.mjs';
import { MESSAGES } from '../catalog/evals/lib/i18n.mjs';

const item = { kind: 'skill', id: 'notas', paths: ['.claude/skills/notas/SKILL.md'] };
const first = { name: 'resumen', prompt: 'Resume', expected: 'Solo cambios', expectations: ['Cita 15'], files: {} };
const proposal = (cases, target = item) => JSON.stringify({ item: target, cases });
const folder = '.chalc/evals-out/proposals/skill.notas';
const skill = { [item.paths[0]]: '---\nname: notas\ndescription: versión\n---\nResume cambios.' };

async function fake(t, reply, event = {}, exit = 0) {
  const script = join(await tempDir(t), 'fake.cjs');
  const data = { type: 'result', result: reply, total_cost_usd: 0.25, ...event };
  await writeFile(script, `process.stdin.resume();process.stdin.on('end', () => {
    console.log(JSON.stringify(${JSON.stringify(data)})); process.exitCode = ${exit};
  });`);
  return { ...assistantFor('claude'), command: ({ prompt }) => ({ file: process.execPath, args: [script], stdin: prompt }) };
}

async function cli(root, assistant, ...args) {
  const lines = [];
  const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, assistant, write: s => lines.push(s) });
  return { code, text: lines.join('\n') };
}

test('R30, R31: YAML de un caso solo con expectativas, sin habilitar otras colecciones en línea', () => {
  assert.deepEqual(parseYamlSubset('checks: []\n'), { ok: true, value: { checks: [] } });
  for (const line of ['other: []', 'checks: [a]', 'files: {}']) assert.equal(parseYamlSubset(line).ok, false);
  const lint = fields => lintEval({ name: 'x', target: 'mcp:a', type: 'capability', cases: [{ ...fields, name: 'n', prompt: 'p' }] }, 'f');
  assert.deepEqual(lint({ checks: [], expectations: ['a'.repeat(300)], expected: 'a'.repeat(2000) }), []);
  for (const fields of [{ checks: [] }, { checks: [], expectations: [1] }, { checks: [], expectations: ['   '] },
    { checks: [], expectations: ['a'], expected: 1 }, { checks: [{ kind: 'diff-empty', id: 'expectation-1' }], expectations: ['A'] }]) {
    assert.ok(lint(fields).length > 0);
  }
});

for (const lang of ['es', 'en']) test(`R30, R35 (${lang}): author requiere aprobación, accept filtra varios casos y conserva los existentes`, async t => {
  const root = await tempDir(t);
  await writeFiles(root, { ...skill, '.chalc/gate.json': JSON.stringify({ language: lang }) });
  const forbidden = { id: 'claude', command: () => assert.fail(), parse: () => assert.fail() };
  const plan = await cli(root, forbidden, 'author', 'notas');
  assert.equal(plan.code, 0);
  // R43: sin contexto del usuario el plan anuncia 2 llamadas (elegir contexto + redactar), antes 1.
  for (const piece of ['claude', '2', '--yes', MESSAGES[lang].costUnknown]) assert.ok(plan.text.includes(piece), plan.text);
  assert.equal(existsSync(join(root, folder)), false);
  const cases = [first, { ...first, name: 'otra' }, { ...first, name: 'tercera' }];
  const approved = await cli(root, await fake(t, JSON.stringify({ cases })), 'author', 'skill:notas', '--yes');
  assert.equal(approved.code, 0, approved.text);
  assert.match(approved.text, /tercera/);
  const args = ['accept', 'notas', '1', '--case', 'otra', '--case', 'tercera'];
  const accepted = await cli(root, forbidden, ...args);
  assert.equal(accepted.code, 0, accepted.text);
  assert.match(accepted.text, /otra.eval.yaml/);
  assert.match(accepted.text, /tercera.eval.yaml/);
  assert.doesNotMatch(accepted.text, /resumen/);
  assert.equal(existsSync(join(root, 'evals', 'notas', 'resumen.eval.yaml')), false);
  assert.notEqual((await cli(root, forbidden, ...args)).text, accepted.text);
  for (const invalid of [['author'], ['author', 'notas', '--bad'], ['accept', 'notas', '0'], [...args, '--case'], ['accept', 'notas', '7']]) {
    assert.equal((await cli(root, forbidden, ...invalid)).code, 1);
  }
});

test('R30, R35: fuentes de la skill, árbol ordenado, sin enlaces, binarios ni metadatos privados', async t => {
  const root = await tempDir(t);
  const base = '.claude/skills/notas';
  const external = await tempDir(t);
  await writeFiles(external, { 'secret.md': 'secreto' });
  const files = { [item.paths[0]]: 'ñ', [base + '/a.bin']: 'x\0', [base + '/b/x']: 'abc', [base + '/c']: 'z',
    'f.md': 'f', 'lib/a': 'a', 'lib/z': 'z', 'lib/node_modules/x': 'x', '.git/config': 'x',
    '.chalc/evals-out/run.json': 'x', [base + '/.git/x']: 'x', [base + '/node_modules/x']: 'x' };
  await writeFiles(root, files);
  await symlink(external, join(root, base, 'link'), 'junction');
  const paths = [item.paths[0], base + '/a.bin', base + '/b/x', base + '/c', 'f.md', 'lib/a', 'lib/z'];
  assert.deepEqual(await projectTree(root), paths);
  assert.deepEqual(await projectTree(root, { max: 2 }), paths.slice(0, 2));
  assert.deepEqual(await projectTree(root, { max: 0 }), []);
  const expected = [0, 2, 3].map(i => ({ path: paths[i], text: files[paths[i]] }));
  assert.deepEqual(await itemSources(root, item), expected);
  assert.deepEqual(await itemSources(root, item, { maxFiles: 1 }), expected.slice(0, 1));
  assert.deepEqual(await itemSources(root, item, { maxBytes: 2 }), expected.slice(0, 1));
  assert.deepEqual(await itemSources(root, item, { maxFiles: 0 }), []);
  const agent = { kind: 'agent', paths: ['f.md', 'lib/z', 'f.md', '../escape', base + '/link/secret.md', 'missing'] };
  assert.deepEqual(await itemSources(root, agent), [{ path: 'f.md', text: 'f' }, { path: 'lib/z', text: 'z' }]);
  assert.deepEqual(await itemSources(root, { kind: 'agent', path: 'lib/a' }), [{ path: 'lib/a', text: 'a' }]);
});

test('R30, R35: topes predeterminados de cantidad y bytes', async t => {
  const root = await tempDir(t);
  const base = '.claude/skills/notas/';
  const files = Object.fromEntries(Array.from({ length: 310 }, (_, i) => [base + 'f' + i, 'x']));
  await writeFiles(root, { ...files, [item.paths[0]]: 'x'.repeat(65536) });
  assert.equal((await projectTree(root)).length, 300);
  assert.deepEqual(await itemSources(root, item), [{ path: item.paths[0], text: 'x'.repeat(65536) }]);
  await writeFiles(root, skill);
  assert.equal((await itemSources(root, item)).length, 20);
});

test('R30a: solo campos del contrato, nombres portables, rutas y límites por caso y por archivo', () => {
  const parse = patch => parseAuthorReply(JSON.stringify({ cases: [{ ...first, ...patch }] }), item);
  const check = { id: 'x', kind: 'file-exists', path: 'a/report.md' };
  const edges = {
    name: '1' + 'a-4'.repeat(19) + '-x', prompt: 'x'.repeat(4000), expected: 'x'.repeat(2000),
    expectations: Array(10).fill('x'.repeat(300)), checks: [check],
    files: Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['a/' + i, 'ñ'.repeat(32768)]))
  };
  assert.deepEqual(parse(edges), { ok: true, cases: [edges] });
  assert.equal(parseAuthorReply(proposal(Array.from({ length: 5 }, (_, i) => ({ ...first, name: String(i) }))), item).ok, true);
  for (const patch of [
    { name: 'a'.repeat(61) }, { name: 'a.b' }, { name: '-foo' }, { name: 'nul' }, { name: 1 }, { name: 'F' },
    { name: '' }, { name: 'a\n' }, { prompt: 'x'.repeat(4001) }, { prompt: null }, { prompt: '  ' },
    { expected: undefined }, { expected: 6 }, { expected: 'x'.repeat(2001) }, { expectations: undefined },
    { expectations: [' '] }, { expectations: ['x'.repeat(301)] }, { expectations: 'x' },
    { files: [] }, { files: null }, { files: 'x' }, { files: { x: 1 } }, { files: { x: 'x\0' } },
    { setup: {} }, { checks: null }, { checks: [null] }, { checks: [check, check] },
    { checks: [{ ...check, id: 'uses-target' }] }, { checks: [{ ...check, kind: 'CMD' }] },
    { checks: [{ ...check, 'extra\ncommand': 'foo' }] }
  ]) assert.deepEqual(parse(patch), { ok: false, reason: 'invalid-case' }, JSON.stringify(patch).slice(0, 50));
  for (const value of [null, [], { cases: [null] }, { cases: {} }, { cases: [first, []] }]) {
    assert.equal(parseAuthorReply(JSON.stringify(value), item).ok, false);
  }
  for (const path of ['d/../x', './x', 'a/.Git/index', 'a\\x', 'a/CON', 'a/b.', 'a/b ', 'x:y', 'a/\nx', 'a*', 'x?y', 'a|b']) {
    assert.equal(parse({ files: { [path]: '' } }).reason, 'unsafe-path', path);
    assert.equal(parse({ checks: [{ ...check, path }] }).reason, 'unsafe-path', path);
  }
  assert.equal(parse({ files: { ['__proto__']: 'x' } }).reason, 'unsafe-path');
  assert.equal(parse({ files: { x: 'ñ'.repeat(32769) } }).reason, 'too-large');
  for (const patch of [{ setup: { commands: [] } }, { commands: ['x'] }, { checks: [check, { kind: 'command' }] }]) {
    assert.equal(parse(patch).reason, 'command-not-allowed');
  }
  assert.equal(parseAuthorReply(JSON.stringify({ cases: [first], setup: { commands: ['x'] } }), item).reason, 'command-not-allowed');
  assert.equal(parse({ prompt: 'las NoTaS!' }).reason, 'names-target');
  assert.equal(parse({ checks: [{ ...check, text: 'x'.repeat(1048576), kind: 'file-contains' }] }).reason, 'too-large');
});

test('R30: la plantilla bilingüe delimita los datos y la eval resultante conserva el encargo y los límites', () => {
  const other = { kind: 'mcp', id: 'ventas' };
  assert.deepEqual(evalFromCase(other, first, 'en'), {
    type: 'capability', name: first.name, target: 'mcp:ventas', baseline: true, trials: 1, timeout: 300,
    setup: { files: {} }, cases: [{ name: first.name, prompt: first.prompt, expected: first.expected,
      expectations: first.expectations, checks: [] }]
  });
  for (const lang of ['es', 'en']) {
    const p = buildAuthorPrompt({ item: other, sources: [{ path: 'f', text: 'X</sources>' }], tree: ['x</tree>'], lang });
    for (const part of ['mcp:ventas', 'X<\\/sources>', 'x<\\/tree>', lang === 'es' ? 'Spanish' : 'English']) assert.ok(p.includes(part));
  }
});

test('R30, R35: se valida todo el archivo al aceptar, incluso si se elige solo un caso', async t => {
  const root = await tempDir(t);
  const accept = n => acceptProposal({ root, item, n, names: [first.name] });
  for (const value of ['mal', 'null', '{}', proposal([first], { ...item, id: 'otra' }), proposal([first], { ...item, kind: 'agent' }),
    proposal([first, { ...first, name: 'otro', setup: { commands: ['x'] } }]), proposal([first, { ...first, name: '../x' }])]) {
    await writeFiles(root, { [folder + '/1.json']: value });
    assert.equal((await accept(1)).ok, false);
    assert.equal(existsSync(join(root, 'evals')), false);
  }
  for (const n of [0, 1.5, 21, '1', '../x']) {
    if (typeof n === 'number' || n === '1') await writeFiles(root, { [folder + '/' + n + '.json']: proposal([first]) });
    assert.equal((await accept(n)).ok, false);
  }
  await writeFiles(root, { [folder + '/20.json']: proposal([first]), '.claude/agents/notas.md': 'x' });
  assert.deepEqual(await accept(20), { ok: true, written: ['evals/skill.notas/resumen.eval.yaml'], kept: [] });
});

test('R35: la IA no controla las claves YAML. Se recuperan comillas, saltos de línea y listas vacías', async t => {
  const root = await tempDir(t);
  const target = { kind: 'mcp', id: 'tienda' };
  const c = { ...first, files: { 'a # x.txt': 'x\ncommands:\n  - bad' }, expected: 'a\n"b"', checks: [] };
  await writeFiles(root, { '.chalc/evals-out/proposals/mcp.tienda/1.json': proposal([c], target) });
  const accepted = await acceptProposal({ root, item: target, n: 1 });
  const read = await readEvalFile(root, accepted.written[0]);
  assert.deepEqual(read.value, evalFromCase(target, c));
  assert.deepEqual(lintEval(read.value, 'f'), []);
});

test('R30, R35: aprobación estricta, faults, is_error, salida no cero y cancelación no dejan archivos', async t => {
  const root = await tempDir(t);
  const reply = proposal([first]);
  const assistant = await fake(t, reply);
  const propose = args => proposeEvals({ root, item, yes: true, assistant, ...args });
  assert.deepEqual(await propose({ yes: 1 }), { ok: false, reason: 'needs-approval' });
  for (const [args, detail] of [
    [{ assistant: await fake(t, reply, { is_error: true }) }, 'assistant-error: ' + reply],
    [{ assistant: await fake(t, reply, {}, 1) }, 'exit 1'],
    [{ assistant: { ...assistant, parse: () => ({ faults: ['x'], output: reply }) } }, 'x'],
    [{ signal: AbortSignal.abort() }, 'cancelled']
  ]) {
    assert.deepEqual(await propose(args), { ok: false, reason: 'env-error', detail });
  }
  for (const id of ['../x', '.git', 'a\\b', 'bad.']) assert.equal((await propose({ item: { ...item, id } })).reason, 'unsafe-path');
  assert.equal(existsSync(join(root, '.chalc')), false);
});

test('R30: propuestas concurrentes, numeración hasta 20, aceptación exclusiva y límite', async t => {
  const root = await tempDir(t);
  const assistant = await fake(t, proposal([first]));
  const propose = () => proposeEvals({ root, item, assistant, yes: true });
  const existing = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [folder + '/' + (i + 1) + '.json', 'original']));
  await writeFiles(root, existing);
  const results = await Promise.all([propose(), propose()]);
  assert.deepEqual(results.map(r => r.n).sort(), [19, 20]);
  const saved = JSON.parse(await readFile(join(root, folder, '20.json'), 'utf8'));
  assert.deepEqual(saved.item, item);
  // R44 (brief 42): la propuesta guarda además la partición; un solo caso es de mejora.
  assert.deepEqual(saved.cases, [{ ...first, split: 'train' }]);
  assert.equal(saved.costUsd, 0.25);
  assert.equal(new Date(saved.createdAt).toISOString(), saved.createdAt);
  assert.equal(await readFile(join(root, folder, '1.json'), 'utf8'), 'original');
  assert.deepEqual(await propose(), { ok: false, reason: 'limit' });
  const accept = () => acceptProposal({ root, item, n: 20 });
  const accepted = await Promise.all([accept(), accept()]);
  assert.deepEqual(accepted.map(r => r.written.length).sort(), [0, 1]);
  assert.deepEqual(accepted.map(r => r.kept.length).sort(), [0, 1]);
});

test('R35: ni propuestas ni evals atraviesan enlaces intermedios, incluso dentro del proyecto', async t => {
  const root = await tempDir(t);
  const dest = join(root, 'otro');
  await writeFiles(root, { 'otro/file': 'x', [folder + '/1.json']: proposal([first]) });
  await symlink(dest, join(root, 'evals'), 'junction');
  assert.deepEqual(await acceptProposal({ root, item, n: 1 }), { ok: false, reason: 'unsafe-path' });
  await symlink(dest, join(root, folder, '2.json'), 'junction');
  const assistant = await fake(t, proposal([first]));
  assert.deepEqual(await proposeEvals({ root, item, assistant, yes: true }), { ok: false, reason: 'unsafe-path' });
  assert.equal(existsSync(join(dest, 'notas')), false);
});

test('R30, R35: raíces, rutas alias y presupuestos no amplían las fuentes del elemento', async t => {
  const root = await tempDir(t);
  const dirs = ['sub/../sub/file', 'sub\\file', 'sub//file', 'sub/link/file', '.git/config', 'node_modules/pkg/file'];
  await writeFiles(root, { 'file': 'raíz', 'sub/file': 'x', 'sub/empty': '', '.git/config': 'privado', 'node_modules/pkg/file': 'privado' });
  await symlink(join(root, 'sub'), join(root, 'sub', 'link'), 'junction');
  assert.deepEqual(await itemSources(root, { kind: 'agent', paths: dirs }), []);
  assert.deepEqual(await itemSources(root, { kind: 'skill', paths: ['file'] }), [{ path: 'file', text: 'raíz' }]);
  assert.deepEqual(await itemSources(root, { kind: 'skill', paths: ['sub/link/file'] }), []);
  assert.deepEqual(await itemSources(root, { kind: 'agent', paths: ['sub/empty'] }, { maxBytes: 0 }), []);
  assert.deepEqual(await itemSources(root, { kind: 'agent', paths: ['file'] }, { maxBytes: 4 }), []);
  assert.deepEqual(await projectTree(join(root, 'missing')), []);
});

test('R30: aceptar un nombre desconocido no escribe los demás', async t => {
  const root = await tempDir(t);
  await writeFiles(root, { [folder + '/1.json']: proposal([first]) });
  assert.deepEqual(await acceptProposal({ root, item, n: 1, names: ['otro', first.name] }), { ok: false, reason: 'invalid-case' });
  assert.equal(existsSync(join(root, 'evals')), false);
});

test('R30, R35: una carpeta de skill nunca incluye archivos de sus vecinas ni la salida de evals', async t => {
  const root = await tempDir(t);
  await writeFiles(root, { ...skill, '.claude/skills/vecina/SKILL.md': 'vecina', '.chalc/evals-out/coste': 'interno' });
  const src = await itemSources(root, { kind: 'skill', paths: ['.claude/skills/notas', '.chalc/evals-out', '.chalc/evals-out/coste'] });
  assert.deepEqual(src, [{ path: item.paths[0], text: skill[item.paths[0]] }]);
  const untrusted = await itemSources(root, { kind: 'agent', paths: ['.claude/./skills/notas/SKILL.md'] });
  assert.deepEqual(untrusted, []);
});

test('R30, R35: rutas demasiado largas y comandos en la raíz del JSON', () => {
  const parse = fields => parseAuthorReply(JSON.stringify({ cases: [first], ...fields }), item);
  assert.equal(parse({ commands: [] }).reason, 'command-not-allowed');
  assert.equal(parse({ cases: [{ ...first, files: { ['x'.repeat(4097)]: 'x' } }] }).reason, 'unsafe-path');
  assert.equal(parse({ cases: [{ ...first, files: 1 }] }).reason, 'invalid-case');
});

test('R35: la CLI muestra el motivo traducido y escapa controles en el texto propuesto', async t => {
  const root = await tempDir(t);
  await writeFiles(root, skill);
  const bad = await cli(root, await fake(t, 'mal'), 'author', 'notas', '--yes');
  assert.deepEqual(bad, { code: 1, text: MESSAGES.en.aiWaiting(10) + '\n' + MESSAGES.en.proposalErrors.unparseable });
  const assistant = await fake(t, proposal([{ ...first, prompt: 'x\u001b[32m\u202e' }]));
  const result = await cli(root, assistant, 'author', 'notas', '--yes');
  assert.equal(result.code, 0);
  assert.ok(result.text.includes('x\\x1b[32m\\u202e'));
  assert.deepEqual(Object.keys(MESSAGES.es.proposalErrors).sort(), Object.keys(MESSAGES.en.proposalErrors).sort());
  assert.deepEqual(Object.keys(MESSAGES.es).sort(), Object.keys(MESSAGES.en).sort());
});

test('R35: directorios de propuestas redirigidos al propio proyecto se rechazan antes del lanzamiento', async t => {
  const root = await tempDir(t);
  await writeFiles(root, { 'dest/proposals/skill.notas/1.json': proposal([first]), '.chalc/file': 'x' });
  await symlink(join(root, 'dest'), join(root, '.chalc', 'evals-out'), 'junction');
  assert.deepEqual(await acceptProposal({ root, item, n: 1 }), { ok: false, reason: 'no-proposal' });
  assert.deepEqual(await proposeEvals({ root, item, yes: true }), { ok: false, reason: 'unsafe-path' });
});

test('R35: una opción que consume --yes como valor no aprueba el lanzamiento del runner ni del calificador', async t => {
  const root = await tempDir(t);
  const file = 'evals/notas/resumen.eval.json';
  await writeFiles(root, { ...skill, [file]: JSON.stringify(evalFromCase(item, first)) });
  const assistant = { id: 'claude', command: () => assert.fail('sin aprobación') };
  const res = await cli(root, assistant, 'run', file, '--model', '--yes');
  assert.equal(res.code, 0);
  assert.ok(res.text.includes(MESSAGES.en.planJudge(2)));
  assert.equal(existsSync(join(root, '.chalc', 'evals-out')), false);
});
