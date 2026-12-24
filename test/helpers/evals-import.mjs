// Spec 044, R47. Proyecto y HOME temporales con sesiones sintéticas de Claude. Nunca se lee la carpeta real.
import { mkdir, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { main } from '../../catalog/evals/evals.mjs';
import { claudeFolderName } from '../../catalog/evals/lib/sessionfiles.mjs';
import { importSessions } from '../../catalog/evals/lib/sessionimport.mjs';
import { writeFiles } from './teamrepo.mjs';
import { tempDir } from './tmpdir.mjs';

export const AGENT = { kind: 'agent', id: 'revisor' };
export const at = (minute) => new Date(Date.UTC(2026, 10, 1, 10, minute)).toISOString();

const row = (minute, type, message) => ({ type, timestamp: at(minute), message });
/** Un encargo al agente, su resultado y, si se da, la reacción del usuario. */
export const review = (minute, prompt, output, reaction) => [
  row(minute, 'assistant', { content: [{ type: 'tool_use', id: `c-${prompt}`, name: 'Task', input: { subagent_type: AGENT.id, prompt } }] }),
  row(minute, 'user', { content: [{ type: 'tool_result', tool_use_id: `c-${prompt}`, content: output }] }),
  ...(reaction === undefined ? [] : [row(minute, 'user', { content: reaction })])
];

export async function importProject(t, files = {}) {
  const root = await tempDir(t, 'chalc-044-import-');
  const home = await tempDir(t, 'chalc-044-home-');
  await writeFiles(root, {
    '.chalc.json': JSON.stringify({ target: 'claude' }), '.chalc/gate.json': '{"language":"es"}',
    '.claude/agents/revisor.md': '---\nname: revisor\ndescription: revisa\n---\nx\n', ...files
  });
  /** `age` ordena los archivos: menor, más reciente. */
  const session = async (name, rows, age = 0) => {
    const file = join(home, '.claude', 'projects', claudeFolderName(root), name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n'));
    await utimes(file, 10_000 - age, 10_000 - age);
    return file;
  };
  const run = (options = {}) => importSessions({ root, home, item: AGENT, assistant: 'claude', ...options });
  const cli = async (...args) => {
    const lines = [];
    const code = await main({ argv: ['node', 'evals.mjs', ...args], cwd: root, home, write: (s) => lines.push(s) });
    return { code, lines, text: lines.join('\n') };
  };
  return { root, home, session, run, cli };
}
