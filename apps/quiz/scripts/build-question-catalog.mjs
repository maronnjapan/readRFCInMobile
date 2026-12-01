import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { validateSet, validateGlossary } from '../worker/contracts.js';
import { questionSetId } from '../shared/question-revisions.js';

// GitHub にコミットした問題を Worker の非公開バンドルに含める。dist には出力しない。
export async function buildQuestionCatalog({ app = new URL('../', import.meta.url) } = {}) {
  const repositoryRoot = new URL('../../', app);
  const config = JSON.parse(await readFile(new URL('wrangler.jsonc', app), 'utf8'));
  const entries = [];
  for (const file of (await readdir(new URL('questions/', app), { recursive: true })).sort()) {
    if (!/^(spec|pr)\/.+\.json$/.test(file)) continue;
    const artifact = JSON.parse(await readFile(new URL(`questions/${file}`, app), 'utf8'));
    if (artifact.status !== 'published') continue;
    validateSet(artifact, { published: true });
    if ((file.startsWith('pr/')) !== Boolean(artifact.pullRequest)) throw new Error(`問題ファイルの配置と PR の情報が一致しません: ${file}`);
    const path = `apps/quiz/questions/${file}`;
    const commit = execFileSync('git', ['log', '-1', '--format=%H', '--', path], { cwd: repositoryRoot, encoding: 'utf8' }).trim();
    if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error(`公開前に問題ファイルをコミットしてください: ${path}`);
    const revision = { repository: process.env.QUESTION_REPOSITORY || config.vars.QUESTION_REPOSITORY, commit, path };
    entries.push({ id: await questionSetId(revision), revision, artifact });
  }
  await mkdir(new URL('.wrangler/', app), { recursive: true });
  await writeFile(new URL('.wrangler/question-catalog.json', app), JSON.stringify(entries));
  await writeFile(new URL('.wrangler/glossary-catalog.json', app), JSON.stringify(await buildGlossaryCatalog({ app })));
  return entries;
}

// 仕様ごとの用語集も Worker に含める。ファイル名は <仕様 ID>.json。
export async function buildGlossaryCatalog({ app = new URL('../', import.meta.url) } = {}) {
  const glossaries = {};
  for (const file of (await readdir(new URL('glossaries/', app)).catch(() => [])).sort()) {
    if (!file.endsWith('.json')) continue;
    const glossary = validateGlossary(JSON.parse(await readFile(new URL(`glossaries/${file}`, app), 'utf8')));
    if (file !== `${glossary.spec}.json`) throw new Error(`用語集のファイル名と仕様 ID が一致しません: ${file}`);
    glossaries[glossary.spec] = glossary.terms;
  }
  return glossaries;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await buildQuestionCatalog();
