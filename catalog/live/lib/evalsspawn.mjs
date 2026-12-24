// evalsspawn.mjs — lanzar el CLI de evals desde el tablero (spec 044, R23, R53). Responsabilidad ÚNICA: crear el
// proceso independiente, y darle la key del proveedor solo si la orden lo usa. Razón de cambio: cómo se lanza.
//
// Este archivo lo emite chalc dentro de `.chalc/live/lib/`. No edites aquí: se regenera al equipar.

import { spawn as spawnProcess } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { childEnv, envValue } from '../../evals/lib/childenv.mjs';
import { inspectDirChain, isSafeFile } from '../../evals/lib/fsutil.mjs';

/** Solo se responde 202 una vez que Node ha podido crear el proceso independiente. */
export async function defaultSpawnRun(args, root, spawn = spawnProcess, env = process.env) {
  const dir = join(root, '.chalc');
  const entry = join(dir, 'evals.mjs');
  if ((await inspectDirChain(root, dir)).status !== 'ok' || !await isSafeFile(root, entry)) {
    return { ok: false, error: 'missing-cli' };
  }
  try {
    const options = { cwd: root, detached: true, shell: false, stdio: 'ignore' };
    // Sin key en el entorno basta con heredarlo.
    if (envValue(env, 'CHALC_API_KEY')) options.env = args.includes('--provider') ? env : childEnv(env);
    const child = spawn(process.execPath, [entry, ...args], { ...options, windowsHide: true });
    await once(child, 'spawn');
    child.unref();
    return { ok: true };
  } catch { return { ok: false, error: 'spawn-failed' }; }
}
