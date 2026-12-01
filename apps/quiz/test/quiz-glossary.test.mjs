import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { startQuizWorker, fixture } from '../test-support/quiz-worker.mjs';
import { validateGlossary } from '../worker/contracts.js';
import { glossaryMatches, glossaryEntries } from '../shared/glossary.js';
import { questionFilePath } from '../shared/question-paths.js';
import { questionSetId } from '../shared/question-revisions.js';

const terms = [
  { term: 'client_id', description: '認可サーバーに登録したアプリを区別するための ID です。利用者の ID ではなく、アプリの ID です。' },
  { term: '認可サーバー', aliases: ['AS'], description: '利用者のログインと同意を受け付けて、トークンを発行するサーバーです。どのアプリに何を許すかを決めます。' },
  { term: 'nonce', description: 'サーバーが決めて、クライアントに渡す値です。クライアントは、それ以降のリクエストにこの値を入れて送ります。' },
];

test('glossary terms are found whole, longest first, and never inside another identifier', () => {
  const { segments, entries } = glossaryMatches('AS は nonce を DPoP-Nonce で渡し、use_dpop_nonce を返す。認可サーバーの client_id。', terms);
  assert.deepEqual(new Set(entries.map((entry) => entry.term)), new Set(['認可サーバー', 'nonce', 'client_id']), 'DPoP-Nonce and use_dpop_nonce do not count as nonce');
  assert.deepEqual(segments.filter((segment) => segment.index >= 0).map((segment) => segment.text), ['AS', 'nonce', '認可サーバー', 'client_id']);
  assert.equal(segments.map((segment) => segment.text).join(''), 'AS は nonce を DPoP-Nonce で渡し、use_dpop_nonce を返す。認可サーバーの client_id。');
  assert.deepEqual(glossaryEntries(['nonce を渡す', undefined, '認可サーバーが nonce を渡す'], terms).map((entry) => entry.term), ['nonce', '認可サーバー']);
  assert.deepEqual(glossaryMatches('用語のない文です。', terms).entries, []);
  const quoted = glossaryMatches('§2 は「it is considered out of nonce for AS」と述べ、「nonce の値」を AS が渡します。', terms);
  assert.deepEqual(quoted.segments.filter((segment) => segment.index >= 0).map((segment) => segment.text), ['nonce', 'AS'], 'quoted English passages are left alone, quoted Japanese is not');
  assert.equal(quoted.segments.map((segment) => segment.text).join(''), '§2 は「it is considered out of nonce for AS」と述べ、「nonce の値」を AS が渡します。');
  const overlapping = [{ term: 'JWK', description: 'x' }, { term: 'JWK Thumbprint', description: 'y' }];
  assert.deepEqual(glossaryMatches('JWK Thumbprint と JWK', overlapping).segments.filter((s) => s.index >= 0).map((s) => s.text), ['JWK Thumbprint', 'JWK']);
});

test('glossary files need a specification, unique words and explanations of at least 40 characters', () => {
  const value = { format: 'quiz-glossary', version: 1, spec: 'rfc-7523', terms };
  assert.deepEqual(validateGlossary(value).terms[1].aliases, ['AS']);
  assert.equal(Object.hasOwn(validateGlossary(value).terms[0], 'aliases'), false);
  for (const mutate of [
    (v) => { v.format = 'spec-understanding-quiz'; },
    (v) => { v.spec = 'RFC 7523'; },
    (v) => { v.terms = []; },
    (v) => { v.terms[0].description = 'アプリの ID です。'; },
    (v) => { v.terms[0].description = 'あ'.repeat(601); },
    (v) => { v.terms[2].term = 'AS'; },
    (v) => { v.terms[1].aliases = ['client_id']; },
    (v) => { v.terms[1].aliases = 'AS'; },
    (v) => { delete v.terms[0].term; },
  ]) {
    const broken = structuredClone(value); mutate(broken);
    assert.throws(() => validateGlossary(broken));
  }
});

