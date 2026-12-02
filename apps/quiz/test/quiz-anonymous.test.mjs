import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startQuizWorker, patternsFixture, accessToken } from '../test-support/quiz-worker.mjs';
import { isImmediate } from '../shared/quiz-types.js';

let worker;
before(async () => { worker = await startQuizWorker(); });
after(async () => { await worker?.mf.dispose(); });

async function answerWithoutLogin(app, call) {
  const list = await call('/api/question-sets?spec=rfc-7591');
  assert.equal(list.status, 200);
  const set = (await list.json()).sets.find((entry) => entry.revision.path.endsWith('/rfc-7591.json'));
  assert.ok(set, 'GitHub files are available without an import');
  const response = await call(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: {} });
  assert.equal(response.status, 201);
  const attempt = await response.json();
  for (const question of patternsFixture.questions.filter(isImmediate)) {
    const result = await call(`/api/attempts/${attempt.id}/instant-answers`, { method: 'POST', body: {
      questionId: question.id, answer: patternsFixture.solutions[question.id].answer,
    } });
    assert.equal(result.status, 200);
    const data = await result.json();
    assert.equal(data.results.at(-1).score, question.points);
    assert.equal(data.completed, false);
  }
  const saved = await call(`/api/attempts/${attempt.id}/answers`, { method: 'POST', body: { answers: { 'public-client-design': '公開クライアントには none。TLS で redirect_uris を含む JSON を POST する。' } } });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).status, 'saved');
  assert.equal(app.executions.size, 0, 'answering and saving never start AI');
  return { set, attempt };
}

