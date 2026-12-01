import { QUESTION_CATEGORIES, ANSWER_TYPES, CODE_LANGUAGES, QUIZ_EFFORTS, QUICK_CATEGORIES, QUICK_LIMITS, effortOf, categoryOf, isImmediate, needsGrading, sameAnswer } from '../shared/quiz-types.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (message) => { throw new HttpError(400, message); };
export const repository = (v) => typeof v === 'string' && /^[\w.-]+\/[\w.-]+$/.test(v) && !v.includes('..');
export const sha = (v) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
export const slug = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/.test(v);
export const text = (v, max = 2000) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
export const filePath = (v) => text(v, 500) && !v.startsWith('/') && !v.split('/').some((p) => ['..', '.', ''].includes(p)) && !/[\\\x00-\x1f]/.test(v);
export const uuid = (v) => typeof v === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);

export function validateContext(c, { requirePrDiff = true } = {}) {
  if (!c || !slug(c.id) || !text(c.title, 500)) fail('問題の ID・題名を確認してください。');
  if (c.spec != null && (!slug(c.spec.id) || !['proposed', 'adopted', 'obsolete', 'draft'].includes(c.spec.status)
      || !repository(c.spec.repository) || !sha(c.spec.commit) || !filePath(c.spec.path))) fail('仕様の ID・状態・固定コミットを確認してください。');
  if (!c.spec && !c.pullRequest) fail('仕様、または PR の出典が必要です。');
  if (!Array.isArray(c.references) || !c.references.length) fail('出典が必要です。');
  const ids = new Set();
  for (const r of c.references) {
    if (!r || !slug(r.id) || ids.has(r.id) || !['spec', 'code', 'diff', 'pull_request'].includes(r.kind)
        || !repository(r.repository) || !sha(r.commit) || !filePath(r.path)
        || !Number.isInteger(r.startLine) || r.startLine < 1 || !Number.isInteger(r.endLine) || r.endLine < r.startLine
        || !text(r.reason, 1000) || !text(r.excerpt, 16000)) fail('出典のファイル・行範囲・参照理由・本文を確認してください。');
    ids.add(r.id);
  }
  if (c.spec && !c.references.some((r) => r.kind === 'spec' && r.repository === c.spec.repository && r.commit === c.spec.commit && r.path === c.spec.path)) fail('対象仕様の出典が必要です。');
  if (c.pullRequest && (!repository(c.pullRequest.repository) || !Number.isInteger(c.pullRequest.number) || c.pullRequest.number < 1
      || !sha(c.pullRequest.baseSha) || !sha(c.pullRequest.headSha))) fail('PR の版を確認してください。');
  if (requirePrDiff && c.pullRequest && !c.references.some((r) => r.kind === 'diff' && r.repository === c.pullRequest.repository && r.commit === c.pullRequest.headSha)) fail('PR の問題には差分の出典が必要です。');
  if (c.references.some((r) => r.kind === 'pull_request' && (!c.pullRequest || r.repository !== c.pullRequest.repository
      || r.commit !== c.pullRequest.headSha || r.path !== `pulls/${c.pullRequest.number}`))) fail('PR 本文の保存資料と対象 PR が一致しません。');
  return c;
}

const refsValid = (ids, allowed) => Array.isArray(ids) && ids.length > 0 && ids.every((id) => allowed.has(id));
const permutation = (value, items) => Array.isArray(value) && value.length === items.length
  && new Set(value).size === items.length && value.every((id) => items.some((item) => item.id === id));
const validOptions = (options) => Array.isArray(options) && options.length >= 2 && options.length <= 8
  && options.every((o) => text(o, 2000)) && new Set(options.map((o) => o.trim())).size === options.length;

export function validateImplementationMode(value = 'code') {
  if (!['code', 'reading'].includes(value)) fail('実装問題の回答形式は code または reading を指定してください。');
  return value;
}

