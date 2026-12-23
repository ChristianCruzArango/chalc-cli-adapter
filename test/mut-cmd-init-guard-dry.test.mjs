// T11 (spec 023, R8, R14) — mutantes de lib/commands/init.mjs: en dry-run, los pasos pedidos con el flag cierran
// lo que se haría, tras el equipamiento y en el orden en que correrían (guarda, git, auditoría). Dentro del proceso, para que Stryker lo vea; argv y
// HOME de chalc se fijan ANTES de importar. Sin IA (`--architecture`, `--no-ai`) y sin crear nada.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = mkdtempSync(join(tmpdir(), 'chalc-mut-init-guard-'));
after(() => rmSync(BASE, { recursive: true, force: true }));
process.env.CHALC_HOME = join(BASE, '.home');
process.argv = [process.argv[0], 'chalc', 'init', 'angular', 'demo', '--architecture', 'modular-clean-architecture',
  '--no-ai', '--dry-run', '--dir', BASE, '--guard', '--git'];

const { runInit } = await import('../lib/commands/init.mjs');
const { t } = await import('../lib/i18n.mjs');
const { c } = await import('../lib/ansi.mjs');

async function capture(fn) {
  const out = [];
  const orig = console.log;
  console.log = (m = '') => out.push(String(m));
  try { await fn(); } finally { console.log = orig; }
  return out;
}

test('init --dry-run --guard --git (R4): la guarda, git y la auditoría cierran lo que se haría, tras el equipamiento, y no se crea nada', async () => {
  const out = await capture(() => runInit());
  assert.deepEqual(out.slice(-5), [c.dim(`  ▶ ${t('initDryEquip', 'claude', false)}`), c.dim(`  ▶ ${t('guardDryAdd')}`),
    c.dim(`  ▶ ${t('initGitDry')}`), c.dim(`  ▶ ${t('initAuditDry')}`), ''], out.join('\n'));
  // R4: y el resumen previo dice lo decidido, antes de cualquier paso.
  const summary = `  ${t('initSumGit')}: ${t('initSumGitYes')}\n  ${t('initSumAudit')}: ${t('initSumAuditYes')}`;
  assert.ok(out.indexOf(summary) > 0 && out.indexOf(summary) < out.indexOf(c.dim('\n' + t('initDryHdr'))), out.join('\n'));
  assert.deepEqual(readdirSync(BASE).filter((name) => name !== '.home'), []);
});
