// packetstore.mjs — el paquete de evidencia en disco (spec 049, R5). Responsabilidad ÚNICA: dónde vive, cómo se lee
// sin que un archivo gigante o ajeno tumbe el comando y cómo se escribe sin salirse de su carpeta. Razón de cambio:
// dónde y cómo se guarda.
//
// Este archivo lo emite chalc dentro de `.chalc/team/lib/`. No edites aquí: se regenera al equipar el repo.

import { lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const FOLDER = ['.chalc', 'evidence'];
const MAX_NAME = 100;
/** Lo más que se lee de un archivo de evidencia: por encima no se lee, se trata como si no estuviera. */
export const MAX_BYTES = 16 * 1024 * 1024;

/** El texto de `path`, o null si no existe, no es un archivo o pasa de `max` bytes. */
export async function readBounded(path, max = MAX_BYTES) {
  try {
    const info = await stat(path);
    return info.isFile() && info.size <= max ? await readFile(path, 'utf8') : null;
  } catch { return null; }
}

// El nombre de la carpeta de la spec, sin nada que pueda salir de la carpeta de los paquetes.
function safeName(spec) {
  const name = String(spec).split('/').pop().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '');
  return name.slice(0, MAX_NAME) || 'spec';
}

/** La ruta del paquete de `spec`, relativa a la raíz y con `/`. */
export const packetRel = (spec) => `${FOLDER.join('/')}/${safeName(spec)}.json`;

/** El texto del paquete de `spec` en `dir`, o null. */
export const packetText = (dir, spec) => readBounded(join(dir, ...packetRel(spec).split('/')));

const isLink = async (path) => { try { return (await lstat(path)).isSymbolicLink(); } catch { return false; } };

// Temporal + `rename`: quien lo lea ve el anterior o el nuevo, y un enlace con ese nombre se reemplaza, no se sigue.
async function replaceFile(file, text) {
  const temp = `${file}.${process.pid}.tmp`;
  await rm(temp, { force: true });
  try {
    await writeFile(temp, text, { encoding: 'utf8', flag: 'wx' });
    await rename(temp, file);
  } catch (error) { await rm(temp, { force: true }); throw error; }
}

/** Escribe `packet` en `dir`. Devuelve su ruta relativa, o '' si no se pudo o si la carpeta lleva a otro sitio. */
export async function writePacket(dir, packet) {
  const rel = packetRel(packet.spec);
  if (await isLink(join(dir, FOLDER[0])) || await isLink(join(dir, ...FOLDER))) return '';
  try {
    await mkdir(join(dir, ...FOLDER), { recursive: true });
    await replaceFile(join(dir, ...rel.split('/')), JSON.stringify(packet, null, 2) + '\n');
    return rel;
  } catch { return ''; }
}