function validateImplementation(q, solution) {
  const code = q.implementation;
  if (!code || typeof code.language !== 'string' || !Object.hasOwn(CODE_LANGUAGES, code.language) || !text(code.starterCode, 12000)
      || !Array.isArray(code.cases) || code.cases.length < 1 || code.cases.length > 8
      || code.cases.some((c) => !c || !text(c.name, 200) || !text(c.input, 2000) || !text(c.expected, 2000))
      || new Set(code.cases.map((c) => c.name.trim())).size !== code.cases.length) fail('実装問題の言語・初期コード・入出力ケースを確認してください。');
  if (!code.mobile || !text(code.mobile.prompt, 4000) || !text(code.mobile.code, 12000) || !validOptions(code.mobile.options)
      || !Number.isInteger(solution.mobileAnswer) || solution.mobileAnswer < 0 || solution.mobileAnswer >= code.mobile.options.length
      || !text(solution.mobileExplanation, 6000) || !text(solution.referenceCode, 16000)) fail('スマホ向けのコード読解問題・選択肢・正解・解説と、参考実装が必要です。');
}

export function validateEffort(value = 'standard') {
  if (typeof value !== 'string' || !Object.hasOwn(QUIZ_EFFORTS, value)) fail('セットの effort は standard または quick を指定してください。');
  return value;
}

export function validateCategories(value, count, effort = 'standard') {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.length || value.length > count || new Set(value).size !== value.length
      || value.some((v) => typeof v !== 'string' || !Object.hasOwn(QUESTION_CATEGORIES, v))) fail('出題カテゴリは問題数以内で指定してください。');
  if (effort === 'quick' && value.some((v) => !QUICK_CATEGORIES.includes(v))) fail(`サクッと解くセットのカテゴリは ${QUICK_CATEGORIES.join('・')} から指定してください。`);
  return value;
}

