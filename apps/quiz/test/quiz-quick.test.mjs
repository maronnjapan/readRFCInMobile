import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { promptData, startQuizWorker, fixture } from '../test-support/quiz-worker.mjs';
import { validateSet, validateCategories } from '../worker/contracts.js';
import { QUICK_LIMITS } from '../shared/quiz-types.js';
import { questionFilePath } from '../shared/question-paths.js';
import { questionSetId } from '../shared/question-revisions.js';

// サクッと解くセット: 出典は既存のサンプルを使い、短い選択式だけを並べる。
function quickFixture(count = 3) {
  const value = structuredClone(fixture);
  Object.assign(value, { id: 'rfc-7523-quick', title: 'RFC 7523 サクッと: JWT クレーム', effort: 'quick' });
  value.questions = Array.from({ length: count }, (_, i) => ({ id: `quick-${i + 1}`, type: 'choice', category: i % 3 ? 'knowledge' : 'vocabulary',
    ...(i % 3 ? {} : { term: 'sub' }), prompt: `クライアント認証の JWT で sub に入れる値は？（${i + 1}）`,
    options: ['client_id', '認可サーバーの URL', '利用者名'], points: 1, referenceIds: ['jwt-claims'] }));
  // 問題は短くても、解説は詳しめに書く決まり。
  const explanation = 'セクション 3。クライアント認証に使う JWT では、sub を OAuth クライアントの client_id にしなければなりません (MUST)。sub は、JWT のサブジェクトであるプリンシパルを識別するクレームです。認可サーバーを識別する値は、sub ではなく aud に入れます。認可グラントとして使う JWT では、sub は通常、アクセストークンを求める対象の、認可されたアクセサー (リソースオーナーなど) を識別します。';
  value.solutions = Object.fromEntries(value.questions.map((q) => [q.id, { answer: 0, explanation }]));
  return value;
}

test('quick sets accept only short scenario-free choices and expose their effort', () => {
  assert.equal(validateSet(quickFixture(), { published: true }).public.effort, 'quick');
  assert.equal(Object.hasOwn(validateSet(fixture).public, 'effort'), false, 'existing files stay standard');
  assert.equal(Object.hasOwn(validateSet({ ...structuredClone(fixture), effort: 'standard' }).public, 'effort'), false);
  const limit = structuredClone(quickFixture());
  limit.questions[1].prompt = 'あ'.repeat(QUICK_LIMITS.prompt);
  limit.questions[1].options = ['a', 'b', 'c', 'い'.repeat(QUICK_LIMITS.option)];
  limit.solutions['quick-2'].explanation = 'う'.repeat(QUICK_LIMITS.explanation);
  limit.solutions['quick-3'].explanation = 'う'.repeat(QUICK_LIMITS.explanationMin);
  validateSet(limit);
  for (const mutate of [
    (v) => { v.effort = 'easy'; },
    (v) => { v.effort = ['quick']; },
    (v) => { Object.assign(v.questions[1], { type: 'written' }); delete v.questions[1].options; v.solutions['quick-2'].rubric = [{ criterion: '説明する。', points: 1, referenceIds: ['jwt-claims'] }]; },
    (v) => { Object.assign(v.questions[1], { type: 'ordering', category: 'flow', items: [{ id: 'a', text: '送る' }, { id: 'b', text: '受け取る' }] }); v.solutions['quick-2'].answer = ['a', 'b']; },
    (v) => { Object.assign(v.questions[1], { category: 'debugging', scenario: '受信者の異なる JWT を受理した。' }); },
    (v) => { v.questions[1].scenario = '認可サーバーが JWT を受け取った。'; },
    (v) => { v.questions[1].prompt = 'あ'.repeat(QUICK_LIMITS.prompt + 1); },
    (v) => { v.questions[1].options = ['a', 'b', 'c', 'd', 'e']; },
    (v) => { v.questions[1].options[2] = 'い'.repeat(QUICK_LIMITS.option + 1); },
    (v) => { v.solutions['quick-2'].explanation = 'う'.repeat(QUICK_LIMITS.explanation + 1); },
    (v) => { v.solutions['quick-2'].explanation = 'う'.repeat(QUICK_LIMITS.explanationMin - 1); },
  ]) {
    const value = quickFixture(); mutate(value);
    assert.throws(() => validateSet(value));
  }
  assert.throws(() => validateSet({ ...quickFixture(), questions: quickFixture().questions.map((q, i) => i === 1 ? { ...q, prompt: 'あ'.repeat(QUICK_LIMITS.prompt + 1) } : q) }), /quick-2/, 'the message names the question to shorten');
  assert.deepEqual(validateCategories(['vocabulary', 'comparison'], 2, 'quick'), ['vocabulary', 'comparison']);
  for (const category of ['flow', 'design', 'debugging', 'implementation']) assert.throws(() => validateCategories([category], 5, 'quick'), /サクッと/);
  assert.equal(questionFilePath(quickFixture()), 'apps/quiz/questions/spec/rfc-7523-quick.json');
  assert.equal(questionFilePath(fixture), 'apps/quiz/questions/spec/rfc-7523.json');
});

