import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadText, loadTextIndex, parseTextIssue, reindexTexts, storeTexts } from '../scripts/lib/text-store.mjs';

const draft = 'draft-carleton-workload-authz-grant-02';
const archive = `https://www.ietf.org/archive/id/${draft}.txt`;
const mirror = `https://datatracker.ietf.org/doc/id/${draft}.txt`;
const attachment = 'https://github.com/user-attachments/files/123/Notes.md.txt';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'text-store-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const response = (body, contentType = 'text/plain') => new Response(body, { headers: { 'Content-Type': contentType } });

test('text Issue commands understand direct and long URLs, IETF aliases and attachments', () => {
  const fromPage = `https://datatracker.ietf.org/doc/${draft}/#section-1`;
  assert.deepEqual(parseTextIssue(`save text ${fromPage}`), { action: 'save', targets: [archive] });

  const longUrl = `https://example.com/sample.txt?version=${'v'.repeat(256)}.`;
  assert.deepEqual(parseTextIssue('save text', `説明文\n\n${longUrl}\n`), { action: 'save', targets: [longUrl] });
  assert.deepEqual(parseTextIssue('save text', `[Notes.md.txt](${attachment})`), { action: 'save', targets: [attachment] });
  assert.deepEqual(parseTextIssue('save text', '添付し忘れ'), { action: 'save', targets: [] });
  assert.deepEqual(parseTextIssue('save pdf https://example.com/example.pdf'), { action: 'none', targets: [] });
});

test('the text store saves official Internet-Draft bytes via Datatracker and pins the retrieved revision', async (t) => {
  const dir = tempDir(t);
  const unversioned = 'https://www.ietf.org/id/draft-carleton-workload-authz-grant.txt';
  const bytes = Buffer.from(`Internet-Draft\r\n\r\n                Workload Authorization Grant\r\n                ${draft}\r\n\r\n     A       B\r\n     |------>|\r\n\f\r\n`);
  const requests = [];
  const fetcher = async (url) => {
    requests.push(url);
    if (url.includes('/api/v1/doc/document/')) return Response.json({ rev: '02' });
    if (url === archive) return response('<!doctype html>');
    if (url === mirror) return response(bytes);
    throw new Error(`Unexpected request ${url}`);
  };
  const result = await storeTexts([unversioned], { dir, fetcher });
  assert.deepEqual(result.failed, []);
  const [entry] = result.saved;
  assert.equal(entry.url, unversioned);
  assert.equal(entry.sourceUrl, mirror);
  assert.equal(entry.format, 'text');
  assert.equal(entry.sha256, sha256(bytes));
  assert.deepEqual(readFileSync(join(dir, entry.file)), bytes);
  assert.deepEqual(requests.slice(1), [archive, mirror]);
  assert.deepEqual(reindexTexts({ dir }), [entry]);
  assert.deepEqual((await storeTexts([unversioned], { dir, fetcher })).skipped, [entry]);
  assert.equal(requests.length, 3);
});

test('the author manuscript is used as Markdown when the official text endpoints fail', async (t) => {
  const dir = tempDir(t);
  const bytes = Buffer.from('# Workload Authorization Grant\n\n| Key | Value |\n| - | - |\n| A | B |\n');
  const fetcher = async (url) => url === archive || url === mirror ? new Response(null, { status: 404 }) : response(bytes);
  const { saved, failed } = await storeTexts([archive], { dir, fetcher });
  assert.deepEqual(failed, []);
  assert.equal(saved[0].format, 'markdown');
  assert.equal(saved[0].url, archive);
  assert.match(saved[0].sourceUrl, /^https:\/\/raw\.githubusercontent\.com\//);
  assert.ok(saved[0].sourceNotice);
  assert.equal(saved[0].title, 'Workload Authorization Grant');
  assert.deepEqual(readFileSync(join(dir, saved[0].file)), bytes);
});

test('attachments and manually added documents retain their format, hash and original encoding', async (t) => {
  const dir = tempDir(t);
  const attached = Buffer.from('# 添付したメモ\n\n- 項目\n');
  const legacy = Buffer.from([0x82, 0xa0, 0x0d, 0x0a]);
  const legacyUrl = 'https://example.com/legacy.txt';
  const fetcher = async (url) => url === attachment ? response(attached, 'application/octet-stream') : response(legacy, 'text/plain; charset=shift_jis');
  const { saved, failed } = await storeTexts([attachment, legacyUrl], { dir, fetcher });
  assert.deepEqual(failed, []);
  assert.deepEqual(saved[0], { file: 'Notes.md', title: '添付したメモ', url: '', sha256: sha256(attached), format: 'markdown' });
  assert.equal(saved[1].contentType, 'text/plain; charset=shift_jis');
  assert.deepEqual(readFileSync(join(dir, saved[1].file)), legacy);
  writeFileSync(join(dir, 'Manual.md'), '# Manual document\n\nA paragraph.\n');
  assert.deepEqual(reindexTexts({ dir }).map((entry) => [entry.file, entry.title]), [
    ['Manual.md', 'Manual document'], ['legacy.txt', saved[1].title], ['Notes.md', '添付したメモ'],
  ]);
  rmSync(join(dir, 'Notes.md'));
  reindexTexts({ dir });
  assert.deepEqual(loadTextIndex(dir).map((entry) => entry.file), ['Manual.md', 'legacy.txt']);
});

test('HTML responses and oversized downloads are refused', async (t) => {
  const dir = tempDir(t);
  const url = 'https://example.com/document.txt';
  const result = await storeTexts([url], { dir, fetcher: async () => response('<html>Not a document</html>', 'text/html') });
  assert.deepEqual(result.saved, []);
  assert.match(result.failed[0].error, /直接 URL/);
  assert.deepEqual(loadTextIndex(dir), []);
  await assert.rejects(downloadText(url, { maxBytes: 6, fetcher: async () => response('too long') }), /上限/);
});
