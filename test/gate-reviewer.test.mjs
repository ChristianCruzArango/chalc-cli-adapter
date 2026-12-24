// T28 (R12) — el agente revisor, en el formato de cada target.
//
// Es la otra mitad del portón. El portón mide lo medible —score, líneas, fronteras, citas, rutas— y
// no opina. El revisor juzga lo que solo se puede juzgar leyendo: si el test comprueba el requisito
// o solo lo acompaña, si la abstracción es la correcta, si el nombre dice lo que hace. Separarlos es
// lo que evita que el portón alucine y que el revisor se pierda contando líneas.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadRoles } from '../lib/roles.mjs';
import { AGENT_FILE_TARGETS, agentFile } from '../lib/targetkit/agentfiles.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = join(ROOT, 'catalog');

const SKILLS = ['clean-code', 'mutation-testing'];

async function project() {
  const dir = await mkdtemp(join(tmpdir(), 'chalc-reviewer-'));
  await mkdir(join(dir, 'specs'), { recursive: true });
  await writeFile(join(dir, 'specs', 'constitution.md'), '# Constitución\n', 'utf8');
  return dir;
}

// Equipa el proyecto con un target y devuelve el texto de TODOS sus archivos de asistente juntos:
// el revisor tiene que estar en alguno, y cada target elige cuál. `specLang` va explícito porque el
// revisor se escribe en el idioma del SPEC, no en el del CLI que corre los tests.
async function equipWith(name, specLang = 'español') {
  const dir = await project();
  const target = await import(`../targets/${name}.mjs`);
  // Desde la spec 009 los roles salen de sus contratos y el target los recibe; este test invoca al
  // target directamente, así que se los pasa igual que hace `equipForSpec`.
  const roles = await loadRoles();
  await target.apply({ projectPath: dir, CATALOG, skills: SKILLS, mcps: [], methods: [], stacks: [], specLang, roles, dryRun: false });
  return dir;
}

async function assistantText(dir) {
  const parts = [];
  // AGENTS.md ya solo nombra al rol (spec 050, R21): sus instrucciones llegan por el agente propio de cada asistente.
  const agents = AGENT_FILE_TARGETS.map((target) => agentFile(target, 'revisor'));
  const files = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.github/copilot-instructions.md', '.claude/agents/revisor.md', ...agents];
  for (const rel of files) {
    if (existsSync(join(dir, ...rel.split('/')))) parts.push(await readFile(join(dir, ...rel.split('/')), 'utf8'));
  }
  const rules = join(dir, '.cursor', 'rules');
  if (existsSync(rules)) {
    for (const f of await readdir(rules)) parts.push(await readFile(join(rules, f), 'utf8'));
  }
  return parts.join('\n');
}

const TARGETS = ['claude', 'codex', 'copilot', 'cursor', 'antigravity'];

// ── el revisor llega en los cinco formatos ────────────────────────────────────────────────────

test('every target writes the reviewer somewhere the assistant will read it', async () => {
  for (const name of TARGETS) {
    const text = await assistantText(await equipWith(name));

    assert.match(text, /revisor/i, `${name} no proyecta el revisor`);
  }
});

// Claude Code tiene subagentes de verdad: el revisor va como agente propio, no como un párrafo más
// dentro de CLAUDE.md que compite por atención con todo lo demás.
test('the claude target writes the reviewer as a real subagent', async () => {
  const dir = await equipWith('claude');

  const agent = await readFile(join(dir, '.claude', 'agents', 'revisor.md'), 'utf8');
  assert.match(agent, /^---\r?\n[\s\S]*?\r?\n---/, 'el subagente necesita frontmatter');
  assert.match(agent, /^name:\s*revisor/m);
  assert.match(agent, /^description:\s*\S/m);
});

