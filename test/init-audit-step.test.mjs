// El paso «auditoría» de `chalc init` (R3): un resumen de los avisos de seguridad de lo instalado. Nunca aborta,
// nunca usa la red en los tests: la salida del gestor de paquetes se inyecta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tempDir } from './helpers/tmpdir.mjs';
import { AUDIT_TIMEOUT_MS, auditSummary, auditWanted, printInitAudit, runAuditStep } from '../lib/commands/auditstep.mjs';
import { parseAudit } from '../lib/auditreport.mjs';
import { parseArgs } from '../lib/args.mjs';
import { DICT, lang } from '../lib/i18n.mjs';
import { c } from '../lib/ansi.mjs';

const D = DICT[lang];
const NONE = { critical: 0, high: 0, moderate: 0, low: 0 };
// Formato real de `npm audit --json` (auditReportVersion 2), recortado.
const report = (vulnerabilities) => JSON.stringify({
  auditReportVersion: 2,
  vulnerabilities: { braces: { name: 'braces', severity: 'high', isDirect: false, via: [{ source: 1098094, title: 'Uncontrolled resource consumption in braces' }], range: '<3.0.3', fixAvailable: true } },
  metadata: { vulnerabilities, dependencies: { prod: 5, dev: 900, optional: 40, peer: 0, peerOptional: 0, total: 944 } }
});
const FOUND = { info: 0, low: 4, moderate: 3, high: 2, critical: 1, total: 10 };
const ENOLOCK = JSON.stringify({ error: { code: 'ENOLOCK', summary: 'This command requires an existing lockfile.', detail: 'x' } });

async function project(t, { pkg = { name: 'x' }, lock } = {}) {
  const dir = await tempDir(t, 'chalc-audit-step-');
  if (pkg) await writeFile(join(dir, 'package.json'), JSON.stringify(pkg));
  if (lock) await writeFile(join(dir, lock), '');
  return dir;
}
const audit = (dir, capture, over = {}) => runAuditStep(dir, { want: true, dryRun: false, capture, ...over });
const says = (stdout) => async () => ({ code: 1, stdout });
const forbidden = async () => { throw new Error('no debe ejecutarse'); };

test('R3: parseAudit lee los avisos por severidad de una salida real', () => {
  assert.deepEqual(parseAudit(report(FOUND)), { critical: 1, high: 2, moderate: 3, low: 4 });
  assert.deepEqual(parseAudit(report({ info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 })), NONE);
});

test('R3: un campo ausente cuenta cero', () => {
  assert.deepEqual(parseAudit(report({ high: 7 })), { ...NONE, high: 7 });
});

test('R3: un valor que no es un número de avisos no se da por cero: no hay dato', () => {
  for (const bad of ['3', null, -1, 1.5, {}, '\u001b[2K']) assert.equal(parseAudit(report({ low: 0, critical: bad })), null, JSON.stringify(bad));
});

test('R3: sin metadata.vulnerabilities, vacío o sin JSON válido no hay dato', () => {
  for (const text of [ENOLOCK, '', 'npm error', 'null', '[]', '{}', '{"metadata":null}', '{"metadata":{"vulnerabilities":7}}', report({}), report([]), undefined]) {
    assert.equal(parseAudit(text), null, String(text));
  }
});

test('R3: --no-audit la desactiva; por defecto va', () => {
  assert.equal(auditWanted(parseArgs(['init', '--no-audit']).flags.audit), false);
  assert.equal(auditWanted(parseArgs(['init', '--audit']).flags.audit), true);
  assert.equal(auditWanted(undefined), true);
});

test('R3: corre `npm audit --json` en el proyecto y resume en una línea, aunque salga con código 1', async (t) => {
  const dir = await project(t);
  const calls = [];
  const capture = async (...args) => { calls.push(args); return { code: 1, stdout: report(FOUND) }; };
  assert.deepEqual(await audit(dir, capture), [D.initAuditFound({ critical: 1, high: 2, moderate: 3, low: 4 }, 'npm audit')]);
  assert.deepEqual(calls, [[{ command: 'npm', args: ['audit', '--json'] }, { cwd: dir, timeoutMs: AUDIT_TIMEOUT_MS }]]);
  assert.equal(AUDIT_TIMEOUT_MS, 60000);
});

