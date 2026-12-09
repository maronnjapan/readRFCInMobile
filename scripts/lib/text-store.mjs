import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { alternateImportedSource, decodeImportedText, ietfDraftTextUrls, importedDocumentType, IMPORTED_TEXT_MAX_BYTES, normalizeImportedUrl, parseImportedDocument, resolveIetfDraftUrl } from '../../src/imported-document.js';
import { isAttachmentUrl } from './pdf-store.mjs';
import { repoRoot, USER_AGENT } from './rfc-store.mjs';

export const defaultTextDir = join(repoRoot, 'texts');

const noop = () => {};
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');
const isTextFormat = (format) => format === 'text' || format === 'markdown';
const formatOfFile = (file) => importedDocumentType('', pathToFileURL(file).href);
const maxSizeError = (limit) => new Error(`文書のサイズが上限 ${limit / 1024 / 1024} MiB を超えています。`);

function fileName(name, format) {
  const stem = String(name || '')
    .normalize('NFC')
    .replace(/\.(?:txt|text|md|markdown|mdown|mkd)$/i, '')
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+/, '');
  const base = [...stem].slice(0, 55).join('').replace(/[-.]+$/, '') || 'document';
  return `${base}.${format === 'markdown' ? 'md' : 'txt'}`;
}

function nameFromUrl(url) {
  const parsed = new URL(url);
  const name = parsed.pathname.split('/').filter(Boolean).at(-1) || parsed.hostname;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

export function loadTextIndex(dir = defaultTextDir) {
  try {
    const entries = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    return Array.isArray(entries) ? entries.filter((entry) => (
      typeof entry?.file === 'string' && basename(entry.file) === entry.file && !entry.file.includes('\\') && isTextFormat(formatOfFile(entry.file))
    )) : [];
  } catch {
    return [];
  }
}

function writeTextIndex(dir, entries) {
  const temporary = join(dir, `.index-${randomUUID()}.json`);
  try {
    writeFileSync(temporary, `${JSON.stringify(entries, null, 2)}\n`);
    renameSync(temporary, join(dir, 'index.json'));
  } finally {
    rmSync(temporary, { force: true });
  }
}

function describeText(bytes, { format, contentType = '', url = '', sourceUrl = '', title = '', name = '' }) {
  if (!isTextFormat(format) || Buffer.from(bytes.subarray(0, 5)).toString('ascii') === '%PDF-') {
    throw new Error('テキストまたは Markdown の直接 URL を指定してください。');
  }
  if (bytes.length > IMPORTED_TEXT_MAX_BYTES) throw maxSizeError(IMPORTED_TEXT_MAX_BYTES);
  const text = decodeImportedText(bytes, contentType);
  const sample = text.slice(0, 64 * 1024);
  // 題名と先頭の見出しだけを使うため、長い本文全体を Markdown に変換しない。
  return parseImportedDocument(sample.trim() ? sample : text.trimStart().slice(0, 64 * 1024), {
    format, title, url: sourceUrl || url || pathToFileURL(name || 'document').href,
  }).meta.title.replace(/\s+/g, ' ').trim().slice(0, 160);
}

async function downloadFrom(url, { maxBytes, timeout, fetcher }) {
  const response = await fetcher(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain,text/markdown,application/octet-stream;q=0.8,*/*;q=0.5' },
    signal: AbortSignal.timeout(timeout),
  });
  const contentType = response.headers.get('Content-Type') || '';
  const finalUrl = response.url || url;
  const format = importedDocumentType(contentType, finalUrl, url);
  if (!response.ok || !isTextFormat(format)) {
    await response.body?.cancel();
    throw new Error(!response.ok ? `HTTP ${response.status}` : 'テキストまたは Markdown の直接 URL を指定してください。');
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body ?? []) {
    total += chunk.length;
    if (total > maxBytes) throw maxSizeError(maxBytes);
    chunks.push(chunk);
  }
  return { bytes: Buffer.concat(chunks), contentType, finalUrl, format };
}

export async function downloadText(url, { maxBytes = IMPORTED_TEXT_MAX_BYTES, timeout = 60_000, fetcher = fetch } = {}) {
  const resolved = await resolveIetfDraftUrl(url, fetcher);
  const official = ietfDraftTextUrls(resolved);
  const alternate = alternateImportedSource(new URL(resolved));
  const sources = (official.length ? official : [resolved]).map((url) => ({ url }));
  if (alternate) sources.push(alternate);
  const errors = [];
  for (const source of sources) {
    try {
      const result = await downloadFrom(source.url, { maxBytes, timeout, fetcher });
      if (official.includes(source.url)) {
        // .txt の URL でも案内ページが返ることがあるため、本文を確認してから保存する。
        const declared = result.contentType.replace(/^[^;]*/, 'application/octet-stream');
        if (!decodeImportedText(result.bytes, declared).trim()) throw new Error('本文が空です。');
      }
      return { ...result, title: source.title, sourceNotice: source.notice };
    } catch (error) {
      errors.push(error.cause?.message || error.message);
    }
  }
  throw new Error([...new Set(errors)].join(' / '));
}

