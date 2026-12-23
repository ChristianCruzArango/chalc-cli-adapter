// snapshot.mjs — los hechos del repo (spec 008, R8, R11). Responsabilidad ÚNICA: leer el estado del
// repo y entregarlo como datos. Razón de cambio: de dónde salen los hechos.
//
// Este archivo lo emite chalc dentro de `.chalc/next/lib/`. No edites aquí: ajusta `.chalc/gate.json`.
//
// Es el ÚNICO módulo del advisor con efectos, y eso es deliberado: al concentrar aquí el I/O,
// `decide.mjs` queda puro y su tabla de prioridad se puede probar rama por rama sin fixtures. La
// contrapartida es que todo el riesgo vive en este archivo, con una obligación que el resto no
// tiene: no romperse. Un advisor que revienta deja al asistente sin siguiente paso, que es peor que
// no tener advisor. Por eso cada lectura falla hacia un `problem`, nunca hacia una excepción (R11).
//
// Prohibición (R8): SOLO LECTURA. Ni crear, ni modificar, ni borrar — el advisor observa el estado,
// no participa en él.

import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { currentBranch, headCommit, taskScope } from '../../gate/lib/changed.mjs';
import { scopeHash } from '../../gate/lib/fingerprint.mjs';
import { CONFIG_REL, loadConfig } from '../../gate/lib/config.mjs';
import { pendingKeys } from '../../gate/lib/pending.mjs';
import { STATE_REL } from '../../gate/lib/evidence.mjs';
import { textOf } from '../../gate/lib/data.mjs';
import { activeSpecFile } from '../../gate/lib/spec.mjs';
import { specFacts } from '../../gate/lib/specfacts.mjs';
import { readSeal } from '../../gate/lib/specseal.mjs';
import { lastRed, readReds, taskKeyOf } from '../../gate/lib/tdd.mjs';
import { allReviews, lastReview } from './review.mjs';
import { contractDrift } from './contract.mjs';
import { unreadMail } from './mail.mjs';
import { parseGateState } from './state.mjs';
import { readMemoryFacts } from './memory.mjs';
import { tasksProgress, currentTask } from './tasks.mjs';

export const REVIEW_REL = '.chalc/review.md';

// Puertas por defecto, iguales a las que el portón escribe en `gate.json`. Se repiten aquí porque un
// repo equipado con una versión anterior de chalc no las tendrá, y el defecto seguro es el
// comportamiento de siempre: revisor obligatorio. Las aprobaciones del usuario (la spec y el cierre) no son
// puertas configurables (spec 024, R12; spec 028, R7): un `flow.approvals` antiguo se ignora.
const FLOW_DEFAULT = { review: { required: true } };

// Roles cuando `gate.json` no los declara — un repo equipado antes de la spec 009. Tratarlo como
// "sin roles" desactivaría la revisión EN SILENCIO al actualizar chalc, que es lo peor que podría
// pasar. Se cae al único rol que existía entonces, respetando su knob de entonces.
const rolesOr = (declared, review) => (Array.isArray(declared) && declared.length
  ? declared
  : [{ id: 'revisor', order: 10, cadence: 'task', required: review.required !== false }]);


const mtimeOf = async (path) => { try { return (await stat(path)).mtimeMs; } catch { return 0; } };

// Lo pedido, o el problema que impidió leerlo. Ninguna lectura puede tumbar al advisor.
async function attempt(problems, label, read, fallback) {
  try { return await read(); } catch (err) { problems.push(`${label}: ${err.message}`); return fallback; }
}

// Las tareas salen SOLO de la carpeta activa (spec 024, R1, R2): una spec nueva sin `tasks.md` no hereda en
// silencio las de la feature anterior. Por eso el lector por defecto es `activeSpecFile`.
//
// Lo que el advisor necesita saber de la carpeta ACTIVA (spec 024): sus problemas de coherencia, su huella y
// si el usuario aprobó esa huella. Sale del mismo lector que usa el portón, para que no puedan discrepar.
async function readSpecs(root, specDir, task) {
  const facts = await specFacts(root, specDir);
  // El sello de CIERRE de esa carpeta (spec 028): para qué huella y qué evidencia del portón se dio.
  const closed = facts.dir ? await readSeal(root, facts.dir, 'feature') : null;
  return {
    specs: {
      dir: facts.dir, problem: facts.problem, pinned: facts.pinned, problems: facts.problems,
      fingerprint: facts.fingerprint, approved: facts.approved, sealDate: facts.seal ? Date.parse(facts.seal.date) : 0
    },
    closing: closed ? { fingerprint: closed.fingerprint, evidence: Date.parse(closed.evidence) } : null,
    // ¿La tarea en curso ya registró su rojo, o declaró que no lleva tests? (spec 030, R11)
    tdd: { red: Boolean(facts.dir && lastRed(await readReds(root), taskKeyOf(facts.dir, task))) }
  };
}

