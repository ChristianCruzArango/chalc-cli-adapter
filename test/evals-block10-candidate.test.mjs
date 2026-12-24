// Spec 044 R33, R35. Edición de un árbol temporal, sin procesos ni enlaces externos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, writeFile, symlink, unlink } from 'node:fs/promises';
import { createCandidate, candidateDiff, editCandidate } from '../catalog/evals/lib/candidates.mjs';
import { writeFiles } from './helpers/teamrepo.mjs';
import { tempDir } from './helpers/tmpdir.mjs';

const file = 'skills/a/SKILL.md';
const item = { kind: 'skill', id: 'a', paths: [file] };
const ok = { ok: true, rationale: 'cambio', changes: ['uno'] };
const unsafe = { ok: false, reason: 'unsafe' };

async function fixture(t) {
  const root = await tempDir(t);
  const copy = await tempDir(t);
  await writeFiles(root, { [file]: 'original', 'skills/a/extra': 'viejo', 'skills/b/SKILL.md': 'otra' });
  const candidate = await createCandidate(root, item);
  return { root, copy, candidate, edit: fn => editCandidate(root, item, candidate, copy, fn) };
}

test('R33: solo se conservan cambios regulares y validados dentro del elemento', async t => {
  const { edit, root, copy } = await fixture(t);
  const result = await edit(async () => {
    assert.equal(await readFile(join(copy,file),'utf8'),'original');
    await unlink(join(copy,'skills/a/extra'));
    await writeFiles(copy, { [file]: 'nuevo', 'skills/a/notes/text': 'a'.repeat(1024 * 1024), 'skills/b/SKILL.md': 'no' });
    return ok;
  });
  assert.deepEqual(result, ok);
  assert.deepEqual((await candidateDiff(root,item,1)).map(d => [d.path,d.status]), [
    [file,'modified'], ['skills/a/extra','removed'], ['skills/a/notes/text','added']
  ]);
  assert.equal(await readFile(join(root,file),'utf8'),'original');
});

test('R35: datos grandes, enlaces, copia ausente o respuesta rechazada no producen un diff parcial', async t => {
  for (const bad of ['size','link','reply']) {
    const { edit, root, copy } = await fixture(t);
    const result = await edit(async () => {
      await writeFile(join(copy,file),'nuevo');
      if (bad === 'reply') return { ok: false, reason: 'unparseable' };
      if (bad === 'link') await symlink(root, join(copy,'skills/a/fuera'), 'junction');
      else await writeFile(join(copy,'skills/a/extra'), 'a'.repeat(1024 * 1024 + 1));
      return ok;
    });
    assert.deepEqual(result,bad === 'reply' ? { ok: false, reason: 'unparseable' } : unsafe);
    assert.deepEqual(await candidateDiff(root,item,1), []);
  }
  const { root, copy } = await fixture(t);
  assert.deepEqual(await editCandidate(root,item,{ n: 2 },copy,() => assert.fail()),unsafe);
});