test('specification sets have no question or reference cap', () => {
  assert.equal(validateSet(quickFixture(45)).public.questions.length, 45);
  const value = structuredClone(fixture);
  const [choice] = value.questions;
  value.questions = Array.from({ length: 25 }, (_, i) => ({ ...choice, id: `choice-${i + 1}` }));
  value.solutions = Object.fromEntries(value.questions.map((q) => [q.id, fixture.solutions[choice.id]]));
  value.references = Array.from({ length: 45 }, (_, i) => ({ ...fixture.references[0], id: i ? `jwt-claims-${i}` : 'jwt-claims' }));
  const { public: set } = validateSet(value, { published: true });
  assert.equal(set.questions.length, 25);
  assert.equal(set.references.length, 45);
});

let worker;
before(async () => { worker = await startQuizWorker(); });
after(async () => { await worker?.mf.dispose(); });

test('the list puts quick sets first with a label and the set page explains the format briefly', async (t) => {
  // デプロイに含まれる問題と同じく、カタログの順（通常のセットが先）で読み込む。
  const [standard, quick] = await Promise.all([fixture, quickFixture()].map(async (artifact, index) => {
    const revision = { repository: 'maronnjapan/readRFCInMobile', commit: String(index + 1).repeat(40), path: questionFilePath(artifact) };
    return { id: await questionSetId(revision), revision, artifact };
  }));
  const app = await startQuizWorker({ questionCatalog: [standard, quick] });
  t.after(() => app.mf.dispose());
  const call = app.client();
  const listed = async () => (await (await call('/api/question-sets')).json()).sets;
  assert.deepEqual((await listed()).map((set) => [set.id, set.effort]), [[standard.id, undefined], [quick.id, 'quick']]);
  const list = await (await call('/quiz')).text();
  assert.ok(list.indexOf(quick.artifact.title) < list.indexOf(standard.artifact.title), 'quick sets are listed first');
  assert.equal(list.split('<span class="tag">サクッと</span>').length, 2, 'only the quick set is labelled');
  const setup = await (await call(`/quiz?set=${quick.id}`)).text();
  assert.match(setup, /<span class="tag">サクッと<\/span> 全3問（単語の意味・知識）。短い選択式だけのセットです。/);
  assert.ok(!setup.includes('AI採点の利用時だけ'));
  assert.ok(!(await (await call(`/quiz?set=${standard.id}`)).text()).includes('サクッと'));

  const state = await (await call(`/api/question-sets/${quick.id}/attempts`, { method: 'POST', body: {} })).json();
  assert.equal(state.set.effort, 'quick');
  assert.equal((await listed()).find((set) => set.id === quick.id).effort, 'quick', 'the label survives registering the set for an attempt');
  const question = await (await call(`/quiz?attempt=${state.id}`)).text();
  assert.match(question, /即時採点 1 \/ 3/);
  assert.ok(!question.includes('AI採点'), 'quick question pages omit the AI grading note');
  let saved;
  for (const q of quick.artifact.questions) saved = await (await call(`/api/attempts/${state.id}/instant-answers`, { method: 'POST', body: { questionId: q.id, answer: 0 } })).json();
  assert.equal(saved.status, 'graded');
  assert.equal(saved.results.reduce((sum, result) => sum + result.score, 0), 3);
  assert.equal(app.executions.size, 0, 'quick sets never need AI grading');
});