// El tasks.md de la spec vigente, con su fecha — que es lo que distingue un verde sin reclamar de
// uno ya reclamado (R9).
async function readTasks(root, specDir, findSpec) {
  const found = await findSpec(root, specDir, 'tasks.md');
  if (!found) return { hasTasksFile: false, done: 0, total: 0, current: '', mtime: 0 };

  const { done, total } = tasksProgress(found.text);
  // `dir` y `text` (spec 020): el tablero muestra la spec y la lista entera sin volver a buscar tasks.md.
  return { hasTasksFile: true, done, total, current: currentTask(found.text), mtime: await mtimeOf(join(root, found.path)), dir: found.dir, text: found.text };
}

// El alcance de la tarea (spec 013, R8), tolerante a todo.
//
// El advisor mide la frescura sobre esta lista, así que quién esté en ella decide si manda a correr
// el portón. Medirla sobre archivos que no son de esta tarea invalidaría la evidencia buena de hoy
// por algo que nadie tocó, una y otra vez — ese archivo ajeno no se va a arreglar solo.
//
// Y "no sé qué cambió" entra como PROBLEMA, no como lista vacía. Son dos conclusiones opuestas: la
// lista vacía dice que no hay trabajo pendiente y puede acabar cerrando la feature; el "no sé" es
// justo el caso en el que hay que parar y preguntar (spec 008, R11).
async function readScope(problems, read) {
  let scope;
  try {
    scope = await read();
  } catch (err) {
    problems.push(`.chalc/gate/lib/changed.mjs: ${err.message}`);
    return { files: [], source: 'none', undetermined: false };
  }

  // Un lector inyectado puede devolver solo la lista: el alcance de siempre, ya determinado.
  const resolved = Array.isArray(scope)
    ? { files: scope, source: 'given', undetermined: false }
    : { files: [], source: 'none', undetermined: false, ...(scope || {}) };

  if (resolved.undetermined) problems.push('scope-undetermined');
  return resolved;
}

// La fecha del fuente cambiado más reciente. Sin cambios es 0, no "ahora": inventar un instante
// invalidaría cualquier evidencia y mandaría a correr el portón para siempre.
async function newestOf(root, files) {
  let newest = 0;
  for (const file of files) newest = Math.max(newest, await mtimeOf(join(root, file)));
  return newest;
}

// La deriva entre la copia del contrato de este lado y la del dueño (spec 010, R1).
//
// Es la única lectura que sale del repo, y va acotada al workspace. Todo lo que pueda fallar —un lado
// movido, un contrato que no existe, permisos— cae a "sin deriva": mandar a sincronizar contra un
// archivo que no está sería peor que callar, y R12 prohíbe que un canal secundario bloquee el ciclo.
async function readContract(root, sides, specDir, findSpec) {
  const nothing = { differs: false, lines: 0, ownerId: '', minePath: '', ownerPath: '' };
  if (!sides?.enabled || !sides.owner || sides.me === sides.owner) return nothing;

  const owner = (sides.peers || []).find((p) => p.id === sides.owner);
  if (!owner) return nothing;

  const mine = await findSpec(root, specDir, join('contracts', 'api.md'));
  if (!mine) return nothing;

  const ownerPath = join(owner.path, mine.path);
  const theirs = await textOf(join(root, ownerPath));

  return {
    ...contractDrift(mine.text, theirs),
    ownerId: sides.owner,
    minePath: mine.path.replace(/\\/g, '/'),
    ownerPath: ownerPath.replace(/\\/g, '/')
  };
}

// ¿Es una app móvil? (spec 014, R28). Flutter, React Native y los proyectos nativos llevan su carpeta de
// plataforma en la raíz; con ella, la checklist de seguridad exige también los grupos de MASVS.
export const isMobileRepo = (root) => existsSync(join(root, 'android')) || existsSync(join(root, 'ios'));