export function validateSet(value, { published = false } = {}) {
  validateContext(value);
  if (value.format !== 'spec-understanding-quiz' || value.version !== 1 || !['draft', 'published'].includes(value.status)
      || (published && value.status !== 'published')) fail('公開前に問題をレビューし、status を published にしてください。');
  if (!Array.isArray(value.questions) || !value.questions.length || !value.solutions || Array.isArray(value.solutions)) fail('問題と採点情報が必要です。');
  const quick = validateEffort(effortOf(value)) === 'quick';
  const refs = new Set(value.references.map((r) => r.id));
  const ids = new Set();
  for (const q of value.questions) {
    if (!q || !slug(q.id) || ids.has(q.id) || typeof q.type !== 'string' || !Object.hasOwn(ANSWER_TYPES, q.type)
        || typeof categoryOf(q) !== 'string' || !Object.hasOwn(QUESTION_CATEGORIES, categoryOf(q)) || !text(q.prompt, 4000)
        || !Number.isInteger(q.points) || q.points < 1 || q.points > 20 || !refsValid(q.referenceIds, refs)) fail('問題の形式・配点・出典を確認してください。');
    if ((categoryOf(q) === 'vocabulary' && !text(q.term, 200)) || (categoryOf(q) === 'flow' && q.type !== 'ordering')
        || (['design', 'debugging', 'implementation'].includes(categoryOf(q)) && !text(q.scenario, 6000))
        || ((categoryOf(q) === 'implementation') !== (q.type === 'implementation'))
        || (q.scenario !== undefined && !text(q.scenario, 6000)) || (q.answerHint !== undefined && !text(q.answerHint, 2000))) fail('カテゴリに必要な用語・ユースケース・回答のヒントを確認してください。');
    ids.add(q.id);
    const s = value.solutions[q.id];
    if (!s || !text(s.explanation, 6000)) fail('各問題の解説が必要です。');
    // 形式で負荷を保証する。長い問題や読解・記述は通常のセットに分ける。
    if (quick && (q.type !== 'choice' || !QUICK_CATEGORIES.includes(categoryOf(q)) || q.scenario !== undefined || q.prompt.length > QUICK_LIMITS.prompt
        || !validOptions(q.options) || q.options.length > QUICK_LIMITS.options || q.options.some((o) => o.length > QUICK_LIMITS.option)
        || s.explanation.length < QUICK_LIMITS.explanationMin || s.explanation.length > QUICK_LIMITS.explanation)) fail(`サクッと解くセットは、シナリオなしの短い選択式だけにしてください（${q.id}）。カテゴリは ${QUICK_CATEGORIES.join('・')}、選択肢は${QUICK_LIMITS.options}個・各${QUICK_LIMITS.option}文字、問題文は${QUICK_LIMITS.prompt}文字までです。解説は詳しめに、${QUICK_LIMITS.explanationMin}〜${QUICK_LIMITS.explanation}文字で書きます。`);
    if (q.type === 'choice') {
      if (!validOptions(q.options) || !Number.isInteger(s.answer) || s.answer < 0 || s.answer >= q.options.length) fail('選択肢と正解を確認してください。');
    } else if (q.type === 'ordering') {
      if (!Array.isArray(q.items) || q.items.length < 2 || q.items.length > 8
          || q.items.some((item) => !item || !slug(item.id) || !text(item.text, 800))
          || new Set(q.items.map((item) => item.id)).size !== q.items.length
          || new Set(q.items.map((item) => item.text.trim())).size !== q.items.length
          || !permutation(s.answer, q.items)
          || (s.acceptedOrders !== undefined && (!Array.isArray(s.acceptedOrders) || s.acceptedOrders.length > 8 || s.acceptedOrders.some((order) => !permutation(order, q.items))))) fail('並べ替えの項目と正しい順序を確認してください。');
    } else {
      if (q.type === 'implementation') validateImplementation(q, s);
      if (!Array.isArray(s.rubric) || !s.rubric.length || s.rubric.length > 10
          || s.rubric.some((r) => !r || !text(r.criterion, 2000) || !Number.isInteger(r.points) || r.points < 1 || !refsValid(r.referenceIds, refs))
          || s.rubric.reduce((n, r) => n + r.points, 0) !== q.points) fail('記述式の採点基準と配点を確認してください。');
    }
  }
  if (Object.keys(value.solutions).some((id) => !ids.has(id))) fail('存在しない問題の採点情報があります。');
  const inconsistencies = value.inconsistencies || [];
  if (!Array.isArray(inconsistencies) || inconsistencies.length > 20 || inconsistencies.some((v) => !text(v.description, 3000) || !refsValid(v.referenceIds, refs))) fail('不整合の出典を確認してください。');
  // 公開データと採点情報は別オブジェクトにし、AI の余計なプロパティを配信しない。
  return {
    public: {
      logicalId: value.id, title: value.title, ...(quick ? { effort: 'quick' } : {}),
      spec: value.spec ? { id: value.spec.id, status: value.spec.status, repository: value.spec.repository, commit: value.spec.commit, path: value.spec.path } : null,
      pullRequest: value.pullRequest ? { repository: value.pullRequest.repository, number: value.pullRequest.number, baseSha: value.pullRequest.baseSha, headSha: value.pullRequest.headSha } : null,
      references: value.references.map(({ id, kind, repository, commit, path, startLine, endLine, reason }) => ({ id, kind, repository, commit, path, startLine, endLine, reason })),
      questions: value.questions.map((q) => ({ id: q.id, type: q.type, category: categoryOf(q), prompt: q.prompt, points: q.points, referenceIds: q.referenceIds,
        ...(q.type === 'choice' ? { options: q.options } : {}),
        ...(q.type === 'ordering' ? { items: q.items.map(({ id, text }) => ({ id, text })) } : {}),
        ...(q.type === 'implementation' ? { implementation: {
          language: q.implementation.language, starterCode: q.implementation.starterCode,
          cases: q.implementation.cases.map(({ name, input, expected }) => ({ name, input, expected })),
          mobile: { prompt: q.implementation.mobile.prompt, code: q.implementation.mobile.code, options: q.implementation.mobile.options },
        } } : {}),
        ...(categoryOf(q) === 'vocabulary' ? { term: q.term } : {}),
        ...(q.scenario ? { scenario: q.scenario } : {}), ...(q.answerHint ? { answerHint: q.answerHint } : {}),
      })),
      inconsistencies: inconsistencies.map(({ description, referenceIds }) => ({ description, referenceIds })),
    },
    solutions: value.solutions,
    materials: Object.fromEntries(value.references.map((r) => [r.id, r.excerpt])),
  };
}