test('AI authoring accepts any positive count and builds a quick prompt only when requested', async () => {
  const author = worker.client('author');
  const context = (id) => ({ id, title: fixture.title, spec: fixture.spec, references: fixture.references });
  const request = (body) => author('/api/authoring/requests', { method: 'POST', body: { material: '出典の本文を参照', ...body } });
  assert.equal((await request({ context: context('many-questions'), questionCount: 12 })).status, 202, 'specification-only requests are no longer limited to ten');
  for (const body of [{ effort: 'easy' }, { effort: 'quick', questionCategories: ['design'] }, { questionCount: 0 }]) {
    assert.equal((await request({ context: context('rejected'), questionCount: 3, ...body })).status, 400);
  }

  const quickBody = { questionCount: 3, questionCategories: ['vocabulary', 'knowledge'], effort: 'quick' };
  const job = await (await request({ context: context('rfc-7523-quick'), ...quickBody })).json();
  const execution = await worker.waitForExecution(job.id);
  assert.match(execution.input.system, /サクッと解くセット/);
  assert.match(execution.input.system, new RegExp(`問題文は${QUICK_LIMITS.prompt}文字以内`));
  assert.match(execution.input.system, new RegExp(`解説は短くしません。上の指示どおり詳しめに、${QUICK_LIMITS.explanationMin}〜${QUICK_LIMITS.explanation}文字`));
  assert.match(execution.input.system, /explanation（解説）は詳しめに書きます/);
  assert.match(execution.input.system, /専門用語を知らない人が読んでも分かるように書きます/);
  assert.match(execution.input.system, /用語集（問題とは別のファイル）で説明します。解説の中に括弧で用語の言い換えを挟まないでください/);
  assert.equal(promptData(execution).effort, 'quick');
  const { effort, ...generated } = quickFixture();
  await worker.complete(job.id, { output: generated });
  const result = await (await author(`/api/authoring/requests/${job.id}`)).json();
  assert.equal(result.status, 'completed');
  assert.equal(result.artifact.effort, effort, 'the requested effort is saved with the draft');
  assert.equal(result.artifact.status, 'draft');

  const long = await (await request({ context: context('rfc-7523-quick-long'), ...quickBody })).json();
  const terse = quickFixture();
  terse.solutions['quick-1'].explanation = 'セクション 3。sub は client_id にします。';
  await worker.complete(long.id, { output: terse });
  assert.equal((await (await author(`/api/authoring/requests/${long.id}`)).json()).status, 'failed', 'drafts with a terse explanation break the quick format and are rejected');

  const standard = await (await request({ context: context('standard-request'), questionCount: 2 })).json();
  const standardExecution = await worker.waitForExecution(standard.id);
  assert.ok(!standardExecution.input.system.includes('サクッと'));
  await worker.complete(standard.id, { output: { ...structuredClone(fixture), effort: 'quick' } });
  const draft = await (await author(`/api/authoring/requests/${standard.id}`)).json();
  assert.equal(draft.status, 'completed');
  assert.equal(Object.hasOwn(draft.artifact, 'effort'), false, 'the model cannot choose the effort');
});
