// packet.mjs — el paquete de evidencia de una entrega (spec 049, R5–R8). Responsabilidad ÚNICA: armarlo con lo que
// dejaron las herramientas y decir si sigue valiendo. Razón de cambio: qué lleva el paquete y cuándo deja de valer.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Lo arma `team.mjs deliver`, no el rol: nada de lo que redacte quien entrega entra aquí. No es infalsificable
// —quien controla la terminal puede fabricar un resultado ANTES de entregar—; lo que garantiza es que después nadie
// lo cambia sin que se note: ni el paquete, ni sus fuentes, ni el código que midieron.

import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isPlainObject } from '../../gate/lib/data.mjs';
import { digestOf } from '../../gate/lib/integrity.mjs';
import { redsIn } from '../../gate/lib/tdd.mjs';
import { onlyEvidenceSince } from './evidence.mjs';
import { git } from './git.mjs';
import { packetTasks, requirementCoverage } from './packetreqs.mjs';
import { packetText, readBounded } from './packetstore.mjs';
import { isUi } from './uicheck.mjs';

export { packetRel, writePacket } from './packetstore.mjs';

const VERSION = 1;
const MAX_NAME = 120;
const SHA256 = /^[0-9a-f]{64}$/;
const KINDS = new Set(['api', 'cli', 'ui']);

// De dónde sale cada dato. Son las únicas fuentes que un paquete puede nombrar.
const sourcesOf = (spec) => ({
  gate: '.chalc/gate.state.json', tdd: '.chalc/tdd.jsonl', probes: '.chalc/probe-out/results.json',
  design: '.chalc/design-out/measurements.json', tasks: `${spec}/tasks.md`, spec: `${spec}/spec.md`
});

const readRel = (dir, rel) => readBounded(join(dir, ...rel.split('/')));
const jsonOf = (text) => { try { return JSON.parse(text); } catch { return null; } };

// Cada fuente se lee UNA vez: la huella es la del mismo texto del que salen los datos.
async function readSources(dir, spec) {
  const texts = {};
  const sources = {};
  for (const [name, rel] of Object.entries(sourcesOf(spec))) {
    const text = await readRel(dir, rel);
    texts[name] = text ?? '';
    if (text !== null) sources[rel] = digestOf(text);
  }
  return { texts, sources };
}

const matching = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : '');
const oneLine = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '');

// Una sonda, solo con datos que tienen forma: el detalle de sus fallos es texto libre y no entra.
const probeFacts = (probe) => ({
  name: oneLine(probe.name), kind: KINDS.has(probe.kind) ? probe.kind : '', req: matching(probe.req, /^R\d+$/),
  ok: probe.ok === true, screenshot: matching(probe.screenshot, /^[\w-]+\.png$/)
});

// Las sondas de ESTA spec sobre ESTE código; un resultado de otra cosa no es evidencia de esta entrega.
function probesFrom(dir, spec, saved) {
  if (saved?.spec !== spec || !Array.isArray(saved.probes) || !onlyEvidenceSince(dir, spec, saved.commit)) return [];
  return saved.probes.filter(isPlainObject).map(probeFacts);
}

async function designFrom(dir, spec, saved) {
  const valid = typeof saved?.findings === 'number' && onlyEvidenceSince(dir, spec, saved.commit) && await isUi(dir, spec);
  return valid ? { findings: saved.findings } : null;
}

// Las claves en orden, a cualquier profundidad: el mismo contenido da el mismo texto.
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  return isPlainObject(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])])) : value;
}

/** sha256 (64 hex) del paquete en su forma canónica, sin contar su propio `digest`. */
export function packetDigest({ digest: _own, ...packet }) {
  return createHash('sha256').update(JSON.stringify(sorted(packet))).digest('hex');
}

/**
 * El paquete de lo que hay en `dir` para `spec`. `files` es el diff de la entrega y `gate`, la corrida que la
 * respalda (`passedGate`). Lo que no aplica va como `null` o lista vacía.
 */
export async function buildPacket(dir, spec, { files = [], gate = null } = {}) {
  const { texts, sources } = await readSources(dir, spec);
  const tasks = packetTasks({ spec, tasksText: texts.tasks, reds: redsIn(texts.tdd) });
  const probes = probesFrom(dir, spec, jsonOf(texts.probes));
  const packet = {
    version: VERSION, spec, commit: git(dir, ['rev-parse', 'HEAD']).out, files,
    gate: gate && { verdict: gate.verdict, score: gate.score, head: String(jsonOf(texts.gate)?.head ?? '') },
    tasks: tasks.map(({ id, req, red }) => ({ id, req, red })),
    probes,
    design: await designFrom(dir, spec, jsonOf(texts.design)),
    requirements: requirementCoverage({ specText: texts.spec, tasks, probes }),
    sources
  };
  return { ...packet, digest: packetDigest(packet) };
}

/** El paquete de `spec` en `dir`, o null si no hay, no se entiende o es de otra spec. No dice si sigue valiendo. */
export async function readPacket(dir, spec) {
  const packet = jsonOf(await packetText(dir, spec));
  const known = isPlainObject(packet) && packet.version === VERSION && packet.spec === spec && isPlainObject(packet.sources);
  return known && matching(packet.digest, SHA256) ? packet : null;
}

// ¿Es la huella que lleva el paquete la de su contenido? Uno que no se puede recorrer no lo es.
function ownDigest(packet) {
  try { return packetDigest(packet) === packet.digest; } catch { return false; }
}

// ¿Sigue cada fuente que nombra el paquete como cuando se armó? Una que no es de esta spec no se abre siquiera.
async function sourcesIntact(dir, spec, sources) {
  const known = new Set(Object.values(sourcesOf(spec)));
  for (const [rel, digest] of Object.entries(sources)) {
    const text = known.has(rel) ? await readRel(dir, rel) : null;
    if (text === null || digestOf(text) !== digest) return false;
  }
  return true;
}

/**
 * Por qué no vale el paquete de `spec` en `dir`: '' si vale, `missing`, `stale` o `altered`. Se pregunta en este orden:
 *   1. `missing`: no hay, no se entiende o es de otra spec.
 *   2. `altered`: su contenido no casa con su huella, o su huella no es `delivered` (la que registró la entrega).
 *      Va antes que `stale` porque de un paquete tocado no se cree ni el commit.
 *   3. `stale`: desde su commit cambió algo más que evidencia y la propia spec. Va antes que las fuentes porque
 *      volver a medir código nuevo las cambia, y eso no es una trampa: es una entrega vieja.
 *   4. `altered`: una fuente ya no es la que era.
 * Quien pueda leer el registro debe pasar `delivered` (el `packet` del evento `delivered`): sin él, rehacer el
 * paquete CON su huella no se nota.
 */
export async function packetProblem(dir, spec, { delivered = '' } = {}) {
  const packet = await readPacket(dir, spec);
  if (!packet) return 'missing';
  if (!ownDigest(packet) || (delivered && delivered !== packet.digest)) return 'altered';
  if (!onlyEvidenceSince(dir, spec, packet.commit)) return 'stale';
  return await sourcesIntact(dir, spec, packet.sources) ? '' : 'altered';
}
