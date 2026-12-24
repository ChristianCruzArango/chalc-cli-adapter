// Spec 044 (evals de las personalizaciones), Bloque 1 — pruebas unitarias del lector de frontmatter YAML (R1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { flipEol } from './helpers/eol.mjs';
import { parseFrontmatter } from '../catalog/evals/lib/frontmatter.mjs';

test('R1: devuelve campos vacíos sin frontmatter, sin cierre, con guiones sangrados o con entrada vacía', () => {
  const empty = { name: '', description: '' };
  assert.deepEqual(parseFrontmatter(''), empty);
  assert.deepEqual(parseFrontmatter(null), empty);
  assert.deepEqual(parseFrontmatter(undefined), empty);
  assert.deepEqual(parseFrontmatter('# Solo título\nContenido.\n'), empty);
  assert.deepEqual(parseFrontmatter('Texto previo\n---\nname: Tardio\n---\n'), empty);
  assert.deepEqual(parseFrontmatter('---\nname: Sin cierre\ndescription: Falta ---\n'), empty);
  assert.deepEqual(parseFrontmatter(' ---\nname: Sangrado\n---\n'), empty);
  assert.deepEqual(parseFrontmatter('---\n---\n# Vacío\n'), empty);
  assert.deepEqual(parseFrontmatter('---\nlicense: MIT\n---\nname: En el cuerpo\ndescription: Tambien fuera\n'), empty);
});

test('R1: lee name y description llanos y entrecomillados (dobles con escapes y simples con comilla escapada)', () => {
  const doubleQuoted = [
    '---   ',
    'description: "Guía: \\"segura\\"\\ncon salto"',
    'name: "Skill Segura"',
    '---   ',
    '# Cuerpo'
  ].join('\n');
  assert.deepEqual(parseFrontmatter(doubleQuoted), {
    name: 'Skill Segura',
    description: 'Guía: "segura"\ncon salto'
  });

  const singleQuoted = [
    '---',
    "name: 'Mi Skill'",
    "description: 'Usa ''comillas'' simples: sin romper'",
    '---'
  ].join('\n');
  assert.deepEqual(parseFrontmatter(singleQuoted), {
    name: 'Mi Skill',
    description: "Usa 'comillas' simples: sin romper"
  });

  // Comillas mal cerradas o parciales se devuelven literales sin fallar.
  const malformedQuotes = [
    '---',
    'name: "sin cerrar',
    "description: '",
    '---'
  ].join('\n');
  assert.deepEqual(parseFrontmatter(malformedQuotes), {
    name: '"sin cerrar',
    description: "'"
  });

  const partialSingleQuotes = [
    '---',
    "name: 'solo apertura",
    "description: solo cierre'",
    '---'
  ].join('\n');
  assert.deepEqual(parseFrontmatter(partialSingleQuotes), {
    name: "'solo apertura",
    description: "solo cierre'"
  });
});

test('R1: lee bloques literales (|, |-, |+), plegados (>, >-, >+) y continuaciones sangradas con LF y CRLF', () => {
  const literalBlock = [
    '---',
    'name: modern-web',
    'description: |',
    '  Primera línea.',
    '',
    '  Segunda línea.',
    'license: MIT',
    '---',
    '# Body'
  ].join('\n');
  assert.deepEqual(parseFrontmatter(literalBlock), {
    name: 'modern-web',
    description: 'Primera línea.\nSegunda línea.'
  });
  assert.deepEqual(parseFrontmatter(flipEol(literalBlock)), {
    name: 'modern-web',
    description: 'Primera línea.\nSegunda línea.'
  });

  // Modificadores de chomping (`|-`, `>+`) y bloque plegado `>` al final del frontmatter.
  const literalStrip = '---\nname: a\ndescription: |-\n  uno\n  dos\n---\n';
  assert.equal(parseFrontmatter(literalStrip).description, 'uno\ndos');

  const folded = '---\nname: b\ndescription: >\n  uno\n  dos\n---\n';
  assert.equal(parseFrontmatter(folded).description, 'uno dos');

  const foldedKeep = '---\nname: c\ndescription: >+\n  tres\n  cuatro\nlicense: MIT\n---\n';
  assert.equal(parseFrontmatter(foldedKeep).description, 'tres cuatro');

  // Continuación sangrada de escalar llano (patrón real de skills del catálogo).
  const indentedPlain = [
    '---',
    'name: vercel-composition-patterns',
    'description:',
    '  React composition patterns that scale.',
    '  Includes React 19 API changes.',
    'license: MIT',
    '---'
  ].join('\n');
  assert.deepEqual(parseFrontmatter(indentedPlain), {
    name: 'vercel-composition-patterns',
    description: 'React composition patterns that scale. Includes React 19 API changes.'
  });
  assert.deepEqual(parseFrontmatter(flipEol(indentedPlain)), {
    name: 'vercel-composition-patterns',
    description: 'React composition patterns that scale. Includes React 19 API changes.'
  });

  // Escalar llano que empieza en la misma línea y continúa sangrado, o termina en `|` / `>`.
  const inlineWithContinuation = '---\nname: demo\ndescription: Inicio\n  continuado\n---\n';
  assert.equal(parseFrontmatter(inlineWithContinuation).description, 'Inicio continuado');

  const trailingPipe = '---\nname: pipe\ndescription: valor con |\n---\n';
  assert.equal(parseFrontmatter(trailingPipe).description, 'valor con |');
});
