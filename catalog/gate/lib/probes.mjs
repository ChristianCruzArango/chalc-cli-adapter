// probes.mjs — el archivo de sondas de una spec (spec 041, R1, R4; spec 049, R1). Responsabilidad ÚNICA:
// leer `probes.json` y decir si se puede ejecutar. Razón de cambio: la forma del archivo de sondas.
//
// Este archivo lo emite chalc dentro de `.chalc/gate/lib/`. No edites aquí: se regenera al equipar el repo.
//
// Vive en el árbol del portón porque el portón lo necesita para validar la spec y no importa nada de fuera de
// sí mismo; las sondas (`.chalc/probe/`) lo toman de aquí.
//
// PURO. Una sonda dice qué se le pide al servicio levantado (una petición, un comando o un flujo de
// interfaz) y qué tiene que contestar.
// Un archivo que no se entiende NO se ejecuta a medias: se rechaza entero diciendo por qué.

import { flowProblem } from './flowshape.mjs';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasAny = (expect, keys) => isObject(expect) && keys.some((key) => expect[key] !== undefined);
const named = (probe) => (isObject(probe) && typeof probe.name === 'string' ? probe.name.trim() : '');

// Un requisito de la spec, como lo declara `specparse.mjs`: `R<número>`.
const REQUIREMENT = /^R\d+$/;
const badReq = (probe) => probe.req !== undefined && !(typeof probe.req === 'string' && REQUIREMENT.test(probe.req));

// Lo que toda sonda necesita: nombre, el campo `need` que la define y, si dice qué requisito prueba, que lo parezca.
function commonProblem(probe, need) {
  const name = named(probe);
  if (!name) return 'no-name';
  if (typeof probe[need] !== 'string' || !probe[need].trim()) return `no-${need}:${name}`;
  return badReq(probe) ? `bad-req:${name}` : '';
}

// Por qué una sonda no vale, o ''. `keys` es lo que puede esperar.
const probeProblem = (probe, need, keys) => commonProblem(probe, need) || (hasAny(probe.expect, keys) ? '' : `no-expect:${named(probe)}`);

// Un flujo de interfaz dice SIEMPRE qué requisito prueba.
function uiProblem(probe) {
  const common = commonProblem(probe, 'url');
  if (common) return common;
  return probe.req === undefined ? `no-req:${named(probe)}` : flowProblem(probe, named(probe));
}

const API_KEYS = ['status', 'json', 'contains'];
const CLI_KEYS = ['exit', 'stdout', 'stderr'];
const reqOf = (p) => (p.req === undefined ? {} : { req: p.req });
const apiOf = (p) => ({ name: p.name.trim(), ...reqOf(p), method: String(p.method || 'GET').toUpperCase(), url: p.url, headers: isObject(p.headers) ? p.headers : {}, body: p.body, expect: p.expect });
const cliOf = (p) => ({ name: p.name.trim(), ...reqOf(p), command: p.command, expect: p.expect });
const uiOf = (p) => ({ name: p.name.trim(), req: p.req, url: p.url, steps: p.steps ?? [], expect: p.expect });

// El primer problema del contenido ya leído, o ''.
function contentProblem(api, cli, ui) {
  const all = [...api, ...cli, ...ui];
  if (!all.length) return 'empty';
  const broken = [...api.map((p) => probeProblem(p, 'url', API_KEYS)), ...cli.map((p) => probeProblem(p, 'command', CLI_KEYS)), ...ui.map(uiProblem)].find(Boolean);
  if (broken) return broken;
  const names = all.map(named);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  return repeated ? `duplicate:${repeated}` : '';
}

const refusal = (problem) => ({ api: [], cli: [], ui: [], problem });

/** `{ api, cli, ui, problem }` del texto de un `probes.json`. Con problema, ninguna sonda. */
export function parseProbes(text) {
  let raw;
  try { raw = typeof text === 'string' ? JSON.parse(text) : undefined; } catch { raw = undefined; }
  if (raw === undefined) return refusal('not-json');
  const lists = [raw?.api ?? [], raw?.cli ?? [], raw?.ui ?? []];
  if (!isObject(raw) || !lists.every(Array.isArray)) return refusal('not-object');
  const problem = contentProblem(...lists);
  return problem ? refusal(problem) : { api: lists[0].map(apiOf), cli: lists[1].map(cliOf), ui: lists[2].map(uiOf), problem: '' };
}