test('R3: la línea lleva cada número con su severidad y el comando, en los dos idiomas', () => {
  const counts = { critical: 1, high: 2, moderate: 3, low: 4 };
  assert.match(DICT.es.initAuditFound(counts, 'npm audit'), /1 crítica.*2 alta.*3 moderada.*4 baja.*npm audit/);
  assert.match(DICT.en.initAuditFound(counts, 'npm audit'), /1 critical.*2 high.*3 moderate.*4 low.*npm audit/);
});

test('R3: cero avisos también se dice; un solo aviso de cualquier severidad ya no es cero', async (t) => {
  const dir = await project(t);
  assert.deepEqual(await audit(dir, says(report(NONE))), [D.initAuditClean('npm audit')]);
  for (const key of Object.keys(NONE)) {
    assert.deepEqual(await audit(dir, says(report({ ...NONE, [key]: 1 }))), [D.initAuditFound({ ...NONE, [key]: 1 }, 'npm audit')], key);
  }
});

test('R3: sin red, sin lockfile, con salida ilegible o si el comando lanza, lo dice en una línea y sigue', async (t) => {
  const dir = await project(t);
  for (const capture of [says(''), says(ENOLOCK), says('<html>'), forbidden]) {
    assert.deepEqual(await audit(dir, capture), [D.initAuditFailed('npm audit')]);
  }
});

test('R3: sin package.json o con --no-audit no se ejecuta ni se dice nada', async (t) => {
  assert.deepEqual(await audit(await project(t, { pkg: null }), forbidden), []);
  assert.deepEqual(await audit(await project(t), forbidden, { want: false }), []);
  assert.deepEqual(await audit(await project(t), forbidden, { want: false, dryRun: true }), []);
});

test('R3: usa el gestor del proyecto: pnpm se mide; de yarn y bun se da el comando', async (t) => {
  const seen = [];
  const capture = async (step) => { seen.push(step); return { code: 0, stdout: report(NONE) }; };
  assert.deepEqual(await audit(await project(t, { lock: 'pnpm-lock.yaml' }), capture), [D.initAuditClean('pnpm audit')]);
  assert.deepEqual(await audit(await project(t, { pkg: { packageManager: 'pnpm@9.1.0' } }), capture), [D.initAuditClean('pnpm audit')]);
  assert.deepEqual(seen, Array(2).fill({ command: 'pnpm', args: ['audit', '--json'] }));
  assert.deepEqual(await audit(await project(t, { lock: 'yarn.lock' }), forbidden), [D.initAuditManual('yarn audit (Yarn 2+: yarn npm audit)')]);
  assert.deepEqual(await audit(await project(t, { pkg: { packageManager: 'bun@1.2.0' } }), forbidden), [D.initAuditManual('bun audit')]);
});

test('R3, R4: en dry-run es una línea del plan y no mira el proyecto; al crear va con viñeta', async (t) => {
  const lines = [];
  const print = (line) => lines.push(line);
  await printInitAudit(join(await project(t), 'aun-no'), { want: true, dryRun: true, capture: forbidden }, print);
  await printInitAudit(await project(t), { want: true, dryRun: false, capture: says(report(NONE)) }, print);
  assert.deepEqual(lines, [c.dim(`  ▶ ${D.initAuditDry}`), `  ${c.cyan('•')} ${D.initAuditClean('npm audit')}`]);
});

test('R4: el resumen previo dice si habrá auditoría', () => {
  assert.equal(auditSummary(true), `${D.initSumAudit}: ${D.initSumAuditYes}`);
  assert.equal(auditSummary(false), `${D.initSumAudit}: ${D.initSumStepNo}`);
});
