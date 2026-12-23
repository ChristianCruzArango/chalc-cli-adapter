// Spec 047, T1 (R3, R6) — la versión de una herramienta se elige según el Node en uso.
//
// Stryker 10 exige Node 22 y chalc admite Node 20: sin esta elección, en Node 20 se instala una
// herramienta que no arranca. La lista va de más nueva a más vieja y cada entrada dice su Node mínimo.
//
// `pickToolVersion` es pura: recibe la lista y la versión de Node; no lee disco ni `process`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { pickToolVersion } from '../lib/toolversion.mjs';

// Misma forma que tendrá `catalog/tools/js.json`; los valores son de ejemplo para no atar el test al catálogo.
const VERSIONS = [
  { tag: '10.1.1', node: 22, published: '2026-10-23' },
  { tag: '9.6.1', node: 20, published: '2026-04-10' }
];

test('R3 — Node 22 o superior recibe la línea más nueva', () => {
  for (const node of ['v22.0.0', 'v22.24.0', 'v24.3.1', 'v26.0.0']) {
    assert.equal(pickToolVersion(VERSIONS, node), '10.1.1', node);
  }
});

test('R3 — Node 20 y 21 reciben la línea que ese Node sí puede arrancar', () => {
  for (const node of ['v20.0.0', 'v20.20.2', 'v21.7.3']) {
    assert.equal(pickToolVersion(VERSIONS, node), '9.6.1', node);
  }
});

test('R3 — la versión de Node se acepta con o sin la «v» inicial', () => {
  assert.equal(pickToolVersion(VERSIONS, '22.1.0'), '10.1.1');
  assert.equal(pickToolVersion(VERSIONS, '20.11.0'), '9.6.1');
});

test('R3 — el mínimo es inclusivo: justo el major exigido ya cuenta', () => {
  assert.equal(pickToolVersion([{ tag: '3.0.0', node: 24 }, { tag: '2.0.0', node: 22 }], 'v24.0.0'), '3.0.0');
  assert.equal(pickToolVersion([{ tag: '3.0.0', node: 24 }, { tag: '2.0.0', node: 22 }], 'v23.9.9'), '2.0.0');
});

test('R3 — gana la primera entrada que encaja, no la de mayor número', () => {
  // El orden de la lista es la prioridad: quien mantiene el catálogo decide cuál va primero.
  assert.equal(pickToolVersion([{ tag: '9.6.1', node: 20 }, { tag: '10.1.1', node: 22 }], 'v24.0.0'), '9.6.1');
});

test('R3 — un Node más viejo que todas las entradas recibe la más vieja, nunca una sin versión', () => {
  assert.equal(pickToolVersion(VERSIONS, 'v18.19.0'), '9.6.1');
});

test('R6 — sin lista de versiones no hay versión: cadena vacía, sin lanzar', () => {
  assert.equal(pickToolVersion([], 'v24.0.0'), '');
  assert.equal(pickToolVersion(undefined, 'v24.0.0'), '');
});

test('R3 — una versión de Node ilegible cae en la más vieja en vez de lanzar', () => {
  assert.equal(pickToolVersion(VERSIONS, 'no-es-una-version'), '9.6.1');
  assert.equal(pickToolVersion(VERSIONS, ''), '9.6.1');
});