test('unconfigured Access permits anonymous discovery, immediate scoring and written saving from GitHub files', async () => {
  const app = await startQuizWorker({ access: false });
  try {
    const call = app.anonymousClient();
    const landing = await call('/quiz');
    assert.equal(landing.status, 200);
    const cookie = landing.headers.get('set-cookie');
    for (const flag of ['__Host-quiz-session=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.includes(flag));
    const { set, attempt } = await answerWithoutLogin(app, call);
    const row = await app.db.prepare('SELECT * FROM question_sets WHERE id = ?').bind(set.id).first();
    assert.deepEqual(Object.keys(JSON.parse(row.public_json)), ['spec']);
    assert.equal(row.solutions_json, '{}');
    assert.equal(row.materials_json, '{}');
    const owner = await app.db.prepare('SELECT owner FROM attempts WHERE id = ?').bind(attempt.id).first();
    assert.ok(owner.owner.startsWith('guest:'));
    assert.ok(!owner.owner.includes(cookie.split('=')[1].split(';')[0]), 'cookie capability is hashed at rest');
    const page = await call(`/quiz?attempt=${attempt.id}&grade=1`);
    const html = await page.text();
    assert.match(html, /回答は保存済みです/);
    assert.match(html, /回答例・採点基準を確認/);
    assert.ok(html.includes(patternsFixture.solutions['public-client-design'].explanation));
    const resumed = await (await call(`/api/attempts/${attempt.id}`)).json();
    assert.deepEqual(resumed.solutions, { 'public-client-design': patternsFixture.solutions['public-client-design'] });
    assert.ok(!html.includes('data-auto-grade'));
    assert.ok(!html.includes('id="grading-form"'));
    assert.equal((await call(`/api/attempts/${attempt.id}/grading-requests`, { method: 'POST', body: {} })).status, 503);
    assert.equal(app.executions.size, 0);
  } finally { await app.mf.dispose(); }
});

test('anonymous attempts remain private, resume with their cookie and reject cross-site mutations', async () => {
  const owner = worker.anonymousClient();
  const other = worker.anonymousClient();
  const { set, attempt } = await answerWithoutLogin(worker, owner);
  const resumed = await (await owner(`/api/attempts/${attempt.id}`)).json();
  assert.equal(resumed.status, 'saved');
  assert.equal(resumed.results.filter((r) => r.status !== 'pending').length, 5);
  assert.equal((await other(`/api/attempts/${attempt.id}`)).status, 404);
  assert.equal((await other(`/quiz?attempt=${attempt.id}`)).status, 404);
  assert.equal((await other(`/api/attempts/${attempt.id}/answers`, { method: 'POST', body: { answers: {} } })).status, 404);
  assert.deepEqual((await (await other(`/api/question-sets/${set.id}/attempts`)).json()).attempts, []);
  assert.ok((await (await owner(`/api/question-sets/${set.id}/attempts`)).json()).attempts.some((row) => row.id === attempt.id));
  assert.equal((await owner(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: {}, headers: { Origin: 'https://evil.test' } })).status, 403);
  assert.equal((await owner(`/quiz/attempts/${attempt.id}/grading-requests`, { method: 'POST', form: {}, headers: { Accept: 'application/json' } })).status, 401);
  assert.equal((await owner(`/api/attempts/${attempt.id}/grading-requests`, { method: 'POST', body: {} })).status, 401);
  assert.equal(worker.executions.size, 0);
});

test('login preserves anonymous answers and only their owner can request paid grading', async () => {
  const call = worker.anonymousClient();
  const { attempt } = await answerWithoutLogin(worker, call);
  const gradingPath = `/api/attempts/${attempt.id}/grading-requests`;
  assert.equal((await worker.client('stranger')(gradingPath, { method: 'POST', body: {} })).status, 404);
  const wrongAudience = accessToken('reader', { aud: ['other-app'] });
  assert.equal((await call(gradingPath, { method: 'POST', body: {}, headers: { 'cf-access-jwt-assertion': wrongAudience } })).status, 401);
  const login = await call(`/quiz/ai-grading?attempt=${attempt.id}`, { subject: 'reader' });
  assert.equal(login.status, 200);
  assert.match(await login.text(), /id="grading-form"/);
  assert.equal(worker.executions.size, 0, 'login alone does not request AI');
  const response = await call(gradingPath, { method: 'POST', body: {}, subject: 'reader' });
  assert.equal(response.status, 202);
  const job = await response.json();
  await worker.waitForExecution(job.id);
  assert.equal((await call(gradingPath, { method: 'POST', body: {}, subject: 'another-user' })).status, 403);
  const row = await worker.db.prepare('SELECT owner, anonymous_owner FROM attempts WHERE id = ?').bind(attempt.id).first();
  assert.equal(row.owner, 'reader');
  assert.ok(row.anonymous_owner.startsWith('guest:'));
  assert.equal((await worker.complete(job.id)).status, 200);
  assert.equal((await (await call(`/api/attempts/${attempt.id}`)).json()).status, 'graded', 'public polling still works after authentication');
  assert.equal((await (await worker.client('reader')(`/api/attempts/${attempt.id}`)).json()).status, 'graded', 'the signed-in owner can also resume elsewhere');
});

test('all fifteen RFC 9449 files are discoverable and answerable without Access or importing', async () => {
  const app = await startQuizWorker({ access: false });
  try {
    const call = app.anonymousClient();
    const list = await (await call('/api/question-sets?spec=rfc-9449')).json();
    assert.equal(list.sets.length, 15);
    assert.equal(list.sets.filter((set) => set.effort === 'quick').length, 4);
    let count = 0;
    for (const set of list.sets) {
      const file = set.revision.path.split('/').at(-1);
      const artifact = JSON.parse(await readFile(new URL(`../questions/spec/${file}`, import.meta.url), 'utf8'));
      const start = await call(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: {} });
      assert.equal(start.status, 201);
      const attempt = await start.json();
      assert.deepEqual(attempt.set.questions.map((q) => q.id), artifact.questions.map((q) => q.id));
      for (const question of artifact.questions.filter(isImmediate)) {
        const result = await call(`/api/attempts/${attempt.id}/instant-answers`, { method: 'POST', body: {
          questionId: question.id, answer: artifact.solutions[question.id].answer,
        } });
        assert.equal(result.status, 200, `${file}: ${question.id}`);
      }
      const answers = Object.fromEntries(artifact.questions.filter((q) => !isImmediate(q)).map((q) => [q.id,
        q.type === 'implementation' ? artifact.solutions[q.id].referenceCode : '仕様の要件に沿って検証し、条件に一致しない要求を拒否する。',
      ]));
      if (Object.keys(answers).length) {
        const saved = await call(`/api/attempts/${attempt.id}/answers`, { method: 'POST', body: { answers } });
        assert.equal(saved.status, 200, file);
        assert.equal((await saved.json()).status, 'saved');
      } else {
        // サクッと解くセットは選択式だけなので、最後の 1 問で採点まで終わる。
        const done = await (await call(`/api/attempts/${attempt.id}`)).json();
        assert.equal(done.status, 'graded', file);
        assert.equal(done.results.reduce((sum, result) => sum + result.score, 0), artifact.questions.length, file);
      }
      count += artifact.questions.length;

      if (artifact.questions.some((q) => q.type === 'implementation')) {
        const readingStart = await call(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: { implementationMode: 'reading' } });
        assert.equal(readingStart.status, 201);
        const reading = await readingStart.json();
        assert.equal(reading.set.questions.length, 8);
        assert.ok(reading.set.questions.every((q) => q.type === 'choice' && q.implementationMode === 'reading'));
        for (const question of reading.set.questions) {
          const result = await call(`/api/attempts/${reading.id}/instant-answers`, { method: 'POST', body: {
            questionId: question.id, answer: artifact.solutions[question.id].mobileAnswer,
          } });
          assert.equal(result.status, 200, `${file}: ${question.id} (reading)`);
          assert.equal((await result.json()).results.at(-1).score, question.points);
        }
        const completed = await (await call(`/api/attempts/${reading.id}`)).json();
        assert.equal(completed.status, 'graded');
        assert.equal(completed.completed, true);
      }
    }
    assert.equal(count, 288);
    assert.equal(app.executions.size, 0);
  } finally { await app.mf.dispose(); }
});

