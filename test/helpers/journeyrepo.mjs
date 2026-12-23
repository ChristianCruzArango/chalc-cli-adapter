// test/helpers/journeyrepo.mjs — una feature ya integrada, para los tests del recorrido (spec 049, bloque D).
// Responsabilidad ÚNICA: dejar un repo con sus specs, sus sondas y su worktree de integración, y correr `team.mjs`
// con un navegador de mentira. Los eventos se escriben directos: aquí no se prueba la entrega.

import { join } from 'node:path';
import { tempDir } from './tmpdir.mjs';
import { commitAll, gitRepo, specFiles, writeFiles } from './teamrepo.mjs';
import { main } from '../../catalog/team/team.mjs';
import { ensureIntegration } from '../../catalog/team/lib/integration.mjs';
import { appendEvent } from '../../catalog/team/lib/ledger.mjs';

export const A = 'specs/027-checkout';
export const B = 'specs/028-recibos';
/** Una sonda de comando que corre un script del repo: sin caracteres que `cmd.exe` rechace. */
export const cli = (name, script, req) => ({ name, ...(req ? { req } : {}), command: `node ${script}`, expect: { exit: 0 } });
export const flow = (extra = {}) => ({ name: 'pagar', req: 'R2', url: 'http://localhost:3000/pago', steps: [], expect: [{ url: '/pago' }], ...extra });

/** Un navegador de mentira que cuenta cuántas veces se abre y se cierra. */
export function browser() {
  const state = { launched: 0, closed: 0 };
  const results = { 'Target.createBrowserContext': { browserContextId: 'C' }, 'Target.createTarget': { targetId: 'T' }, 'Target.attachToTarget': { sessionId: 'S' }, 'Page.captureScreenshot': { data: '' } };
  const page = ({ expression }) => ({ result: { value: expression.includes('return progress(') ? 'complete' : 'http://localhost:3000/pago' } });
  const session = { send: async (method, params) => (method === 'Runtime.evaluate' ? page(params) : results[method] || {}) };
  return { state, launch: async () => { state.launched += 1; return { session, close: async () => { state.closed += 1; } }; } };
}

/**
 * Una feature `pagos` con las specs A y B integradas. `probes` es { [spec]: contenido de probes.json (objeto o texto) }.
 * `integrated: false` la deja sin integrar y sin worktree. Devuelve { root, int, run(...args), journey(...args), close() }.
 */
export async function integratedFeature(t, { probes = {}, roles = [], language = 'es', files = {}, integrated = true } = {}) {
  const base = await tempDir(t, 'chalc-049-journey-');
  const own = Object.entries(probes).map(([spec, content]) => [`${spec}/probes.json`, typeof content === 'string' ? content : JSON.stringify(content)]);
  const root = await gitRepo(base, {
    '.chalc/gate.json': JSON.stringify({ language, spec: { dir: 'specs' }, flow: { roles } }), '.gitignore': '.chalc/evidence/\n.chalc/team/\n',
    'bien.js': 'process.exit(0);\n', 'mal.js': 'process.exit(3);\n', ...specFiles('027-checkout'), ...specFiles('028-recibos'), ...Object.fromEntries(own), ...files
  });
  await appendEvent(root, { type: 'feature_opened', feature: 'pagos', agent: 'nativo' });
  for (const spec of [A, B]) await appendEvent(root, { type: 'spec_added', feature: 'pagos', spec });
  const int = join(base, 'repo.chalc-wt', 'int-pagos');
  if (integrated) {
    const place = await ensureIntegration(root, 'pagos', 'HEAD');
    if (!place.ok) throw new Error(place.err);
    // Algo que la rama del usuario no tiene todavía: si no, git ya la daría por fusionada.
    await writeFiles(int, { 'src/integrado.txt': 'x\n' });
    commitAll(int, 'integrado');
    for (const spec of [A, B]) await appendEvent(root, { type: 'integrated', spec, head: 'abc' });
  }
  const fake = browser();
  const run = async (args, launch = fake.launch) => {
    const lines = [];
    const code = await main({ argv: ['node', 'team.mjs', ...args], cwd: root, write: (line) => lines.push(line), probes: { launch, flowOptions: { stepMs: 30, pollMs: 1 } } });
    return { code, text: lines.join('\n'), lines };
  };
  return { root, int, state: fake.state, run, journey: (launch, ...args) => run(['journey', '--feature', 'pagos', ...args], launch), close: () => run(['close', '--feature', 'pagos']) };
}