// R12 decía que el revisor NO modifica archivos, y en Claude Code eso no se pedía: se concedía o no
// se concedía. La spec 008 (R15) lo ENMIENDA para un único archivo, `.chalc/review.md`: sin bitácora
// el advisor no puede comprobar que el revisor pasó, y el olvido volvería a depender de la buena fe
// del mismo agente que se beneficia de olvidar.
//
// Lo que este test protege ahora es que la excepción siga siendo excepción: se concede `Write` y
// nada más. `Edit` y `NotebookEdit` modifican archivos que ya existen, que es lo que R12 prohíbe.
test('the claude reviewer can only write its own logbook, nothing else', async () => {
  const dir = await equipWith('claude');

  const agent = await readFile(join(dir, '.claude', 'agents', 'revisor.md'), 'utf8');
  const tools = /^tools:\s*([^\r\n]+)/m.exec(agent);
  assert.ok(tools, 'el subagente debe declarar sus herramientas');

  assert.match(tools[1], /\bWrite\b/, 'sin Write no puede dejar la bitácora que el advisor exige');
  for (const forbidden of ['Edit', 'NotebookEdit']) {
    assert.ok(!tools[1].includes(forbidden), `el revisor no puede tener ${forbidden}: edita código existente`);
  }
  assert.match(agent, /\.chalc\/review\.md/, 'la plantilla acota por escrito a qué archivo');
});

// Desde la spec 021 (R4) Cursor lee AGENTS.md: el revisor va en el bloque, no en una regla `.mdc` aparte.
test('the cursor target writes the reviewer in the AGENTS.md block', async () => {
  const dir = await equipWith('cursor');

  assert.match(await readFile(join(dir, 'AGENTS.md'), 'utf8'), /revisor/i);
  assert.ok(!existsSync(join(dir, '.cursor', 'rules', 'chalc-revisor.mdc')));
});

// ── qué dice el revisor ───────────────────────────────────────────────────────────────────────

// El diff dejó de ser lo que el revisor lee (spec 013, R9). Pedirle "el `git diff` de la tarea" era
// pedirle un cálculo que el sistema no sabía hacer: no había marca de dónde empezaba la tarea, así
// que el límite lo ponía el modelo. Ahora la lista de archivos está escrita en la evidencia y el
// revisor la toma de ahí — un dato, no una deducción.
test('the reviewer is told what to read: the evidence, its scope and the constitution', async () => {
  for (const name of TARGETS) {
    const text = await assistantText(await equipWith(name));

    assert.match(text, /\.chalc\/gate\.md/, `${name}: el revisor debe leer la evidencia`);
    assert.match(text, /Alcance de la tarea|Task scope/, `${name}: el revisor debe tomar de ahí su alcance`);
    assert.match(text, /specs\/constitution\.md/, `${name}: el revisor debe auditar contra la constitución`);
  }
});

// Las skills activas de ESE repo: un revisor de back no debe auditar contra reglas de Flutter.
test('the reviewer lists the active skills of this repo', async () => {
  for (const name of TARGETS) {
    const text = await assistantText(await equipWith(name));

    for (const skill of SKILLS) {
      assert.match(text, new RegExp(skill), `${name}: falta la skill ${skill} en el revisor`);
    }
  }
});

test('the reviewer is told to answer OK or a numbered list, and never to edit', async () => {
  for (const name of TARGETS) {
    const text = await assistantText(await equipWith(name));

    assert.match(text, /\bOK\b/, `${name}: falta el veredicto OK`);
    assert.match(text, /modific/i, `${name}: falta la prohibición de modificar archivos`);
  }
});

// El revisor habla el idioma del spec, no el del CLI: vive en el repo del usuario.
test('the reviewer is written in the language of the spec', async () => {
  const es = await assistantText(await equipWith('claude', 'español'));
  const en = await assistantText(await equipWith('claude', 'english'));

  assert.match(es, /No modificas archivos/);
  assert.match(en, /You do not modify files/);
});

// El portón ya midió: repetirlo sería ruido, y peor, invitaría al revisor a opinar sobre cifras que
// no calculó — que es de donde salen los "score 92%" inventados.
test('the reviewer is told not to re-judge what the gate already measured', async () => {
  const dir = await equipWith('claude');

  const agent = await readFile(join(dir, '.claude', 'agents', 'revisor.md'), 'utf8');
  assert.match(agent, /portón|gate/i);
});