test('all twenty NIST SP 800-207 files are listed for the PDF and answerable without Access or importing', async () => {
  const app = await startQuizWorker({ access: false });
  try {
    const call = app.anonymousClient();
    // リーダーの「問題を解く」は、PDF の SHA-256 の先頭 16 文字を仕様 ID にして一覧を開く。
    const pdf = JSON.parse(await readFile(new URL('../../../pdfs/index.json', import.meta.url), 'utf8')).find((entry) => entry.file === 'NIST.SP.800-207.pdf');
    const spec = `pdf-${pdf.sha256.slice(0, 16)}`;
    const list = await (await call(`/api/question-sets?spec=${spec}`)).json();
    assert.equal(list.sets.length, 20);
    assert.equal(list.sets.filter((set) => set.effort === 'quick').length, 4);
    const source = (await readFile(new URL('../specs/nist-sp-800-207.txt', import.meta.url), 'utf8')).split('\n');
    let count = 0;
    for (const set of list.sets) {
      const file = set.revision.path.split('/').at(-1);
      const artifact = JSON.parse(await readFile(new URL(`../questions/spec/${file}`, import.meta.url), 'utf8'));
      assert.equal(artifact.spec.path, 'apps/quiz/specs/nist-sp-800-207.txt', file);
      for (const ref of artifact.references) {
        assert.equal(ref.excerpt, source.slice(ref.startLine - 1, ref.endLine).join('\n'), `${file}: ${ref.id} cites the stored text`);
      }
      // 実装問題はコード読解で開始し、すべての正解を保存済みの解答で即時採点する。
      const start = await call(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: { implementationMode: 'reading' } });
      assert.equal(start.status, 201);
      const attempt = await start.json();
      assert.deepEqual(attempt.set.questions.map((q) => q.id), artifact.questions.map((q) => q.id));
      for (const question of attempt.set.questions.filter(isImmediate)) {
        const solution = artifact.solutions[question.id];
        const result = await call(`/api/attempts/${attempt.id}/instant-answers`, { method: 'POST', body: {
          questionId: question.id, answer: question.implementationMode === 'reading' ? solution.mobileAnswer : solution.answer,
        } });
        assert.equal(result.status, 200, `${file}: ${question.id}`);
        assert.equal((await result.json()).results.at(-1).score, question.points, `${file}: ${question.id}`);
      }
      const written = attempt.set.questions.filter((q) => !isImmediate(q));
      if (written.length) {
        const saved = await call(`/api/attempts/${attempt.id}/answers`, { method: 'POST', body: {
          answers: Object.fromEntries(written.map((q) => [q.id, '本文の該当する節に沿って、方針と理由を箇条書きで述べる。'])),
        } });
        assert.equal(saved.status, 200, file);
        assert.equal((await saved.json()).status, 'saved');
      }
      count += artifact.questions.length;
    }
    assert.equal(count, 386);
    assert.equal(app.executions.size, 0);
  } finally { await app.mf.dispose(); }
});

