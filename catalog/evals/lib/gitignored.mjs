// gitignored.mjs — qué rutas ignora git (spec 044, R43). Responsabilidad ÚNICA: preguntar a
// `git check-ignore` y, si el proyecto no tiene git, leer los `.gitignore` de forma conservadora: una
// negación (`!x`) también cuenta como ignorada. Razón de cambio: cómo se detecta lo ignorado.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { childEnv } from './childenv.mjs';
import { readProjectFile } from './fsutil.mjs';

const GIT_TIMEOUT_MS = 10_000;
const MAX_GITIGNORE_BYTES = 256 * 1024;

// Sin shell y con las rutas por stdin separadas por NUL. Devuelve null si no hay git o no es un repo.
function gitCheckIgnore(root, paths) {
  return new Promise((done) => {
    let child;
    try {
      // `signal` y no `timeout`: con `timeout`, si git no existe el proceso se quedaría 10 s esperando ese plazo.
      child = spawn('git', ['-c', 'core.fsmonitor=false', 'check-ignore', '--stdin', '-z'],
        { cwd: root, env: childEnv(), shell: false, windowsHide: true, signal: AbortSignal.timeout(GIT_TIMEOUT_MS), stdio: ['pipe', 'pipe', 'ignore'] });
    } catch { return done(null); }
    const chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.once('error', () => done(null));
    child.stdin.once('error', () => { /* git terminó antes de leer: decide el código de salida */ });
    child.once('close', (code) => {
      if (code !== 0 && code !== 1) return done(null);
      done(Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean));
    });
    child.stdin.end(paths.join('\0') + '\0');
  });
}

const escapeRegex = text => text.replace(/[.*?+^${}()|[\]\\]/g, '\\$&');

// Un comodín entre corchetes se trata como «cualquier carácter»: ignora de más, nunca de menos.
// Lo escapado con barra invertida (`\#`, `\ `) es ese carácter, como en git.
function globSource(glob) {
  return glob.split(/(\\.|\*\*\/|\*\*|\*|\?|\[[^\]]*\])/).map((part) => {
    if (/^\\./.test(part)) return escapeRegex(part.slice(1));
    if (part === '**/') return '(?:.*/)?';
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    return part === '?' || part.startsWith('[') ? '[^/]' : escapeRegex(part);
  }).join('');
}

function ruleOf(line) {
  let pattern = line.replace(/\r$/, '').replace(/(?<!\\) +$/, '');
  if (!pattern || pattern.startsWith('#')) return null;
  pattern = pattern.replace(/^!/, '').replace(/\/+$/, '');
  if (!pattern) return null;
  const anchored = pattern.includes('/');
  const source = globSource(pattern.replace(/^\//, ''));
  try { return new RegExp((anchored ? '^' : '(?:^|/)') + source + '(?:/|$)'); } catch { return null; }
}

async function rulesIn(root, dir) {
  const { text } = await readProjectFile(root, join(root, dir, '.gitignore'), { maxBytes: MAX_GITIGNORE_BYTES, followLinks: false });
  return typeof text === 'string' ? text.split('\n').map(ruleOf).filter(Boolean) : [];
}

// Cada `.gitignore` se aplica a lo que cuelga de su carpeta, con la ruta relativa a ella.
async function ignoredByFiles(root, paths) {
  const cache = new Map();
  const rules = async (dir) => {
    if (!cache.has(dir)) cache.set(dir, await rulesIn(root, dir));
    return cache.get(dir);
  };
  const ignored = new Set();
  for (const path of paths) {
    const parts = path.split('/');
    for (let depth = 0; depth < parts.length && !ignored.has(path); depth++) {
      const rest = parts.slice(depth).join('/');
      if ((await rules(parts.slice(0, depth).join('/'))).some(rule => rule.test(rest))) ignored.add(path);
    }
  }
  return ignored;
}

/** Conjunto de las rutas de `paths` (relativas, con `/`) que no deben enviarse por estar ignoradas. */
export async function gitIgnored(root, paths, runGit = gitCheckIgnore) {
  if (!paths.length) return new Set();
  const listed = await runGit(root, paths);
  return listed ? new Set(listed.filter(path => paths.includes(path))) : ignoredByFiles(root, paths);
}