// El tasks.md de la spec vigente, o el problema que impidió leerlo.
const tasksOrProblem = (problems, root, specDir, findSpec) => attempt(
  problems, 'tasks.md',
  () => readTasks(root, specDir, findSpec),
  { hasTasksFile: false, done: 0, total: 0, current: '', mtime: 0 }
);

// Cómo se trabaja en este repo: puertas, roles y lados, con los defaults de siempre para lo que el
// `gate.json` no declare.
function flowOf(gateConfig) {
  const review = { ...FLOW_DEFAULT.review, ...(gateConfig.flow?.review || {}) };
  return {
    review,
    roles: rolesOr(gateConfig.flow?.roles, review),
    sides: gateConfig.flow?.sides
  };
}

// Lo que se sabe de los otros lados del workspace (spec 010): si el contrato del dueño cambió y si hay
// avisos sin leer. Fuera de un workspace, nada.
const sidesFacts = async (problems, { root, sides, specDir, findSpec }) => ({
  contract: await attempt(problems, 'contrato del lado dueño',
    () => readContract(root, sides, specDir, findSpec),
    { differs: false, lines: 0, ownerId: '', minePath: '', ownerPath: '' }),
  mail: await attempt(problems, 'buzón',
    () => (sides?.enabled && sides.mail ? unreadMail(join(root, sides.mail), sides.me) : { unread: 0, from: [] }),
    { unread: 0, from: [] })
});

// El estado del portón y la huella del contenido que su evidencia dice haber revisado, recalculada
// AHORA (F-07): si no coincide, alguien cambió el código después del portón o el estado no salió
// de esta corrida.
async function gateFacts(root, now) {
  const parsed = parseGateState(await textOf(join(root, STATE_REL)), { now });
  return parsed.exists ? { ...parsed, currentScopeHash: await scopeHash(root, parsed.scopeFiles) } : parsed;
}

// Lo que le falta a `gate.json` para medir, calculado AHORA desde sus campos y no desde la lista `pending` que
// quedó guardada al equipar: quien rellena el comando a mano se desbloquea sin volver a equipar. Sin config
// legible no hay campos que mirar: eso ya lo dice el portón al correr, y aquí no se inventa una lista.
const pendingOf = (loaded) => (loaded?.config && !loaded.error ? pendingKeys(loaded.config) : []);

// Los hechos del repo en `root`. Las lecturas del portón se inyectan para poder probar el manejo de
// fallos sin romper la instalación. Devuelve el snapshot que consume `decide`.
export async function snapshot(root, {
  changed = taskScope, branch = currentBranch, config = loadConfig, findSpec = activeSpecFile, head = headCommit, now = Date.now()
} = {}) {
  const problems = [];
  const loaded = await attempt(problems, CONFIG_REL, () => config(root), null);
  const gateConfig = loaded?.config || {};

  const scope = await readScope(problems, () => changed(root));
  const currentRef = await attempt(problems, 'git', () => branch(root), '');

  const specDir = gateConfig.spec?.dir || 'specs';
  const tasks = await tasksOrProblem(problems, root, specDir, findSpec);
  const { specs, closing, tdd } = await attempt(problems, 'specs', () => readSpecs(root, specDir, tasks.current), { specs: null, closing: null, tdd: { red: false } });

  const gate = await gateFacts(root, now);
  const currentHead = await attempt(problems, 'git', () => head(root), '');
  const reviewText = await textOf(join(root, REVIEW_REL));
  const flow = flowOf(gateConfig);

  return {
    tasks,
    specs,
    closing,
    tdd,
    gate: { ...gate, pending: pendingOf(loaded) },
    review: { ...lastReview(reviewText), entries: allReviews(reviewText) },
    // `touched` (spec 020, R15): todo lo que la tarea cambió, config incluida; las citas de un rol valen contra eso.
    changed: { files: scope.files, touched: scope.touched || [], newestMtime: await newestOf(root, scope.files), source: scope.source, undetermined: scope.undetermined },
    flow,
    ...await sidesFacts(problems, { root, sides: flow.sides, specDir, findSpec }),
    git: { isRepo: !!currentRef, branch: currentRef, head: currentHead || '' },
    now,
    platform: { mobile: isMobileRepo(root) },
    // Lo que la memoria del proyecto sabe de la tarea en curso (spec 015). Solo lectura.
    memory: await readMemoryFacts(root, { specDir, task: tasks.current, findSpec }),
    // El idioma del SPEC, no el del CLI. Solo afecta al motivo: la acción y el comando nunca se traducen.
    lang: gateConfig.language || 'en',
    problems
  };
}