// 仕様ごとの用語集。解説に出てくる専門用語を、1 語ずつ数文で説明する。
export function validateGlossary(value) {
  if (!value || value.format !== 'quiz-glossary' || value.version !== 1 || !slug(value.spec)
      || !Array.isArray(value.terms) || !value.terms.length || value.terms.length > 500) fail('用語集の形式・仕様 ID・用語を確認してください。');
  const words = new Set();
  const terms = value.terms.map((entry) => {
    const aliases = entry?.aliases ?? [];
    if (!entry || !text(entry.term, 100) || !Array.isArray(aliases) || aliases.length > 8 || aliases.some((alias) => !text(alias, 100))
        || !text(entry.description, 600) || entry.description.length < 40) fail(`用語集の用語・別表記・説明（40〜600文字）を確認してください（${entry?.term ?? '用語なし'}）。`);
    for (const word of [entry.term, ...aliases]) {
      if (words.has(word)) fail(`用語集に同じ用語・別表記が 2 回あります（${word}）。`);
      words.add(word);
    }
    return { term: entry.term, ...(aliases.length ? { aliases } : {}), description: entry.description };
  });
  return { spec: value.spec, terms };
}

export function validateAnswers(answers, set) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers) || Object.keys(answers).length !== set.questions.length) fail('すべての問題に回答してください。');
  const result = {};
  for (const q of set.questions) {
    const a = answers[q.id];
    const valid = q.type === 'choice' ? Number.isInteger(a) && a >= 0 && a < q.options.length
      : q.type === 'ordering' ? permutation(a, q.items) : text(a, q.type === 'implementation' ? 16000 : 8000);
    if (!valid) fail('選択肢・並び順・記述式・コードの回答を確認してください。');
    result[q.id] = a;
  }
  if (JSON.stringify(result).length > 40000) fail('回答全体が長すぎます。');
  return result;
}

export function initialResults(set, solutions, answers) {
  return set.questions.map((q) => {
    if (!isImmediate(q)) return { questionId: q.id, status: 'pending', score: null, maxScore: q.points };
    const source = solutions[q.id];
    const solution = q.implementationMode === 'reading' ? { answer: source.mobileAnswer, explanation: source.mobileExplanation } : source;
    const correct = [solution.answer, ...(q.type === 'ordering' ? solution.acceptedOrders || [] : [])].some((value) => sameAnswer(answers[q.id], value));
    return { questionId: q.id, status: 'graded', correct, score: correct ? q.points : 0, maxScore: q.points,
      answer: solution.answer, reason: solution.explanation, referenceIds: q.referenceIds };
  });
}

export function validateGrades(output, set) {
  const written = set.questions.filter(needsGrading);
  if (!output || !Array.isArray(output.grades) || output.grades.length !== written.length) fail('採点結果の件数が正しくありません。');
  return written.map((q) => {
    const found = output.grades.filter((g) => g.questionId === q.id);
    const g = found[0];
    if (found.length !== 1 || !Number.isInteger(g.score) || g.score < 0 || g.score > q.points || !text(g.reason, 6000)
        || !refsValid(g.referenceIds, new Set(set.references.map((r) => r.id)))) fail('採点結果の配点・理由・出典が正しくありません。');
    return { questionId: q.id, status: 'graded', score: g.score, maxScore: q.points, reason: g.reason, referenceIds: g.referenceIds };
  });
}