test('answered questions show the glossary terms they use, and each specification has a glossary page', async (t) => {
  const revision = { repository: 'maronnjapan/readRFCInMobile', commit: '1'.repeat(40), path: questionFilePath(fixture) };
  const set = { id: await questionSetId(revision), revision, artifact: fixture };
  const app = await startQuizWorker({ questionCatalog: [set], glossaryCatalog: { 'rfc-7523': terms } });
  t.after(() => app.mf.dispose());
  const call = app.client();

  const list = await (await call('/quiz?spec=rfc-7523')).text();
  assert.match(list, /<a href="\/quiz\?glossary=rfc-7523">用語集を見る（3語）<\/a>/);
  assert.ok(!(await (await call('/quiz')).text()).includes('用語集を見る'), 'the link needs a specification');
  const page = await (await call('/quiz?glossary=rfc-7523')).text();
  assert.match(page, /<dt id="term-1" tabindex="-1">認可サーバー（AS）<\/dt><dd>利用者のログインと同意を受け付けて/);
  assert.match(page, /href="\/quiz\?spec=rfc-7523"/);
  assert.equal((await call('/quiz?glossary=rfc-0000')).status, 404);

  const state = await (await call(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: {} })).json();
  const before = await (await call(`/quiz?attempt=${state.id}`)).text();
  assert.ok(!before.includes('quiz-glossary'), 'explanations of terms are not shown before answering');
  assert.equal((await call(`/api/attempts/${state.id}/instant-answers`, { method: 'POST', body: { questionId: 'client-sub', answer: 1 } })).status, 200);
  const after = await (await call(`/quiz?attempt=${state.id}&question=client-sub`)).text();
  assert.match(after, /OAuth クライアントの <a class="quiz-term-ref" href="#feedback-term-0">client_id<\/a> とする/, 'terms in the explanation link to the glossary below');
  assert.match(after, /<details class="quiz-glossary"><summary>用語集（2語）<\/summary>/);
  assert.ok(after.indexOf('<dt id="feedback-term-0" tabindex="-1">client_id</dt>') > 0, 'the link target is the term in the glossary');
  assert.ok(after.indexOf('>client_id</dt>') < after.indexOf('>認可サーバー（AS）</dt>'), 'terms of the explanation come first, then those of the options');
  assert.ok(!after.includes('>nonce</dt>'), 'unused terms are left out');
  assert.match(after, /href="\/quiz\?glossary=rfc-7523">この仕様の用語集をすべて見る/);
  assert.equal(Object.hasOwn(await (await call(`/api/attempts/${state.id}`)).json(), 'glossary'), false);
});

test('quick sets explain terms in the glossary of their specification, not in parentheses', async () => {
  const directory = new URL('../questions/spec/', import.meta.url);
  let checked = 0;
  for (const file of (await readdir(directory)).filter((name) => name.endsWith('.json'))) {
    const set = JSON.parse(await readFile(new URL(file, directory), 'utf8'));
    if (set.effort !== 'quick') continue;
    const glossary = validateGlossary(JSON.parse(await readFile(new URL(`../glossaries/${set.spec.id}.json`, import.meta.url), 'utf8')));
    const words = glossary.terms.flatMap((entry) => [entry.term, ...(entry.aliases || [])]);
    for (const question of set.questions) {
      const explanation = set.solutions[question.id].explanation;
      assert.ok(glossaryEntries([explanation], glossary.terms).length > 0, `${file}: ${question.id} uses at least one glossary term`);
      for (const [, before, inner] of explanation.matchAll(/([^\s。、（）()]{1,30}) ?[（(]([^（）()]*)[）)]/g)) {
        const glossed = words.some((word) => before.endsWith(word)) && /[ぁ-んァ-ヶ一-龠]/.test(inner) && !words.includes(inner) && inner.length > 12;
        assert.equal(glossed, false, `${file}: ${question.id} explains a glossary term inline (${inner})`);
      }
      checked++;
    }
  }
  assert.ok(checked >= 160);
});