export function addText(bytes, { dir = defaultTextDir, format, name, contentType = '', url = '', sourceUrl = '', sourceNotice = '', title, log = noop } = {}) {
  bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  format ??= formatOfFile(name || 'document.txt');
  const label = describeText(bytes, { format, contentType, name, url, sourceUrl, title });
  const sha256 = sha256Of(bytes);
  const index = loadTextIndex(dir);
  const same = index.find((entry) => entry.sha256 === sha256 && entry.format === format && (!url || !entry.url || entry.url === url) && existsSync(join(dir, entry.file)));
  if (same && (!url || same.url)) return { status: 'skipped', entry: same };

  mkdirSync(dir, { recursive: true });
  const file = same?.file || availableFile(dir, name, format, sha256);
  const entry = { file, title: label, url, sha256, format };
  if (sourceUrl && sourceUrl !== url) entry.sourceUrl = sourceUrl;
  if (sourceNotice) entry.sourceNotice = sourceNotice;
  if (contentType && !/^(?:application|binary)\/octet-stream$/i.test(contentType.trim())) entry.contentType = contentType;

  const path = join(dir, file);
  if (!same) writeFileSync(path, bytes, { flag: 'wx' });
  try {
    writeTextIndex(dir, [entry, ...index.filter((item) => item.file !== file)]);
  } catch (error) {
    if (!same) rmSync(path, { force: true });
    throw error;
  }
  log(`  -> ${path}`);
  return { status: same ? 'linked' : 'saved', entry };
}

function availableFile(dir, name, format, sha256) {
  const file = fileName(name, format);
  if (!existsSync(join(dir, file))) return file;
  const extension = format === 'markdown' ? '.md' : '.txt';
  const stem = `${file.slice(0, -extension.length)}-${sha256.slice(0, 12)}`;
  let candidate = `${stem}${extension}`;
  let sequence = 1;
  while (existsSync(join(dir, candidate))) candidate = `${stem}-${++sequence}${extension}`;
  return candidate;
}

export async function storeTexts(targets, { dir = defaultTextDir, log = noop, fetcher } = {}) {
  const result = { saved: [], linked: [], skipped: [], failed: [] };
  for (const target of targets) {
    const url = normalizeImportedUrl(target);
    if (!url) {
      result.failed.push({ target, error: 'HTTP または HTTPS の URL を指定してください。' });
      continue;
    }
    const attachment = isAttachmentUrl(url);
    const known = !attachment && loadTextIndex(dir).find((entry) => entry.url === url && existsSync(join(dir, entry.file)));
    if (known) {
      result.skipped.push(known);
      continue;
    }
    try {
      log(`${url} を取得中…`);
      const { bytes, finalUrl, ...metadata } = await downloadText(url, { fetcher });
      const source = new URL(finalUrl);
      // リダイレクト後の URL は Markdown の相対リンクの解決に使う。署名付きのクエリーは保存しない。
      if (finalUrl !== url) source.search = '';
      source.hash = '';
      let name = nameFromUrl(url);
      if (attachment && /\.(?:md|markdown|mdown|mkd)\.txt$/i.test(name)) {
        name = name.slice(0, -4);
        metadata.format = 'markdown';
      }
      const { status, entry } = addText(bytes, {
        dir, log, ...metadata, name, url: attachment ? '' : url, sourceUrl: attachment ? '' : source.href,
      });
      result[status].push(entry);
    } catch (error) {
      const message = error.cause?.message || error.message;
      log(`  x ${url}: ${message}`);
      result.failed.push({ target: url, error: message });
    }
  }
  return result;
}

export function reindexTexts({ dir = defaultTextDir, log = noop } = {}) {
  mkdirSync(dir, { recursive: true });
  const existing = loadTextIndex(dir);
  const stored = new Map(existing.map((entry) => [entry.file, entry]));
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isTextFormat(formatOfFile(entry.name)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const current = new Map();
  for (const { name: file } of files) {
    const previous = stored.get(file);
    try {
      const path = join(dir, file);
      if (statSync(path).size > IMPORTED_TEXT_MAX_BYTES) throw maxSizeError(IMPORTED_TEXT_MAX_BYTES);
      const bytes = readFileSync(path);
      const sha256 = sha256Of(bytes);
      if (previous?.sha256 === sha256) {
        current.set(file, previous);
        continue;
      }
      const format = previous?.format || formatOfFile(file);
      const title = describeText(bytes, { ...previous, format, name: file });
      current.set(file, { ...previous, file, title, url: previous?.url || '', sha256, format });
    } catch (error) {
      log(`  ! ${file}: ${error.message}`);
    }
  }
  const entries = [...current.values()].filter((entry) => !stored.has(entry.file));
  entries.push(...existing.map((entry) => current.get(entry.file)).filter(Boolean));
  writeTextIndex(dir, entries);
  return entries;
}

export function parseTextIssue(title, body = '') {
  const match = /^save\s+text(?:\s+(.*))?$/i.exec(String(title || '').trim());
  if (!match) return { action: 'none', targets: [] };
  const fromTitle = normalizeImportedUrl((match[1] || '').replace(/^([<`])|[>`]$/g, ''));
  const bodyLines = String(body).split(/\r?\n/).map((line) => line.trim());
  const attachments = (String(body).match(/https:\/\/github\.com\/[^\s<>"`\]]+/g) || [])
    .map((url) => url.replace(/\)+$/, ''))
    .filter(isAttachmentUrl);
  const source = fromTitle || (!attachments.length && bodyLines.map((line) => normalizeImportedUrl(line.replace(/^<|>$/g, ''))).find(Boolean));
  return { action: 'save', targets: [...new Set([source, ...attachments].filter(Boolean))] };
}
