import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alternateImportedSource, decodeImportedText, ietfDraftTextUrls, importedDocumentType, normalizeImportedUrl, parseImportedDocument, resolveIetfDraftUrl } from '../src/imported-document.js';
import { renderDocument } from '../src/render.js';

test('the archived workload draft falls back to the matching author revision', () => {
  const source = 'https://www.ietf.org/archive/id/draft-carleton-workload-authz-grant-02.txt';
  const fallback = alternateImportedSource(new URL(source));
  assert.match(fallback.url, /^https:\/\/raw\.githubusercontent\.com\/pcarleton\/draft-carleton-workload-authz-grant\/85437ecb4fdb4af1a8558aacdcd90b41c5b8048f\/.+\.md$/);
  assert.equal(alternateImportedSource(new URL(source + '#introduction')), fallback);
  assert.equal(alternateImportedSource(new URL(source.replace('-02.txt', '-03.txt'))), undefined);
  assert.equal(alternateImportedSource(new URL(source.replace('www.ietf.org', 'example.test'))), undefined);
});

test('IETF URL aliases resolve to the official text for the requested revision', async () => {
  const name = 'draft-carleton-workload-authz-grant';
  const tracker = 'https://datatracker.ietf.org';
  const archive = `https://www.ietf.org/archive/id/${name}-02.txt`;
  assert.equal(normalizeImportedUrl(`${tracker}/doc/${name}/02/#section-2`), archive);
  assert.equal(normalizeImportedUrl(`${tracker}/doc/html/${name}-02`), archive);
  assert.equal(normalizeImportedUrl(`${tracker}/doc/id/${name}-02.txt`), archive);
  assert.equal(normalizeImportedUrl(`${tracker}/doc/rfc9110/`), 'https://www.rfc-editor.org/rfc/rfc9110.txt');
  assert.equal(normalizeImportedUrl('https://example.test/document?download=1#top'), 'https://example.test/document?download=1');
  assert.deepEqual(ietfDraftTextUrls(archive), [archive, `${tracker}/doc/id/${name}-02.txt`]);

  const latest = normalizeImportedUrl(`${tracker}/doc/${name}/`);
  assert.equal(await resolveIetfDraftUrl(latest, async (url) => {
    assert.equal(url, `${tracker}/api/v1/doc/document/${name}/?format=json`);
    return Response.json({ rev: '02' });
  }), archive);
  assert.equal(await resolveIetfDraftUrl(latest, async () => new Response(null, { status: 404 })), latest);
});

test('external documents are identified using their Content-Type and URL paths', () => {
  const origin = 'https://example.test/';
  assert.equal(importedDocumentType('TEXT/PLAIN; charset=UTF-8', `${origin}download`), 'text');
  assert.equal(importedDocumentType('text/markdown; charset=utf-8', `${origin}download`), 'markdown');
  assert.equal(importedDocumentType('text/plain', `${origin}guide%2Emd?raw=1`), 'markdown');
  assert.equal(importedDocumentType('application/octet-stream', `${origin}download`, `${origin}guide.MARKDOWN`), 'markdown');
  assert.equal(importedDocumentType('', `${origin}note.TXT?download=1`), 'text');
  assert.equal(importedDocumentType('application/pdf', `${origin}download`), 'pdf');
  assert.equal(importedDocumentType('text/html; charset=utf-8', `${origin}guide.md`), null);
  assert.equal(importedDocumentType('image/png', `${origin}notes.txt`), null);
  assert.equal(importedDocumentType('application/octet-stream', `${origin}download`), null);
});

test('external text uses its BOM or declared charset and rejects unsupported data', () => {
  const source = '  日本語\r\n\r\n次の行\n';
  const bytes = new TextEncoder().encode(source);
  assert.equal(decodeImportedText(bytes.buffer, 'text/plain; charset=utf-8'), source);
  assert.equal(decodeImportedText(Uint8Array.of(0xff, 0xfe, 0x42, 0x30), 'text/plain; charset=utf-8'), 'あ');
  assert.equal(decodeImportedText(Uint8Array.of(0x82, 0xa0), 'text/plain; charset="Shift_JIS"'), 'あ');
  assert.throws(() => decodeImportedText(Uint8Array.of(0x41, 0x00, 0x42), 'text/plain'), /テキストとして/);
  const html = new TextEncoder().encode('\n<!-- landing page -->\n<!DOCTYPE HTML><title>Page</title>');
  assert.throws(() => decodeImportedText(html, 'application/octet-stream'), /直接 URL/);
});

