import { Marked, Renderer } from '../vendor/marked/marked.esm.js';

const genericTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream']);
const markdownTypes = new Set(['text/markdown', 'text/x-markdown', 'application/markdown', 'application/x-markdown']);

// Datatracker が案内する著者リポジトリの -02 タグが指す原稿。
const alternateSources = new Map([
  ['https://www.ietf.org/archive/id/draft-carleton-workload-authz-grant-02.txt', {
    url: 'https://raw.githubusercontent.com/pcarleton/draft-carleton-workload-authz-grant/85437ecb4fdb4af1a8558aacdcd90b41c5b8048f/draft-carleton-workload-authz-grant.md',
    title: 'Workload Authorization Grant',
    notice: '著者が公開した第02版の Markdown 原稿を表示しています。',
  }],
]);

export function alternateImportedSource(url) {
  return alternateSources.get(url.origin + url.pathname);
}

const mediaType = (contentType) => (contentType || '').split(';', 1)[0].trim().toLowerCase();

function filenameOf(url) {
  if (!url) return '';
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop());
  } catch {
    return '';
  }
}

function formatFromFilename(name) {
  if (/\.pdf$/i.test(name)) return 'pdf';
  if (/\.(?:md|markdown|mdown|mkd)$/i.test(name)) return 'markdown';
  if (/\.(?:txt|text)$/i.test(name)) return 'text';
  return null;
}

export function importedDocumentType(contentType, ...urls) {
  const type = mediaType(contentType);
  if (type === 'application/pdf' || type === 'application/x-pdf') return 'pdf';
  if (markdownTypes.has(type)) return 'markdown';
  const pathFormat = urls.map((url) => formatFromFilename(filenameOf(url))).find(Boolean);
  if (type === 'text/plain') return pathFormat === 'markdown' ? 'markdown' : 'text';
  return genericTypes.has(type) ? pathFormat || null : null;
}

export function decodeImportedText(bytes, contentType) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const charset = /;\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s;]+))/i.exec(contentType || '');
  let encoding = charset?.[1] || charset?.[2] || charset?.[3] || 'utf-8';
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) encoding = 'utf-8';
  else if (data[0] === 0xff && data[1] === 0xfe) encoding = 'utf-16le';
  else if (data[0] === 0xfe && data[1] === 0xff) encoding = 'utf-16be';

  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(data);
  } catch {
    throw new Error('テキストの文字コードを判別できませんでした。');
  }
  if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(text)) {
    throw new Error('テキストとして読み込めないデータが含まれています。');
  }
  if (genericTypes.has(mediaType(contentType)) && /^\s*(?:<!--(?:(?!-->)[\s\S])*-->\s*)*<(?:!doctype\s+html|html|head|body)(?=[\s/>])/i.test(text)) {
    throw new Error('テキストや Markdown には、ファイルの直接 URL を指定してください。');
  }
  return text;
}

const htmlChars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => htmlChars[char]);
const escapeMarkdownText = (value) => value.replace(/[<>"']|&(?!(?:#\d+|#x[\da-f]+|\w+);)/gi, (char) => htmlChars[char]);

function headingSlug(text) {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s+/g, '-') || 'section';
}

function markdownLink(href, sourceUrl) {
  try {
    if (href.startsWith('#')) return href === '#' ? href : `#md-${headingSlug(decodeURIComponent(href.slice(1)))}`;
    const url = new URL(href, sourceUrl || undefined);
    if (['http:', 'https:', 'mailto:'].includes(url.protocol)) return url.href;
  } catch {
    // 貼り付けた文書の相対 URL や無効な URL は、リンクにせずラベルを表示する。
  }
  return '';
}

function renderMarkdown(text, sourceUrl) {
  const toc = [];
  const parents = [];
  const ids = new Set();
  const suffixes = new Map();
  const markdown = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        const label = this.parser.parseInline(tokens, this.parser.textRenderer);
        const base = `md-${headingSlug(label)}`;
        let suffix = suffixes.get(base) || 0;
        let id = suffix ? `${base}-${suffix}` : base;
        while (ids.has(id)) id = `${base}-${++suffix}`;
        ids.add(id);
        suffixes.set(base, suffix + 1);
        while (parents.length && parents.at(-1).level >= depth) parents.pop();
        const node = { id, text: label, level: depth, children: [] };
        (parents.at(-1)?.children || toc).push(node);
        parents.push(node);
        const level = Math.min(depth + 1, 6);
        return `<h${level} id="${escapeHtml(id)}" class="sec">${this.parser.parseInline(tokens)}</h${level}>\n`;
      },
      html({ text, block }) {
        return block ? `<pre class="code">${escapeHtml(text)}</pre>\n` : escapeHtml(text);
      },
      text(token) {
        return token.tokens ? this.parser.parseInline(token.tokens) : escapeMarkdownText(token.text);
      },
      link({ href, title, tokens }) {
        const label = this.parser.parseInline(tokens);
        const url = markdownLink(href, sourceUrl);
        if (!url) return label;
        const attrs = url.startsWith('#') ? '' : ' target="_blank" rel="noopener"';
        return `<a href="${escapeHtml(url)}"${title ? ` title="${escapeHtml(title)}"` : ''}${attrs}>${label}</a>`;
      },
      image({ href, title, tokens }) {
        const label = this.parser.parseInline(tokens, this.parser.textRenderer);
        const url = markdownLink(href, sourceUrl);
        if (!/^https?:/.test(url)) return escapeHtml(label);
        return `<img class="markdown-image" src="${escapeHtml(url)}" alt="${escapeHtml(label)}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy" referrerpolicy="no-referrer">`;
      },
      code({ text }) {
        return `<pre class="code"><code>${escapeHtml(text)}</code></pre>\n`;
      },
      table(token) {
        return `<div class="tablewrap">${Renderer.prototype.table.call(this, token)}</div>\n`;
      },
    },
  });
  const html = markdown.parse(text);
  return { html, toc, ids: [...ids] };
}

export function parseImportedDocument(text, { format = 'text', title = '', url } = {}) {
  if (!text.trim()) throw new Error('本文が空です。');
  const markdown = format === 'markdown' ? renderMarkdown(text, url) : null;
  return {
    meta: {
      kind: format,
      title: title.trim() || markdown?.toc[0]?.text || filenameOf(url) || (markdown ? 'Markdown' : 'テキスト'),
    },
    blocks: markdown ? [{ type: 'imported-markdown', html: markdown.html }] : [{ type: 'imported-text', text }],
    toc: markdown?.toc || [],
    ids: markdown?.ids || [],
    refTags: [],
    headerLines: [],
  };
}
