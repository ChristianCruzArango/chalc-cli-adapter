// server.mjs — el servidor del tablero (spec 020, R1, R3, R5). Responsabilidad ÚNICA: servir la página y el
// estado del repo y las acciones de evals, solo en local. Razón de cambio: qué se sirve y con qué garantías.
//
// Este archivo lo emite chalc dentro de `.chalc/live/`. Lo lanza `node .chalc/live.mjs` en segundo plano; no
// hace falta invocarlo a mano.
//
// El estado es el del advisor (snapshot + decide + reasonOf): el tablero no lee el repo por su cuenta. Solo
// `127.0.0.1`, y además se comprueba la cabecera `Host` —sin eso, una página cualquiera podría
// leer el tablero con un DNS rebinding—. Las acciones POST exigen además origen local y token (044, R24).

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REVIEW_REL, snapshot } from '../next/lib/snapshot.mjs';
import { decide } from '../next/lib/decide.mjs';
import { reasonOf } from '../next/lib/i18n.mjs';
import { STATE_REL } from '../gate/lib/evidence.mjs';
import { ACTIVITY_REL } from './lib/activity.mjs';
import { USAGE_REL } from './lib/usage.mjs';
import { hasConstitution, readSpecFiles } from './lib/specfiles.mjs';
import { loadConfig } from '../gate/lib/config.mjs';
import { readProject } from './lib/project.mjs';
import { viewOf } from './lib/view.mjs';
import { teamOf } from './lib/team.mjs';
import { evalsStateOf, runDetail } from './lib/evalsstate.mjs';
import { handleEvalsPost, isLocalHost } from './lib/evalsactions.mjs';
import { aiToolsOf } from './lib/evalstools.mjs';
import { readStatus } from '../team/lib/ledger.mjs';
import { pageHtml } from './lib/page.mjs';
import { announce, idleTimer, retire } from './lib/lifecycle.mjs';

export const IDLE_MS = 15 * 60 * 1000;

const textOr = async (path, fallback) => { try { return await readFile(path, 'utf8'); } catch { return fallback; } };
const jsonOr = async (path) => { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; } };

// El idioma: el de gate.json; si lo deja vacío, el que se eligió al equipar (R22); si no, inglés.
const languageOf = (config, project) => config.language || project.lang || 'en';

/** El idioma del tablero de `root`. Solo lee dos archivos: la página lo pide sin armar el estado (R2b). */
export async function langOf(root) {
  return languageOf((await loadConfig(root)).config, await readProject(root));
}

/** El estado del repo en `root`, listo para la página. */
export async function buildState(root) {
  const s = await snapshot(root);
  const decision = decide(s);
  const { config } = await loadConfig(root);
  const specDir = config.spec?.dir || 'specs';
  const project = await readProject(root);
  const lang = languageOf(config, project);
  const view = viewOf({
    snapshot: { ...s, lang }, decision, reason: reasonOf(decision.action, decision.facts, lang),
    state: await jsonOr(join(root, STATE_REL)), tasksText: s.tasks?.text || '', activityText: await textOr(join(root, ACTIVITY_REL), ''),
    usage: await jsonOr(join(root, USAGE_REL)),
    reviewText: await textOr(join(root, REVIEW_REL), ''),
    specFiles: await readSpecFiles(root, specDir), constitution: hasConstitution(root, specDir), harness: project.target
  });
  // El equipo (spec 032, R13) y los evals (spec 044, R22): calculados desde disco en cada sondeo.
  const [teamStatus, evals, tools] = await Promise.all([readStatus(root), evalsStateOf(root), aiToolsOf(root)]);
  return { ...view, team: teamOf(teamStatus), evals: { ...evals, tools } };
}

const RUN_PATH_RE = /^\/evals\/run\/([0-9]{8}-[0-9]{6}-[a-z0-9]{6})\.json$/;

const HEADERS = {
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'"
};

function send(res, status, type, body) {
  res.writeHead(status, { ...HEADERS, 'content-type': `${type}; charset=utf-8` });
  res.end(body);
}

// El 500 de una petición que falló a medias: si ya salieron las cabeceras, solo queda cerrarla.
function failed(res) {
  try { if (res.headersSent) res.end(); else send(res, 500, 'text/plain', 'page unavailable'); } catch { /* conexión ya cerrada */ }
}

// Lo que contesta a UNA petición. La página no arma el estado (git incluido): con ella pregunta `live.mjs` si el
// tablero vive, y en una máquina lenta el estado pasaba del plazo y se levantaba otro tablero (R2b).
async function answer(req, res, ctx) {
  const url = typeof req.url === 'string' ? req.url : '';
  if (req.method === 'POST' && url.startsWith('/evals/')) {
    const result = await handleEvalsPost(req, url.slice('/evals/'.length), ctx);
    return send(res, result.status, 'application/json', JSON.stringify(result.body));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'read-only');
  if (req.headersDistinct.host?.length !== 1 || !isLocalHost(req.headers.host, ctx.port)) return send(res, 403, 'text/plain', 'forbidden');
  if (url === '/') return send(res, 200, 'text/html', ctx.page(await ctx.lang(ctx.root), ctx.token));
  if (url === '/state.json') {
    let view;
    try { view = await ctx.state(ctx.root); } catch { return send(res, 500, 'text/plain', 'state unavailable'); }
    return send(res, 200, 'application/json', JSON.stringify(view));
  }
  const runMatch = RUN_PATH_RE.exec(url);
  if (!runMatch) return send(res, 404, 'text/plain', 'not found');
  const run = await runDetail(ctx.root, runMatch[1]);
  return run ? send(res, 200, 'application/json', JSON.stringify(run)) : send(res, 404, 'text/plain', 'not found');
}

/** Levanta el tablero en un puerto libre de `127.0.0.1`. Devuelve `{ url, close }`. */
export function createLiveServer({
  root, idleMs = IDLE_MS, state = buildState, lang = langOf, page = pageHtml,
  onIdle = () => {}, makeIdle = idleTimer, spawnRun
}) {
  return new Promise((done, fail) => {
    const token = randomBytes(32).toString('hex');
    const idle = makeIdle(idleMs, onIdle);
    // Un fallo al responder (la página que no se arma, una respuesta ya enviada) es un 500 de ESA petición:
    // como rechazo sin atender tumbaría el servidor entero.
    const server = createServer((req, res) => {
      idle.touch();
      answer(req, res, {
        port: server.address().port, state, lang, root, page, token, spawnRun
      }).catch(() => failed(res));
    });
    // La URL sale de la dirección en la que escucha DE VERDAD: si algún día dejara de ser solo local, se vería.
    server.once('error', (error) => { idle.stop(); fail(error); });
    server.listen(0, '127.0.0.1', () => done({
      url: `http://${server.address().address}:${server.address().port}/`,
      close: () => new Promise((closed) => { idle.stop(); server.close(() => closed()); server.closeAllConnections?.(); })
    }));
  });
}

// Entrada: `node server.mjs <raíz> [minutos]`. La lanza `live.mjs` desacoplada; se anuncia al escuchar y se
// retira y termina cuando pasa el tiempo sin que nadie mire.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] || process.cwd());
  const minutes = Number(process.argv[3]);
  let live;
  live = await createLiveServer({
    root, idleMs: minutes > 0 ? minutes * 60 * 1000 : IDLE_MS,
    onIdle: async () => { await retire(root, process.pid); await live.close(); process.exit(0); }
  });
  await announce(root, { url: live.url, pid: process.pid });
}
