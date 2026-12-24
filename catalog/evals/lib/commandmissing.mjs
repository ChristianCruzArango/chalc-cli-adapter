// commandmissing.mjs — ¿falló el comando o es que no existe? (spec 044, R15). Responsabilidad ÚNICA: distinguirlo por
// el código de salida. `sh` devuelve 127; `cmd.exe` 9009 dentro de un `.bat`, pero 1 con `/c`, que es como lo lanza
// Node: ahí se comprueba si el ejecutable está. Lo que no se puede asegurar cuenta como fallo del comando.
// Razón de cambio: cómo dice cada shell que no encontró un comando.
//
// Este archivo lo emite chalc dentro de `.chalc/evals/lib/`. No edites aquí: se regenera al equipar el repo.

import { delimiter } from 'node:path';
import { findBinary } from './assistantbin.mjs';
import { envValue } from './childenv.mjs';

const NOT_FOUND = new Set([127, 9009]);
// Las órdenes internas de cmd.exe no son archivos: no aparecen en el PATH.
const CMD_BUILTINS = new Set(('assoc break call cd chdir cls color copy date del dir echo endlocal erase exit for ftype goto if md '
  + 'mkdir mklink move path pause popd prompt pushd rd rem ren rename rmdir set setlocal shift start time title type ver verify vol').split(' '));
const FIRST_WORD = /^\s*([\w.-]+)(?=\s|$)/;

/** true si `run` terminó con `code` porque su ejecutable no existe. `cmd.exe` busca antes en `dir`. */
export async function commandMissing({ run, code, dir, env = process.env, isWindows = process.platform === 'win32' }) {
  if (NOT_FOUND.has(code)) return true;
  const name = isWindows && code === 1 ? FIRST_WORD.exec(run)?.[1] : null;
  if (!name || CMD_BUILTINS.has(name.toLowerCase())) return false;
  const search = { PATH: [dir, envValue(env, 'PATH')].join(delimiter), PATHEXT: envValue(env, 'PATHEXT') };
  return await findBinary(name, { env: search, isWindows }) === null;
}
