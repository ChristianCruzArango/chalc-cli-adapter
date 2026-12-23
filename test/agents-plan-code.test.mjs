// R4 — lo que se les pide al `especificador` y al `analista` sobre el código real: el primero rellena las listas
// «Código que se toca» y «Código nuevo» con lo que de verdad leyó, acotando la lectura con la memoria y la
// búsqueda; el segundo puede leer los archivos listados y marca un plan que no encaja con ellos. La HU sigue
// siendo la única fuente de requisitos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const AGENTS = new URL('../catalog/agents/', import.meta.url);
const agent = (id, lang) => readFile(new URL(`${id}/agent${lang === 'en' ? '.en' : ''}.md`, AGENTS), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const WORDS = {
  es: { touched: 'Código que se toca', created: 'Código nuevo', none: '`- ninguno`', read: /que de verdad leíste/, only: /única fuente de requisitos/, onlyFolder: /\*\*Solo esa carpeta\*\*/ },
  en: { touched: 'Code to change', created: 'New code', none: '`- none`', read: /you actually read/, only: /only source of requirements/, onlyFolder: /\*\*Only that folder\*\*/ }
};

for (const lang of ['es', 'en']) {
  const w = WORDS[lang];

  test(`R4 (especificador, ${lang}): rellena las dos listas con lo que de verdad leyó`, async () => {
    const text = flat(await agent('especificador', lang));
    for (const needle of [w.touched, w.created, w.none]) assert.ok(text.includes(needle), `falta ${needle}`);
    assert.match(text, w.read);
  });

  test(`R4 (especificador, ${lang}): parte de la memoria y de la búsqueda para acotar la lectura`, async () => {
    const text = flat(await agent('especificador', lang));
    const from = text.indexOf('node .chalc/memory.mjs search');
    assert.ok(from > 0);
    // La búsqueda por nombre (Grep/Glob) va antes de abrir archivos enteros, y no se recorre el repo.
    assert.match(text, /Grep/);
    assert.match(text, lang === 'es' ? /no recorras el repo entero/ : /do not walk the whole repo/);
  });

  test(`R4 (especificador, ${lang}): si el código contradice la HU queda como pregunta, no se decide`, async () => {
    const text = flat(await agent('especificador', lang));
    assert.match(text, w.only);
    assert.match(text, lang === 'es' ? /código contradice la HU.{0,120}\[NEEDS CLARIFICATION/ : /code contradicts the user story.{0,120}\[NEEDS CLARIFICATION/);
  });

  test(`R4 (analista, ${lang}): además de la carpeta puede leer los archivos de «Código que se toca»`, async () => {
    const text = flat(await agent('analista', lang));
    assert.ok(text.includes(w.touched), `falta ${w.touched}`);
    assert.doesNotMatch(text, w.onlyFolder);
    assert.match(text, lang === 'es' ? /Nada más del repo/ : /Nothing else from the repo/);
  });

  test(`R4 (analista, ${lang}): un plan que no encaja con ese código es un hallazgo, y la HU sigue mandando`, async () => {
    const text = flat(await agent('analista', lang));
    assert.match(text, lang === 'es' ? /El plan encaja con el código real/ : /The plan fits the real code/);
    assert.match(text, w.only);
    assert.match(text, /\[NEEDS CLARIFICATION\]/);
  });
}

test('R4: las instrucciones en español e inglés tienen la misma estructura', async () => {
  const shape = (text) => text.split(/\r?\n/).filter((line) => /^(#|\d+\.|- )/.test(line)).map((line) => line.replace(/^(#+|\d+\.|-).*$/, '$1')).join(' ');
  for (const id of ['especificador', 'analista']) assert.equal(shape(await agent(id, 'es')), shape(await agent(id, 'en')), id);
});

test('R4: quien genera el plan sin ver el código (spec-ia) no inventa rutas en «Código real»', async () => {
  const prompt = flat(await readFile(new URL('../lib/prompts/spec-gen.prompt.xml', import.meta.url), 'utf8'));
  assert.match(prompt, /never invent file paths/);
  assert.match(prompt, /keep the template's placeholder bullets/);
});
