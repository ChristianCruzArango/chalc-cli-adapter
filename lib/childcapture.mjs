// lib/childcapture.mjs — correr un programa del proyecto y quedarse con lo que dice. Responsabilidad ÚNICA:
// capturar la salida de un hijo con un tope de tiempo y de tamaño. Razón de cambio: cómo se acota esa captura.
//
// Nunca lanza por culpa del hijo: si no existe, tarda demasiado o su salida se desborda, devuelve
// `{ code: -1, stdout: '' }`. Una salida a medias no se entrega, porque quien la lea la daría por completa.

import { spawn } from 'node:child_process';
import { childEnvForApp } from './childenv.mjs';
import { IS_WINDOWS, MAX_CHILD_OUTPUT, killTree, portable, trackChild } from './proc.mjs';

const NOTHING = Object.freeze({ code: -1, stdout: '' });

/** Corre `{ command, args }` en `cwd`, sin shell ni credenciales. Devuelve { code, stdout }. `spawnFn` es para tests. */
export function captureOutput({ command, args }, { cwd, timeoutMs, spawnFn = spawn }) {
  return new Promise((res) => {
    // `detached`: líder de su grupo en POSIX, para que al agotar el tiempo caiga el árbol entero y no solo npm.
    const options = { cwd, stdio: ['ignore', 'pipe', 'ignore'], env: childEnvForApp(), detached: !IS_WINDOWS, windowsHide: true };
    const child = trackChild(spawnFn(...portable(command, args, options)));
    let stdout = '';
    const abandon = () => { killTree(child, 'SIGKILL'); child.stdout.destroy(); finish(NOTHING); };
    const timer = setTimeout(abandon, timeoutMs);
    const finish = (result) => { clearTimeout(timer); res({ ...result }); };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stdout.length > MAX_CHILD_OUTPUT) abandon();
    });
    child.on('error', () => finish(NOTHING));
    child.on('close', (code) => finish({ code: code ?? -1, stdout }));
  });
}
