import { QUESTION_CATEGORIES, ANSWER_TYPES, categoryOf, isImmediate } from '../../shared/quiz-types.js';
import { glossaryMatches, glossaryEntries } from '../../shared/glossary.js';
import { OrderingEditor } from './ordering.jsx';
import { Implementation } from './implementation.jsx';

export const correct = (result) => result.correct ?? result.score === result.maxScore;

export function References({ set, ids }) {
  return <details><summary>出典を確認</summary>{ids.map((id) => {
    const ref = set.references.find((item) => item.id === id);
    if (!ref) return null;
    const rfc = ref.kind === 'spec' && /^rfcs\/rfc(\d{1,5})\.txt$/.exec(ref.path);
    const href = rfc
      ? `/?rfc=${Number(rfc[1])}#L${ref.startLine}-L${ref.endLine}`
      : ref.kind === 'pull_request'
      ? `https://github.com/${set.revision.repository}/blob/${set.revision.commit}/${set.revision.path.split('/').map(encodeURIComponent).join('/')}`
      : ref.kind === 'diff' && set.pullRequest
      ? `https://github.com/${ref.repository}/compare/${set.pullRequest.baseSha}...${set.pullRequest.headSha}`
      : `https://github.com/${ref.repository}/blob/${ref.commit}/${ref.path.split('/').map(encodeURIComponent).join('/')}#L${ref.startLine}-L${ref.endLine}`;
    return <p><a href={href} target="_blank" rel="noopener">{rfc ? `RFC ${Number(rfc[1])} の該当箇所` : ref.kind === 'pull_request' ? '作問時の PR 本文・レビューの保存資料' : `${ref.path}:${ref.startLine}–${ref.endLine}`}</a><span> — {ref.reason}</span></p>;
  })}</details>;
}

// 解説の中で、用語集に説明がある語を、下の用語集のその語へのリンクにする。
// scope は、同じページに解説が 2 つ（採点結果と回答例）並ぶときに行き先を分ける。
function Explained({ text, glossary, scope }) {
  if (!glossary) return text;
  return glossaryMatches(text, glossary).segments.map((segment) => segment.index < 0 ? segment.text
    : <a class="quiz-term-ref" href={`#${scope}-${segment.index}`}>{segment.text}</a>);
}

// 専門用語の説明は解説に挟まず、ここにまとめて表示する。
export function GlossaryTerms({ entries, glossary = entries, scope = 'term' }) {
  return <dl class="quiz-glossary-terms">{entries.map((entry) => <>
    <dt id={`${scope}-${glossary.indexOf(entry)}`} tabindex="-1">{entry.term}{entry.aliases ? `（${entry.aliases.join('、')}）` : ''}</dt><dd>{entry.description}</dd>
  </>)}</dl>;
}
function Glossary({ texts, glossary, spec, scope }) {
  const entries = glossaryEntries(texts, glossary || []);
  if (!entries.length) return null;
  return <details class="quiz-glossary"><summary>用語集（{entries.length}語）</summary>
    <GlossaryTerms entries={entries} glossary={glossary} scope={scope} />
    <p><a href={`/quiz?glossary=${encodeURIComponent(spec)}`}>この仕様の用語集をすべて見る</a></p>
  </details>;
}
const questionTexts = (q) => [q.term, q.prompt, ...(q.options || []), ...(q.items || []).map((item) => item.text)];

function Feedback({ data, question, result, glossary }) {
  if (!result) return null;
  if (result.status !== 'graded') return <div class="quiz-feedback" tabindex="-1"><p>{data.status === 'grading_failed' ? '採点を完了できませんでした。回答は保存済みです。' : !data.completed ? 'この問題の回答を保存しました。回答例・採点基準を確認して、次の問題へ進めます。' : '回答は保存済みです。回答例・採点基準を確認できます。'}</p></div>;
  const outcome = isImmediate(question) ? correct(result) ? '正解 · ' : question.type === 'choice' ? `不正解（正解: ${String.fromCharCode(65 + result.answer)}）· ` : '不正解 · ' : '';
  return <div class="quiz-feedback" tabindex="-1">
    <strong>{outcome}{result.score} / {result.maxScore}点</strong><p><Explained text={result.reason} glossary={glossary} scope="feedback-term" /></p>
    {question.type === 'ordering' && !correct(result) && <><p>正しい順序の例</p><ol>{result.answer.map((id) => <li>{question.items.find((item) => item.id === id).text}</li>)}</ol></>}
    <Glossary texts={[result.reason, ...questionTexts(question)]} glossary={glossary} spec={data.set.spec?.id} scope="feedback-term" />
  </div>;
}

