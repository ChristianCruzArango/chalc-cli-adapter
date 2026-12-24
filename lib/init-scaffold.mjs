// lib/init-scaffold.mjs — re-moldeo y documentación SOBRE el proyecto que ya creó el scaffolder oficial.
// El scaffold (ng new / nest new / dotnet new) lo corre el bin; aquí solo creamos las carpetas de la
// arquitectura elegida (con .gitkeep para que persistan vacías) y escribimos docs/architecture.md.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { architectureFolders, archText, getStack, renderArchitectureDecisionMarkdown } from './init.mjs';
import { isChalcFolderReadme, renderFolderReadme } from './init-folders.mjs';
import { ensureGitignore, ensureSecretIgnores } from './init-gitignore.mjs';
import { ensureProjectDir, fallbackRoot, readProjectRegularFile, recordProjectSkip, writeProjectFile } from './projectfs.mjs';

const ensureRoot = (projectPath) => (existsSync(projectPath) ? Promise.resolve({ ok: true }) : ensureProjectDir(fallbackRoot(projectPath), projectPath));

// Crea las carpetas de la arquitectura (idempotente) y deja en cada una un README.md que explica, según
// la arquitectura elegida, qué va ahí, buenas prácticas y qué skills aplicar (en vez de un .gitkeep vacío).
export async function applyArchitectureFolders(projectPath, decision) {
  await ensureRoot(projectPath);
  const folders = architectureFolders(decision.stack, decision.architecture?.id);
  const archLabel = archText(decision.architecture?.label, decision.contentLang);
  for (const rel of folders) {
    const dir = join(projectPath, rel);
    if (!(await ensureProjectDir(projectPath, dir)).ok) continue;
    const readme = join(dir, 'README.md');
    const cur = await readProjectRegularFile(projectPath, readme);
    if (cur.status === 'unsafe') { recordProjectSkip(cur.rel, cur.reason); continue; }
    if (cur.status === 'ok' && !isChalcFolderReadme(cur.text)) continue;
    await writeProjectFile(projectPath, readme, renderFolderReadme(decision.stack, archLabel, rel, decision.contentLang));
  }
  return folders;
}

// Archivos de arranque del stack (p. ej. el kit de pruebas de React, spec 025 R12). Nunca pisa uno existente.
export async function writeStarterFiles(projectPath, stackId) {
  const written = [];
  for (const [rel, content] of Object.entries(getStack(stackId)?.starterFiles || {})) {
    const path = join(projectPath, rel);
    const cur = await readProjectRegularFile(projectPath, path);
    if (cur.status === 'unsafe') { recordProjectSkip(cur.rel, cur.reason); continue; }
    if (cur.status === 'ok') continue;
    if ((await writeProjectFile(projectPath, path, content)).ok) written.push(rel);
  }
  return written;
}

// Escribe docs/architecture.md con la decisión (principios obligatorios + lectura + arquitectura elegida).
export async function writeArchitectureDoc(projectPath, decision) {
  await ensureRoot(projectPath);
  const path = join(projectPath, 'docs', 'architecture.md');
  await writeProjectFile(projectPath, path, renderArchitectureDecisionMarkdown(decision));
  return path;
}

// Re-moldea + documenta el proyecto ya scaffoldeado, y lo deja versionable (spec 018, R5). Devuelve las
// carpetas creadas, el doc y el `.gitignore` escrito ('' si el scaffolder ya dejó uno).
export async function reshapeProject(projectPath, decision) {
  const folders = await applyArchitectureFolders(projectPath, decision);
  const starterFiles = await writeStarterFiles(projectPath, decision.stack);
  const doc = await writeArchitectureDoc(projectPath, decision);
  const gitignore = await ensureGitignore(projectPath, decision.stack);
  // El `.gitignore` del scaffolder no nombra los secretos (spec 046, R1): se añade lo que falte.
  await ensureSecretIgnores(projectPath);
  return { folders, starterFiles, doc, gitignore };
}