test('all six RFC 10070 files cite the stored texts and are answerable without Access or importing', async () => {
  const app = await startQuizWorker({ access: false });
  try {
    const call = app.anonymousClient();
    // リーダーの「問題を解く」は、RFC 番号から仕様 ID（rfc-10070）を作って一覧を開く。
    const list = await (await call('/api/question-sets?spec=rfc-10070')).json();
    assert.equal(list.sets.length, 6);
    assert.equal(list.sets.filter((set) => set.effort === 'quick').length, 3);
    const sources = new Map();
    const lines = async (path) => {
      if (!sources.has(path)) sources.set(path, (await readFile(new URL(`../../../${path}`, import.meta.url), 'utf8')).split('\n'));
      return sources.get(path);
    };
    let count = 0;
    for (const set of list.sets) {
      const file = set.revision.path.split('/').at(-1);
      const artifact = JSON.parse(await readFile(new URL(`../questions/spec/${file}`, import.meta.url), 'utf8'));
      assert.equal(artifact.spec.path, 'rfcs/rfc10070.txt', file);
      // 更新される側の RFC など、関連する仕様の本文も出典にしている。どの出典も、保存している本文の行と一致する。
      for (const ref of artifact.references) {
        assert.equal(ref.excerpt, (await lines(ref.path)).slice(ref.startLine - 1, ref.endLine).join('\n'), `${file}: ${ref.id} cites the stored text`);
      }
      // 実装問題はコード読解で開始し、すべての正解を保存済みの解答で即時採点する。
      const start = await call(`/api/question-sets/${set.id}/attempts`, { method: 'POST', body: { implementationMode: 'reading' } });
      assert.equal(start.status, 201);
      const attempt = await start.json();
      assert.deepEqual(attempt.set.questions.map((q) => q.id), artifact.questions.map((q) => q.id));
      for (const question of attempt.set.questions.filter(isImmediate)) {
        const solution = artifact.solutions[question.id];
        const result = await call(`/api/attempts/${attempt.id}/instant-answers`, { method: 'POST', body: {
          questionId: question.id, answer: question.implementationMode === 'reading' ? solution.mobileAnswer : solution.answer,
        } });
        assert.equal(result.status, 200, `${file}: ${question.id}`);
        assert.equal((await result.json()).results.at(-1).score, question.points, `${file}: ${question.id}`);
      }
      const written = attempt.set.questions.filter((q) => !isImmediate(q));
      if (written.length) {
        const saved = await call(`/api/attempts/${attempt.id}/answers`, { method: 'POST', body: {
          answers: Object.fromEntries(written.map((q) => [q.id, 'aud を認可サーバーの発行者識別子だけにし、それ以外を拒否する。'])),
        } });
        assert.equal(saved.status, 200, file);
        assert.equal((await saved.json()).status, 'saved');
      } else if (artifact.effort === 'quick') {
        // サクッと解くセットは選択式だけなので、最後の 1 問で採点まで終わる。
        const done = await (await call(`/api/attempts/${attempt.id}`)).json();
        assert.equal(done.status, 'graded', file);
        assert.equal(done.results.reduce((sum, result) => sum + result.score, 0), artifact.questions.length, file);
      }
      count += artifact.questions.length;
    }
    assert.equal(count, 122);
    assert.equal(app.executions.size, 0);
  } finally { await app.mf.dispose(); }
});