function Solution({ data, question, solution, glossary }) {
  if (!solution) return null;
  return <details class="quiz-solution"><summary>回答例・採点基準を確認</summary>
    {question.type === 'implementation' && <>
      <h3>回答例（参考実装）</h3>
      <pre class="quiz-code-preview" data-code-preview data-language={question.implementation.language} tabindex="0" role="region" aria-label="回答例のコード"><code>{solution.referenceCode}</code></pre>
    </>}
    <h3>{question.type === 'written' ? '回答例・解説' : '解説'}</h3>
    <p><Explained text={solution.explanation} glossary={glossary} scope="solution-term" /></p>
    <Glossary texts={[solution.explanation, ...questionTexts(question)]} glossary={glossary} spec={data.set.spec?.id} scope="solution-term" />
    <h3>採点基準</h3>
    <ul>{solution.rubric.map((item) => <li><strong>{item.points}点</strong>：{item.criterion}</li>)}</ul>
  </details>;
}

export function Question({ data, question: q, glossary }) {
  const saved = Object.hasOwn(data.answers || {}, q.id);
  const result = data.results?.find((item) => item.questionId === q.id);
  const solution = saved ? data.solutions?.[q.id] : null;
  const number = data.set.questions.findIndex((item) => item.id === q.id) + 1;
  return <fieldset disabled={saved}>
    <legend>問題 {number} · {QUESTION_CATEGORIES[categoryOf(q)]} · {q.implementationMode === 'reading' ? 'コード読解・選択式' : ANSWER_TYPES[q.type]} · {q.points}点</legend>
    {q.term && <p class="quiz-term">{q.term}</p>}
    {q.scenario && <p class="quiz-scenario">{q.scenario}</p>}
    <p class="quiz-question" tabindex="-1">{q.prompt}</p>
    {q.implementation && <Implementation data={data} question={q} saved={saved} />}
    {q.type === 'choice' && q.options.map((option, index) => <label class={`quiz-choice${q.implementation ? ' quiz-code-choice' : ''}${result?.answer === index ? ' is-correct' : ''}`}>
      <input type="radio" name={q.id} value={index} required checked={data.answers?.[q.id] === index} />
      {q.implementation ? <span class="quiz-code-option"><span>{String.fromCharCode(65 + index)}.</span>
        <span class="quiz-code-preview" data-code-preview data-language={q.implementation.language} tabindex="0" role="region" aria-label={`選択肢 ${String.fromCharCode(65 + index)} のコード`}><code>{option}</code></span>
      </span> : <span>{String.fromCharCode(65 + index)}. {option}</span>}
    </label>)}
    {q.type === 'ordering' && <div id="ordering-editor"><OrderingEditor question={q} answer={data.answers?.[q.id]} seed={`${data.id}:${q.id}`} /></div>}
    {q.type === 'written' && <>
      {q.answerHint && <p class="help" id={`hint-${q.id}`}>{q.answerHint}</p>}
      <label for={`answer-${q.id}`}>あなたの回答</label>
      <textarea id={`answer-${q.id}`} name={q.id} rows="5" maxlength="8000" required aria-describedby={q.answerHint ? `hint-${q.id}` : undefined}>{data.answers?.[q.id] || ''}</textarea>
    </>}
    <Feedback data={data} question={q} result={result} glossary={glossary} />
    <Solution data={data} question={q} solution={solution} glossary={glossary} />
    <References set={data.set} ids={[...new Set([...q.referenceIds, ...(result?.referenceIds || []), ...(solution?.rubric.flatMap((item) => item.referenceIds) || [])])]} />
  </fieldset>;
}