test('plain text preserves indentation and blank lines and does not render HTML', () => {
  const source = '\r\n  先頭\r\n \t\r\n<script>内容</script>\r\n  末尾';
  const doc = parseImportedDocument(source, { title: '見出し <文字>' });
  const { html, tocHtml, title } = renderDocument(doc);
  assert.equal(title, '見出し <文字>');
  assert.equal(tocHtml, '');
  assert.equal(doc.blocks[0].text, source);
  assert.ok(html.includes('<pre class="text-prose"><span>\n  先頭\n \t\n</span></pre>'));
  assert.ok(html.includes('<pre class="text-prose"><span>&lt;script&gt;内容&lt;/script&gt;\n  末尾</span></pre>'));
  assert.match(html, /見出し &lt;文字&gt;/);
  assert.throws(() => parseImportedDocument(' \n\t'), /本文が空/);
});

test('plain text keeps IETF draft columns, diagrams and code aligned across page breaks', () => {
  const header = 'Internet-Draft                   Workload Grant                   July 2025';
  const prose = '   A long sentence ends here.  The next sentence keeps its spacing.\n   The reader can wrap this paragraph on narrow screens.';
  const diagram = '   +--------+             +--------+\n   | Client |------------>| Server |\n   +--------+             +--------+';
  const table = '   Name  Value\n   Key   Example';
  const code = '   entry = field CRLF\n         / field';
  const source = `${header}\n\n${prose}\n\n${diagram}\n\n${table}\n\n${code}\fNext page\n`;
  const { html } = renderDocument(parseImportedDocument(source));
  const fixed = [...html.matchAll(/<pre class="text-layout" tabindex="0"><span>([\s\S]*?)<\/span><\/pre>/g)];
  assert.deepEqual(fixed.map((match) => match[1]), [`${header}\n\n`, `${diagram.replace('>', '&gt;')}\n\n`, `${table}\n\n`, code]);
  assert.ok(html.includes(`<pre class="text-prose"><span>${prose}\n\n</span></pre>`));
  assert.match(html, /<div class="text-page-break" aria-hidden="true"><\/div><pre class="text-prose"><span>Next page\n<\/span><\/pre>/);
});

test('Markdown formatting, links and a nested table of contents use the reader view', () => {
  const source = [
    '# ガイド', '## 手順', '- **最初**', '- [資料](./ref.txt)', '', '```js', '  a < b', '```', '',
    '[同じ節](#手順)', '', '## 手順', '', '| 表 |', '| --- |', '| 内容 |',
  ].join('\n');
  const doc = parseImportedDocument(source, { format: 'markdown', url: 'https://example.test/docs/guide.md' });
  const { html, tocHtml } = renderDocument(doc);
  assert.equal(doc.meta.title, 'ガイド');
  assert.deepEqual(doc.toc[0].children.map((heading) => heading.id), ['md-手順', 'md-手順-1']);
  assert.match(tocHtml, /href="#md-手順-1"/);
  assert.match(html, /<li><strong>最初<\/strong><\/li>/);
  assert.match(html, /<pre class="code"><code>  a &lt; b<\/code><\/pre>/);
  assert.match(html, /href="https:\/\/example\.test\/docs\/ref\.txt"/);
  assert.match(html, /<a href="#md-手順">同じ節<\/a>/);
  assert.match(html, /<div class="tablewrap"><table>/);
});

test('Markdown treats raw tags and unsupported links as text', () => {
  const source = [
    '<script>script text</script>', '',
    '説明 <iframe src="https://example.test/"></iframe>', '',
    '[ラベル](javascript:void(0))', '',
    '![代替テキスト](data:image/png;base64,AA==)',
  ].join('\n');
  const doc = parseImportedDocument(source, { format: 'markdown' });
  const { html } = renderDocument(doc);
  assert.match(html, /&lt;script&gt;script text&lt;\/script&gt;/);
  assert.match(html, /&lt;iframe src=/);
  assert.match(html, /<p>ラベル<\/p>/);
  assert.match(html, /<p>代替テキスト<\/p>/);
  assert.doesNotMatch(html, /<script|<iframe|<img|href="javascript:/);
});
