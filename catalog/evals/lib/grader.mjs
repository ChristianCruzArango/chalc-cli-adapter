// Spec 044, R31 y R35. Una calificación por grupo de expectativas, con evidencia y crítica.
import { readFileSync } from 'node:fs';
import { findLastJsonObject, promptFailure, renderPrompt, runIsolatedPrompt } from './judge.mjs';

const TEMPLATE = readFileSync(new URL('../prompts/grade.prompt.xml', import.meta.url), 'utf8');
const bounded = text => typeof text === 'string' && text.length <= 2000;
const invalid = () => ({ ok: false, reason: 'unparseable' });

// R46: `examples` son etiquetas humanas de casos de mejora o de calibración; datos no confiables como el resto.
export function buildGradePrompt({ task, expected, expectations, output, files = [], lang, examples = [] }) {
  return renderPrompt(TEMPLATE, lang, {
    TASK: task, EXPECTED: expected, EXPECTATIONS: JSON.stringify(expectations), OUTPUT: output, FILES: JSON.stringify(files),
    EXAMPLES: JSON.stringify(Array.isArray(examples) ? examples : [])
  });
}

// También se aplica al calificador inyectado en runCaseChecks. No se propagan campos adicionales.
export function gradeResults(rows, expectations) {
  if (!Array.isArray(rows) || rows.length !== expectations.length) return null;
  const results = [];
  for (const [i, row] of rows.entries()) {
    if (row?.text !== expectations[i] || typeof row.passed !== 'boolean') return null;
    const { text, passed, evidence = '' } = row;
    if (!bounded(evidence)) return null;
    results.push({ text, passed: passed && Boolean(evidence.trim()), evidence });
  }
  return results;
}

export function parseGradeReply(text, expectations) {
  if (!Array.isArray(expectations) || !expectations.length || expectations.length > 10) return invalid();
  const data = findLastJsonObject(text);
  if (!data) return invalid();
  const results = gradeResults(data.results, expectations);
  const { critique = [] } = data;
  if (!results || !Array.isArray(critique) || critique.length > expectations.length) return invalid();
  const comments = [];
  for (const entry of critique) {
    if (!expectations.includes(entry?.text) || !bounded(entry.reason) || !entry.reason.trim()) return invalid();
    comments.push({ text: entry.text, reason: entry.reason });
  }
  return { ok: true, results, critique: comments };
}

export async function runGrade(options) {
  if (options.yes !== true) return { ok: false, reason: 'needs-approval' };
  const reply = await runIsolatedPrompt({ ...options, prompt: buildGradePrompt(options) }, 'grader');
  const parsed = reply.status === 'env-error'
    ? promptFailure(reply)
    : parseGradeReply(reply.output, options.expectations);
  return { ...parsed, costUsd: reply.costUsd };
}
