import { parseRfc } from './rfc-parser.js';
import { renderDocument, renderInline } from './render.js';
import { sourceTargetIndex } from './source-location.js';
import { normalizePdfInput, openPdf, createRegionRenderer, completePdfMeta, sha256Hex, pdfStore, fileKey, findStoredPdf, storedPdfKey, storedPdfPath } from './pdf-reader.js';
import { parseTranslation, applyTranslation, makeTemplate, stringifyTranslation, rfcTranslationPath, pdfTranslationPath, textTranslationPath } from './translation.js';
import { alternateImportedSource, decodeImportedText, ietfDraftTextUrls, importedDocumentType, IMPORTED_TEXT_MAX_BYTES, normalizeImportedUrl, parseImportedDocument, parseStructuredText, resolveIetfDraftUrl, storedTextKey } from './imported-document.js';
import { deleteTextDocument, getTextDocument, listTextDocuments, saveTextDocument } from './text-storage.js';

const SETTINGS_KEY = 'rfcreader:settings';
const RECENT_KEY = 'rfcreader:recent';
const POS_PREFIX = 'rfcreader:pos:';
const STRUCTURED_POS_SUFFIX = ':structured';
const MAX_RECENT = 20;

// ---------- GitHub への保存 (Issue 経由) ----------
// <meta name="github-repo"> か、github.io の URL から owner/repo を決める。
function detectRepo() {
  const meta = (document.querySelector('meta[name="github-repo"]')?.content || '').trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(meta)) return meta;
  const m = /^([\w-]+)\.github\.io$/i.exec(location.hostname);
  if (!m) return '';
  const seg = location.pathname.split('/').filter(Boolean)[0];
  return seg ? `${m[1]}/${seg}` : '';
}
const REPO = detectRepo();
function issueUrl(title, body) {
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}
function saveIssueUrl(n) {
  return issueUrl(
    `save rfc ${n}`,
    `このまま「Submit new issue」を押すと、GitHub Actions が RFC ${n} の本文を rfc-editor.org から取得して \`rfcs/rfc${n}.txt\` に保存し、サイトを再デプロイします。完了するとこの Issue は自動で閉じられます。`,
  );
}
const PDF_PUBLIC_NOTE = '保存した PDF は GitHub のリポジトリとサイトで公開されます。再配布してよい PDF だけを保存してください。';
const TEXT_PUBLIC_NOTE = '保存した文書は GitHub のリポジトリとサイトで公開されます。';
function saveTextIssueUrl(url) {
  if (!url) {
    return issueUrl('save text', `ダウンロードしたテキストまたは Markdown ファイルを本文に添付し、「Submit new issue」を押してください。\n\n${TEXT_PUBLIC_NOTE}\n\n`);
  }
  const title = `save text ${url}`;
  const body = `「Submit new issue」を押すと、GitHub Actions が文書を取得して \`texts/\` に保存し、サイトを再デプロイします。\n\n${TEXT_PUBLIC_NOTE}`;
  return title.length <= 250 ? issueUrl(title, body) : issueUrl('save text', `${body}\n\n${url}`);
}
function saveLinkedIssueUrl(url) {
  const rfcNumber = officialRfcNumber(url);
  if (rfcNumber) return saveIssueUrl(rfcNumber);
  if (url.startsWith('https://arxiv.org/pdf/') || importedDocumentType('', url) === 'pdf') return savePdfIssueUrl(url);
  return saveTextIssueUrl(url);
}
function savePdfIssueUrl(url) {
  const title = `save pdf ${url}`;
  // Issue のタイトルは 256 文字まで。収まらない URL は本文に書く (タイトルに URL が無ければ本文の URL を取得する)
  if (title.length <= 250) {
    return issueUrl(title, `このまま「Submit new issue」を押すと、GitHub Actions がタイトルの URL から PDF を取得して \`pdfs/\` に保存し、サイトを再デプロイします。完了するとこの Issue は自動で閉じられます。\n\n${PDF_PUBLIC_NOTE}`);
  }
  return issueUrl('save pdf', `このまま「Submit new issue」を押すと、GitHub Actions が次の URL から PDF を取得して \`pdfs/\` に保存し、サイトを再デプロイします。完了するとこの Issue は自動で閉じられます。\n\n${PDF_PUBLIC_NOTE}\n\n${url}`);
}
// 端末のファイルはブラウザから GitHub に送れないので、Issue の本文に添付してもらう
function savePdfFileIssueUrl(name) {
  return issueUrl(
    'save pdf',
    `この下に PDF ファイル「${name}」を添付してから「Submit new issue」を押してください (入力欄へのドラッグ＆ドロップ、貼り付け、または添付のボタンから選べます)。GitHub Actions が添付した PDF を \`pdfs/\` に保存し、サイトを再デプロイします。完了するとこの Issue は自動で閉じられます。\n\n${PDF_PUBLIC_NOTE}\n\n`,
  );
}
function openInNewTab(url) {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const $ = (sel) => document.querySelector(sel);
const els = {
  home: $('#home'),
  doc: $('#doc'),
  status: $('#status'),
  topbar: $('.topbar'),
  barTitle: $('#bar-title'),
  btnHome: $('#btn-home'),
  btnLang: $('#btn-lang'),
  btnToc: $('#btn-toc'),
  btnSettings: $('#btn-settings'),
  progress: $('#progress'),
  fab: $('#fab-top'),
  tocDrawer: $('#toc-drawer'),
  tocBody: $('#toc-body'),
  settingsDrawer: $('#settings-drawer'),
  form: $('#rfc-form'),
  input: $('#rfc-input'),
  recentWrap: $('#home-recent'),
  recentList: $('#recent-list'),
  storedWrap: $('#home-stored'),
  storedList: $('#stored-list'),
  fsOut: $('#fs-out'),
  sourceInput: $('#source-input'),
  urlForm: $('#url-form'),
  urlInput: $('#url-input'),
  urlSaveGithub: $('#url-save-github'),
  pdfFile: $('#pdf-file'),
  pastePanel: $('#paste-panel'),
  pasteForm: $('#paste-form'),
  pasteTitle: $('#paste-title'),
  pasteFormat: $('#paste-format'),
  pasteBody: $('#paste-body'),
  pasteStatus: $('#paste-status'),
  pasteGithub: $('#paste-github'),
  pasteGithubIssue: $('#paste-github-issue'),
  downloadPaste: $('#download-paste'),
  savedTextWrap: $('#home-saved-text'),
  savedTextList: $('#saved-text-list'),
};

// ---------- 設定 ----------
// lang: 日本語訳がある文書を開いたときの表示 (orig: 原文 / ja: 日本語訳)。閲覧画面で切り替えると、最後に選んだほうになる
const defaults = { fs: 17, theme: 'system', wrap: true, source: '', lang: 'orig' };
let settings = { ...defaults };
try {
  settings = { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
} catch {
  /* ignore */
}
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}
function applySettings() {
  const root = document.documentElement;
  root.style.setProperty('--fs', `${settings.fs}px`);
  if (settings.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = settings.theme;
  if (settings.wrap) root.dataset.wrap = 'on';
  else delete root.dataset.wrap;
  els.fsOut.textContent = `${settings.fs}px`;
  document.querySelectorAll('#theme-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === settings.theme)));
  document.querySelectorAll('#wrap-seg button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.wrap === 'on') === settings.wrap)));
  document.querySelectorAll('#lang-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === settings.lang)));
  els.sourceInput.value = settings.source || '';
}

$('#fs-dec').addEventListener('click', () => {
  settings.fs = Math.max(13, settings.fs - 1);
  saveSettings();
  applySettings();
});
$('#fs-inc').addEventListener('click', () => {
  settings.fs = Math.min(26, settings.fs + 1);
  saveSettings();
  applySettings();
});
$('#theme-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.theme = b.dataset.theme;
  saveSettings();
  applySettings();
});
$('#wrap-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.wrap = b.dataset.wrap === 'on';
  saveSettings();
  applySettings();
});
$('#lang-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  settings.lang = b.dataset.lang === 'ja' ? 'ja' : 'orig';
  saveSettings();
  applySettings();
  // 日本語訳のある文書を開いていれば、その場で切り替える
  if (current?.tr?.ja) setLang(settings.lang);
});
els.sourceInput.addEventListener('change', () => {
  settings.source = els.sourceInput.value.trim();
  saveSettings();
});
// 消すのはブラウザ側のキャッシュと履歴だけ。GitHub (rfcs/, pdfs/) に保存した RFC テキストと PDF は残し、引き続き表示する
$('#clear-cache').addEventListener('click', async () => {
  if (!window.confirm('ブラウザのキャッシュと最近読んだ履歴 (端末に保存した PDF を含む) を削除します。よろしいですか？')) return;
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    Object.keys(localStorage)
      .filter((k) => k === RECENT_KEY || k.startsWith(POS_PREFIX))
      .forEach((k) => localStorage.removeItem(k));
    await pdfStore.clear();
    renderRecent();
    renderStored();
    showStatus('キャッシュと履歴を削除しました。', { autoHide: true });
  } catch (e) {
    showStatus(`削除に失敗しました: ${e.message}`, { error: true });
  }
  closeDrawers();
});

// ---------- ドロワー ----------
function openDrawer(d) {
  closeDrawers();
  d.hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeDrawers() {
  [els.tocDrawer, els.settingsDrawer].forEach((d) => {
    d.hidden = true;
  });
  document.body.style.overflow = '';
}
document.querySelectorAll('.drawer [data-close]').forEach((el) => el.addEventListener('click', closeDrawers));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDrawers();
});
els.btnToc.addEventListener('click', () => openDrawer(els.tocDrawer));
els.btnToc.addEventListener('click', () => {
  // いま読んでいる節を目次の中で示す
  markCurrentHeading();
  const cur = els.tocBody.querySelector('a.current');
  if (cur) cur.scrollIntoView({ block: 'center' });
});
els.btnSettings.addEventListener('click', () => openDrawer(els.settingsDrawer));
els.tocBody.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeDrawers();
});

// ---------- 取得元 ----------
function sources(n) {
  const list = [];
  if (settings.source && settings.source.includes('{n}')) {
    list.push({ name: '設定した取得元', url: settings.source.replace(/\{n\}/g, String(n)) });
  }
  list.push({ name: 'このサイトに保存済みのテキスト (rfcs/)', url: `rfcs/rfc${n}.txt`, local: true });
  list.push({ name: 'rfc-editor.org', url: `https://www.rfc-editor.org/rfc/rfc${n}.txt` });
  list.push({ name: 'ietf.org', url: `https://www.ietf.org/rfc/rfc${n}.txt` });
  return list;
}

async function fetchRfcText(n, onProgress) {
  const errors = [];
  for (const src of sources(n)) {
    onProgress?.(src);
    try {
      // rfcs/ は保存・削除で中身が変わるので、ブラウザの HTTP キャッシュ (GitHub Pages では 10 分) に頼らずサーバーに確認する
      const res = await fetch(src.url, { headers: { Accept: 'text/plain' }, cache: src.local ? 'no-cache' : 'default' });
      if (!res.ok) {
        errors.push(`${src.name}: HTTP ${res.status}`);
        continue;
      }
      const text = await res.text();
      if (!/Request for Comments|RFC\s*:?\s*\d|Network Working Group|Internet Engineering Task Force/i.test(text.slice(0, 4000))) {
        errors.push(`${src.name}: RFC のテキストではないようです`);
        continue;
      }
      return { text, source: src };
    } catch (e) {
      errors.push(`${src.name}: ${e.message || 'ネットワークエラー (CORS の可能性)'}`);
    }
  }
  const err = new Error('どの取得元からも読み込めませんでした。');
  err.details = errors;
  throw err;
}

// rfc-editor.org のメタデータ (廃止・更新情報)。取得できなければ黙ってスキップする。
async function fetchRfcInfo(n) {
  try {
    const res = await fetch(`https://www.rfc-editor.org/rfc/rfc${n}.json`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// GitHub に置いた翻訳ファイル (rfcs/ja/rfcNNNN.json、pdfs/ja/<ID>.json、texts/ja/<ファイル名>.json)。
// 無ければ null、あるのに読めなければ { path, error } (画面にエラーを出して原文を表示する)
async function fetchTranslation(path) {
  let text;
  try {
    // 置き換えたらすぐ反映されるよう、HTTP キャッシュに頼らずサーバーに確認する。
    // ファイル名に # や ? を含むテキストでも読めるよう、パスの各部分を URL エンコードする
    const res = await fetch(encodePath(path), { cache: 'no-cache' });
    if (!res.ok) return null;
    text = await res.text();
  } catch {
    return null;
  }
  // 存在しないファイルにも HTML (トップページなど) を返すサーバーでは、翻訳なしとみなす
  if (/^\s*</.test(text)) return null;
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { path, error: `JSON の書き方に誤りがあります (${e.message})` };
  }
  try {
    return { path, data: parseTranslation(json) };
  } catch (e) {
    return { path, error: e.message };
  }
}

const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/');

// ---------- 状態表示 ----------
let statusTimer = null;
function showStatus(html, { error = false, autoHide = false, details = [], actions = '' } = {}) {
  clearTimeout(statusTimer);
  els.status.hidden = false;
  els.status.className = `status${error ? ' error' : ''}`;
  els.status.innerHTML = `${html}${details.length ? `<ul>${details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : ''}${actions ? `<div class="actions">${actions}</div>` : ''}`;
  if (autoHide) statusTimer = setTimeout(hideStatus, 2500);
}
function hideStatus() {
  els.status.hidden = true;
  els.status.innerHTML = '';
}
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const textLabel = (format) => (format === 'markdown' ? 'Markdown' : 'テキスト');

// ---------- 履歴 ----------
function loadRecent() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}
function pushRecent(entry) {
  const key = ['n', 'pdf', 'url', 'text'].find((field) => entry[field]);
  const list = loadRecent().filter((r) => r[key] !== entry[key]);
  list.unshift({ ...entry, t: Date.now() });
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  } catch {
    /* ignore */
  }
}
function renderRecent() {
  const list = loadRecent();
  els.recentWrap.hidden = !list.length;
  els.recentList.innerHTML = list
    .map((r) => {
      const when = `<span class="when">${new Date(r.t).toLocaleString('ja-JP')}</span>`;
      if (r.pdf) return `<li><a href="?pdf=${encodeURIComponent(r.pdf)}" data-pdf="${escapeHtml(r.pdf)}"><span class="num">PDF</span><span class="ttl">${escapeHtml(r.title || r.pdf)}</span>${when}</a></li>`;
      if (r.text || r.url) return textCard(r.text ? 'text' : 'url', r.text || r.url, r, when);
      return `<li><a href="?rfc=${r.n}" data-rfc="${r.n}"><span class="num">RFC ${r.n}</span><span class="ttl">${escapeHtml(r.title || '')}</span>${when}</a></li>`;
    })
    .join('');
}

function textCard(param, key, { title, format }, when = '') {
  return `<li><a href="?${param}=${encodeURIComponent(key)}" data-${param}="${escapeHtml(key)}"><span class="num">${textLabel(format)}</span><span class="ttl">${escapeHtml(title || key)}</span>${when}</a></li>`;
}

async function renderSavedText() {
  const list = await listTextDocuments().catch(() => []);
  els.savedTextWrap.hidden = !list.length;
  els.savedTextList.innerHTML = list.map((record) => textCard('text', record.id, record)).join('');
}
// GitHub に保存した RFC・PDF・テキストの一覧。
// 保存・削除した直後でも反映されるよう、HTTP キャッシュに頼らずサーバーに確認する
async function fetchIndex(path) {
  try {
    const res = await fetch(path, { cache: 'no-cache' });
    const list = res.ok ? await res.json() : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};
// 一覧の項目に日本語訳があれば印を付け、日本語訳で読む設定なら訳した題名を出す (translations.ja は訳した題名。未訳なら空文字)
const trTag = (e) => (typeof e.translations?.ja === 'string' ? '<span class="tag">日本語訳</span>' : '');
const listTitle = (e, title) => (settings.lang === 'ja' && e.translations?.ja ? e.translations.ja : title);
async function renderStored() {
  const [rfcs, pdfs, texts] = await Promise.all([fetchIndex('rfcs/index.json'), fetchIndex('pdfs/index.json'), fetchIndex('texts/index.json')]);
  const items = [
    ...rfcs.map(
      (r) =>
        `<li><a href="?rfc=${r.number}" data-rfc="${r.number}"><span class="num">RFC ${r.number}</span>${trTag(r)}<span class="ttl">${escapeHtml(listTitle(r, r.title || ''))}</span>${r.date ? `<span class="when">${escapeHtml(r.date)}</span>` : ''}</a></li>`,
    ),
    ...pdfs.map((p) => {
      const key = storedPdfKey(p);
      const sub = [p.url ? hostOf(p.url) : '', p.pages ? `${p.pages} ページ` : ''].filter(Boolean).join(' ・ ');
      return `<li><a href="?pdf=${encodeURIComponent(key)}" data-pdf="${escapeHtml(key)}"><span class="num">PDF</span>${trTag(p)}<span class="ttl">${escapeHtml(listTitle(p, p.title || p.file))}</span>${sub ? `<span class="when">${escapeHtml(sub)}</span>` : ''}</a></li>`;
    }),
    ...texts.filter((entry) => /^[a-f0-9]{64}$/.test(entry?.sha256)).map((entry) => {
      const url = normalizeImportedUrl(entry.url);
      return textCard(url ? 'url' : 'text', url || storedTextKey(entry), entry);
    }),
  ];
  els.storedWrap.hidden = !items.length;
  els.storedList.innerHTML = items.join('');
}

// ---------- 画面遷移 ----------
// current: 表示中の文書
//   { kind: 'rfc' | 'pdf' | 'imported', n? | pdfKey? | textKey? | urlKey?, doc (原文の構造), tr (翻訳: { path, data, ja: { doc, total, translated }, error }),
//     lang ('orig' | 'ja'), posKey, notices, regions?, cleanup?, ... }
let current = null;
let loadToken = null; // 後から開いた文書が先に表示されないよう、読み込みごとに作り直す
let headingObserver = null;
let markCurrentHeading = () => {};

function leaveDocument() {
  current?.cleanup?.();
  current = null;
  anchorCache = null;
  els.btnLang.hidden = true;
}

function showHome() {
  leaveDocument();
  loadToken = null;
  els.doc.hidden = true;
  els.doc.innerHTML = '';
  els.home.hidden = false;
  els.btnToc.hidden = true;
  els.barTitle.textContent = 'RFC Reader';
  document.title = 'RFC Reader';
  hideStatus();
  renderRecent();
  renderStored();
  renderSavedText();
  els.progress.style.width = '0';
  els.fab.classList.remove('show');
  if (headingObserver) headingObserver.disconnect();
}

function startLoading(label, message) {
  leaveDocument();
  els.home.hidden = true;
  els.doc.hidden = true;
  els.doc.innerHTML = '';
  els.btnToc.hidden = true;
  els.barTitle.innerHTML = `<small>${label}</small>`;
  document.title = `${label} - RFC Reader`;
  showStatus(`<span class="spinner"></span>${message}`);
  loadToken = Symbol('load');
  return loadToken;
}

async function showRfc(n, { hash = '', restore = true, lang = null } = {}) {
  if (!Number.isInteger(n) || n <= 0 || n > 99999) {
    showStatus('RFC 番号は 1 〜 99999 の整数で指定してください。', { error: true });
    return;
  }
  const token = startLoading(`RFC ${n}`, `RFC ${n} を取得しています…`);
  const stale = () => loadToken !== token;
  // 日本語訳は本文と並行して取りに行く
  const trPromise = fetchTranslation(rfcTranslationPath(n));
  let result;
  try {
    result = await fetchRfcText(n, (src) => {
      if (stale()) return;
      showStatus(`<span class="spinner"></span>RFC ${n} を取得しています… <small>(${escapeHtml(src.name)})</small>`);
    });
  } catch (e) {
    if (stale()) return;
    showStatus(`<strong>RFC ${n} を読み込めませんでした。</strong>`, {
      error: true,
      details: e.details || [e.message],
      actions: `${REPO ? `<a class="btn" href="${escapeHtml(saveIssueUrl(n))}" target="_blank" rel="noopener">GitHub に保存して読む</a>` : ''}<a class="btn secondary" href="https://www.rfc-editor.org/rfc/rfc${n}.html" target="_blank" rel="noopener">rfc-editor.org で開く</a><button class="btn secondary" id="retry">再試行</button>${REPO ? '<p class="help">「GitHub に保存して読む」は Issue の作成画面を開きます。送信すると GitHub Actions が本文を取得して保存するので、数分後にこのページを再読み込みしてください。</p>' : ''}`,
    });
    $('#retry')?.addEventListener('click', () => showRfc(n, { hash, restore, lang }));
    return;
  }
  if (stale()) return;

  let doc;
  try {
    doc = parseRfc(result.text, { number: n });
  } catch (e) {
    console.error(e);
    showStatus(`<strong>表示の変換に失敗しました。</strong> ${escapeHtml(e.message)}`, {
      error: true,
      actions: `<a class="btn secondary" href="https://www.rfc-editor.org/rfc/rfc${n}.html" target="_blank" rel="noopener">rfc-editor.org で開く</a>`,
    });
    return;
  }
  const tr = await trPromise;
  if (stale()) return;
  current = { kind: 'rfc', n, doc, source: result.source, sourceText: result.text, posKey: POS_PREFIX + n, notices: '' };
  prepareTranslation(current, tr, lang);
  if (!present({ hash, restore })) {
    leaveDocument();
    return;
  }
  pushRecent(recentEntry());

  fetchRfcInfo(n).then((info) => {
    if (!info || !current || current.n !== n) return;
    const nums = (arr) => (Array.isArray(arr) ? arr.map((s) => String(s).replace(/\D/g, '')).filter(Boolean) : []);
    const links = (arr) => arr.map((x) => `<a href="?rfc=${x}" data-rfc="${x}">RFC ${x}</a>`).join(', ');
    const obsBy = nums(info.obsoleted_by);
    const updBy = nums(info.updated_by);
    const parts = [];
    if (obsBy.length) parts.push(`<div class="notice warn">この RFC は ${links(obsBy)} によって廃止 (obsoleted) されています。</div>`);
    if (updBy.length) parts.push(`<div class="notice">この RFC は ${links(updBy)} によって更新 (updated) されています。</div>`);
    if (info.errata_url && info.errata_url !== '') parts.push(`<div class="notice"><a href="${escapeHtml(info.errata_url)}" target="_blank" rel="noopener">正誤表 (Errata) があります</a></div>`);
    current.notices = parts.join('');
    fillNotices();
  });
}

// ---------- 日本語訳 ----------
function prepareTranslation(cur, tr, lang) {
  cur.tr = tr ? { path: tr.path, data: tr.data || null, ja: null, error: tr.error || '' } : null;
  if (cur.tr?.data) {
    try {
      cur.tr.ja = applyTranslation(cur.doc, cur.tr.data);
    } catch (e) {
      console.error(e);
      cur.tr.error = `訳文を当てはめられませんでした (${e.message})`;
    }
  }
  cur.lang = cur.tr?.ja && (lang || settings.lang) === 'ja' ? 'ja' : 'orig';
}

function translationPathOf(cur) {
  if (cur.kind === 'rfc') return rfcTranslationPath(cur.n);
  if (cur.kind === 'imported') return cur.structured && cur.github ? textTranslationPath(cur.github.file) : '';
  return cur.pdfId ? pdfTranslationPath(cur.pdfId) : '';
}

// 原文と日本語訳を切り替える。構造が同じなので、読んでいた位置の要素に合わせて表示し直す
function setLang(lang) {
  if (!current?.tr?.ja) return;
  lang = lang === 'ja' ? 'ja' : 'orig';
  // 次に日本語訳のある文書を開いたときも、最後に選んだほうで表示する
  settings.lang = lang;
  saveSettings();
  applySettings();
  if (current.lang === lang) return;
  const anchor = readingAnchor();
  current.lang = lang;
  dropLangParam();
  present({ anchor });
  pushRecent(recentEntry());
}

// URL の lang (?rfc=7591&lang=ja) はその表示だけの指定。切り替えたら外して、以後は設定に従う
function dropLangParam() {
  const u = new URL(location.href);
  if (!u.searchParams.has('lang')) return;
  u.searchParams.delete('lang');
  history.replaceState(history.state, '', `${u.pathname}${u.search}${u.hash}`);
}

function updateLangButton() {
  const has = !!current?.tr?.ja;
  els.btnLang.hidden = !has;
  if (!has) return;
  const ja = current.lang === 'ja';
  const label = ja ? '原文に切り替え' : '日本語訳に切り替え';
  els.btnLang.textContent = ja ? '原文' : '日本語';
  els.btnLang.setAttribute('aria-label', label);
  els.btnLang.title = label;
}
els.btnLang.addEventListener('click', () => setLang(current?.lang === 'ja' ? 'orig' : 'ja'));

// 翻訳ファイルのひな形 (原文の文字列ごとに訳文を書き込む欄) を書き出す。既存の訳文は引き継ぐ
function exportTranslation() {
  const cur = current;
  const path = cur && translationPathOf(cur);
  if (!path) return;
  const meta = cur.doc.meta;
  const source =
    cur.kind === 'rfc'
      ? { type: 'rfc', number: cur.n, title: meta.title || '' }
      : cur.kind === 'imported'
        ? { type: 'text', file: cur.github.file, sha256: cur.github.sha256, ...(cur.github.url ? { url: cur.github.url } : {}), title: meta.title || '' }
        : { type: 'pdf', id: cur.pdfId, sha256: cur.sha256, name: cur.name, ...(cur.url ? { url: cur.url } : {}), title: meta.title || '', pages: meta.pages };
  const text = stringifyTranslation(makeTemplate(cur.doc, { source, previous: cur.tr?.data || null }));
  downloadFile(text, 'application/json', path.split('/').pop());
}

function downloadFile(text, type, name) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- 表示 ----------
function shownTitle() {
  const doc = current.lang === 'ja' ? current.tr.ja.doc : current.doc;
  const title = doc.meta.title || '';
  return current.kind === 'rfc' && title === `RFC ${current.n}` ? '' : title;
}

function recentEntry() {
  const title = shownTitle();
  if (current.kind === 'rfc') return { n: current.n, title };
  if (current.kind === 'pdf') return { pdf: current.pdfKey, title };
  const source = current.textKey ? { text: current.textKey } : { url: current.urlKey };
  return { ...source, title, format: current.format };
}

function headActionsHtml(cur) {
  if (cur.kind === 'imported') {
    const actions = [];
    if (cur.localText) actions.push('<span class="stored-badge">このブラウザに保存済み</span><button type="button" class="btn secondary small" id="delete-text">削除</button>');
    if (cur.github || cur.rfcSource?.local) {
      actions.push('<span class="stored-badge">GitHub に保存済み</span>');
      if (REPO) {
        const path = cur.github ? storedTextPath(cur.github) : `rfcs/rfc${cur.rfcNumber}.txt`;
        actions.push(`<a class="btn secondary small" id="open-stored-github" href="https://github.com/${REPO}/blob/main/${escapeHtml(path)}" target="_blank" rel="noopener">保存済みファイルを GitHub で開く</a>`);
      }
    } else if (REPO && cur.rfcNumber) actions.push(importedSaveLink(saveIssueUrl(cur.rfcNumber)));
    else if (REPO && cur.urlKey) actions.push(importedSaveLink(saveTextIssueUrl(normalizeImportedUrl(documentUrl(cur.urlKey)?.href))));
    else if (REPO && cur.localText) {
      actions.push(`<button type="button" class="btn secondary small" id="download-text">添付用ファイルをダウンロード</button>${importedSaveLink(saveTextIssueUrl(), 'GitHub に保存', 'ダウンロードしたファイルを Issue に添付して送信してください。')}`);
    }
    return (actions.length ? `<p class="doc-actions">${actions.join('')}</p>` : '') + langSwitchHtml(cur);
  }
  let html = '<p class="doc-actions"><button type="button" class="btn secondary small" id="open-quiz">問題を解く</button></p>';
  if (cur.kind === 'rfc') {
    if (cur.source.local) html += '<p class="doc-actions"><span class="stored-badge">GitHub に保存済み</span></p>';
    else if (REPO) html += `<p class="doc-actions"><a class="btn small" id="save-github" href="${escapeHtml(saveIssueUrl(cur.n))}" target="_blank" rel="noopener">GitHub に保存</a><span class="hint">Issue の作成画面が開きます。送信すると GitHub Actions が本文を rfcs/ に保存します。</span></p>`;
  } else {
    const actions = pdfActions(cur.pdfKey, cur.stored, cur.name);
    if (actions) html += `<p class="doc-actions">${actions}</p>`;
  }
  return html + langSwitchHtml(cur);
}

// 日本語訳のある文書の、原文と日本語訳の切り替えと翻訳の進み具合
function langSwitchHtml(cur) {
  if (!cur.tr?.ja) return '';
  const { total, translated } = cur.tr.ja;
  const hints = [];
  if (translated < total) hints.push(`翻訳済み ${Math.floor((translated / total) * 100)}%。訳文のない部分は原文のまま表示します。`);
  if (cur.tr.data.note) hints.push(renderInline(String(cur.tr.data.note), {}));
  const buttons = [
    ['orig', '原文'],
    ['ja', '日本語訳'],
  ].map(([l, label]) => `<button type="button" data-lang="${l}" aria-pressed="${cur.lang === l}">${label}</button>`);
  return `<div class="lang-switch"><div class="seg" role="group" aria-label="表示する言語">${buttons.join('')}</div>${hints.length ? `<p class="hint">${hints.join(' ')}</p>` : ''}</div>`;
}

function translationFootHtml(cur) {
  const path = translationPathOf(cur);
  if (!path) return '';
  const code = `<code>${escapeHtml(path)}</code>`;
  // GitHub 上にあるファイルは、編集できるよう GitHub の画面へのリンクにする
  const file = cur.tr && REPO ? `<a href="https://github.com/${REPO}/blob/main/${escapeHtml(encodePath(path))}" target="_blank" rel="noopener">${code}</a>` : code;
  const label = cur.tr?.data ? '日本語訳' : cur.tr ? '日本語訳のファイル (読み込めません)' : '日本語訳のファイル (未作成)';
  return `<p class="tr-foot">${label}: ${file}<button type="button" class="linkbtn" id="export-translation">翻訳用ファイル (JSON) を書き出す</button></p><p class="hint">書き出したファイルの "dst" に "src" (原文) の訳文を書き込み、GitHub の ${code} に置くと、原文と日本語訳を切り替えて読めます。</p>`;
}

function footerHtml(cur) {
  if (cur.kind === 'imported') {
    const links = [];
    if (cur.github) links.push(`<a href="${escapeHtml(storedTextPath(cur.github))}" target="_blank" rel="noopener">保存したファイルを開く</a>`);
    if (cur.originalUrl) links.push(`<a href="${escapeHtml(cur.originalUrl)}" target="_blank" rel="noopener">元の URL を開く</a>`);
    if (cur.url) links.push(`<a href="${escapeHtml(cur.url)}" target="_blank" rel="noopener">${cur.originalUrl ? '表示中の原稿を開く' : '元の文書を開く'}</a>`);
    return links.join('') + translationFootHtml(cur);
  }
  let html;
  if (cur.kind === 'rfc') {
    const n = cur.n;
    const textUrl = `https://www.rfc-editor.org/rfc/rfc${n}.txt`;
    html = `取得元: ${escapeHtml(cur.source.name)} ・ <a href="https://www.rfc-editor.org/rfc/rfc${n}.html" target="_blank" rel="noopener">rfc-editor.org の原文</a><a href="?url=${encodeURIComponent(textUrl)}" data-url="${textUrl}">原文の配置で読む</a><a href="${textUrl}" target="_blank" rel="noopener">テキスト版</a><a href="https://datatracker.ietf.org/doc/rfc${n}/" target="_blank" rel="noopener">Datatracker</a>`;
  } else {
    const origin = cur.github
      ? `取得元: GitHub に保存した PDF (<a href="${escapeHtml(storedPdfPath(cur.github))}" target="_blank" rel="noopener">pdfs/${escapeHtml(cur.github.file)}</a>)${cur.url ? ` ・ <a href="${escapeHtml(cur.url)}" target="_blank" rel="noopener">元の URL</a>` : ''}`
      : cur.url
        ? `取得元: <a href="${escapeHtml(cur.url)}" target="_blank" rel="noopener">${escapeHtml(cur.url)}</a>`
        : `端末のファイル: ${escapeHtml(cur.name)} ・ <a href="#" id="open-original">元の PDF を開く</a>`;
    html = `${origin}<p class="hint">PDF の文字の位置から自動で組み直した表示です。図・表・数式はページから切り出した画像で、タップすると拡大します。崩れている箇所は元の PDF を参照してください。</p>`;
  }
  return html + translationFootHtml(cur);
}

// rfc-editor.org の廃止・更新情報と、翻訳ファイルを読めなかったときの案内
function fillNotices() {
  const slot = els.doc.querySelector('[data-status-slot]');
  if (!slot || !current) return;
  const trError = current.tr?.error ? `<div class="notice warn">日本語訳のファイル (${escapeHtml(current.tr.path)}) を読み込めなかったため、原文を表示しています: ${escapeHtml(current.tr.error)}</div>` : '';
  slot.innerHTML = trError + (current.notices || '');
}

// current を表示する (開いたとき・原文と日本語訳を切り替えたとき)。
// anchor を渡すとその位置 (readingAnchor) へ、渡さなければ hash の位置か前回の位置へ移る
function present({ hash = '', restore = true, anchor } = {}) {
  const cur = current;
  const ja = cur.lang === 'ja' ? cur.tr.ja : null;
  const doc = ja ? ja.doc : cur.doc;
  let rendered;
  try {
    rendered = renderDocument(doc, { rfcHref: (num, frag) => `?rfc=${num}${frag ? `#${frag}` : ''}` });
  } catch (e) {
    console.error(e);
    showStatus(`<strong>表示の変換に失敗しました。</strong> ${escapeHtml(e.message)}`, {
      error: true,
      actions: cur.kind === 'rfc' ? `<a class="btn secondary" href="https://www.rfc-editor.org/rfc/rfc${cur.n}.html" target="_blank" rel="noopener">rfc-editor.org で開く</a>` : '',
    });
    return false;
  }
  hideStatus();
  if (ja) els.doc.lang = cur.tr.data.lang;
  else if (cur.kind === 'rfc' || cur.structured) els.doc.lang = 'en';
  else els.doc.removeAttribute('lang');
  const footer = footerHtml(cur);
  els.doc.innerHTML = rendered.html + (footer ? `<footer class="docfoot">${footer}</footer>` : '');
  els.doc.hidden = false;
  anchorCache = null;
  els.doc.querySelector('.rfc-head .status-slot')?.insertAdjacentHTML('beforebegin', headActionsHtml(cur));
  fillNotices();
  const title = shownTitle();
  if (cur.kind === 'rfc') {
    els.barTitle.innerHTML = `<small>RFC ${cur.n}</small>${escapeHtml(title)}`;
    document.title = `RFC ${cur.n}${title ? `: ${title}` : ''} - RFC Reader`;
  } else {
    const label = cur.kind === 'pdf' ? 'PDF' : textLabel(cur.format);
    els.barTitle.innerHTML = `<small>${label}</small>${escapeHtml(title)}`;
    document.title = `${title} - RFC Reader`;
  }
  els.tocBody.innerHTML = rendered.tocHtml || '<p class="empty">見出しを検出できませんでした。</p>';
  els.btnToc.hidden = cur.kind === 'imported' && !rendered.tocHtml;
  updateLangButton();
  cur.regions?.attach(els.doc);
  observeHeadings();
  if (anchor !== undefined) {
    requestAnimationFrame(() => {
      restoreAnchor(anchor);
      updateProgress();
    });
  } else restoreScroll(hash, restore);
  return true;
}

els.doc.addEventListener('click', (e) => {
  if (e.target.closest('#download-text') && current?.localText) {
    downloadTextAttachment({ ...current.localText, title: current.doc.meta.title });
    return;
  }
  const removeText = e.target.closest('#delete-text');
  if (removeText && current?.textKey) {
    removeSavedText(current, removeText);
    return;
  }
  if (e.target.closest('#open-quiz') && current) {
    const url = new URL('quiz.html', location.href);
    url.searchParams.set('spec', current.kind === 'rfc' ? `rfc-${current.n}` : `pdf-${current.pdfId}`);
    location.assign(url);
    return;
  }
  const lb = e.target.closest('.lang-switch [data-lang]');
  if (lb) {
    setLang(lb.dataset.lang);
    return;
  }
  if (e.target.closest('#export-translation')) {
    exportTranslation();
    return;
  }
  if (e.target.closest('#open-original')) {
    e.preventDefault();
    current?.openOriginal?.();
  }
});

// ---------- 読んでいる位置 ----------
// 原文と日本語訳は同じ構造なので、「何番目の段落 (見出し・行・セル…) の何割の位置か」で対応づける。
// 文字サイズを変えた後や、前回と違う言語で開いたときも同じ箇所に戻れる
const ANCHOR_SEL = ['.rfc-head', ...['h2', 'h3', 'h4', 'h5', 'h6', 'p', 'pre', 'li', 'dt', 'dd', 'tr', 'figcaption', '.pdf-region', '.imported-text'].map((s) => `.rfc-body ${s}`)].join(', ');
let anchorCache = null;
function anchorElements() {
  if (!anchorCache) anchorCache = [...els.doc.querySelectorAll(ANCHOR_SEL)].filter((el) => !el.closest('.toc-inline, .imported-text *'));
  return anchorCache;
}
const viewTop = () => els.topbar.getBoundingClientRect().bottom;

// 画面の上端 (トップバーの下) にある要素とその中の位置。先頭にいるときは null
function readingAnchor() {
  const list = anchorElements();
  if (!list.length || window.scrollY < 1) return null;
  const top = viewTop();
  // 文書の順に並んだ要素の上端は単調に増えるので、二分探索で上端が画面の上端より上にある最後の要素を探す
  let lo = 0;
  let hi = list.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].getBoundingClientRect().top <= top) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (idx < 0) return null;
  // その要素が既に終わっていれば、まだ続いている外側の要素 (箇条書きの項目など) を使う
  let i = idx;
  for (let k = idx; k >= Math.max(0, idx - 40); k--) {
    if (list[k].getBoundingClientRect().bottom > top) {
      i = k;
      break;
    }
  }
  const r = list[i].getBoundingClientRect();
  const f = r.height > 0 ? Math.min(1, Math.max(0, (top - r.top) / r.height)) : 0;
  return { i, f: Math.round(f * 1000) / 1000 };
}

function restoreAnchor(anchor) {
  const list = anchorElements();
  const el = anchor && list[Math.min(anchor.i, list.length - 1)];
  if (!el) {
    window.scrollTo(0, 0);
    return;
  }
  const r = el.getBoundingClientRect();
  window.scrollTo(0, Math.max(0, window.scrollY + r.top - viewTop() + (anchor.f || 0) * r.height));
}

function savedPosition(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    // 以前の形式 (スクロール量の数値だけ)
    if (/^\d+$/.test(raw)) return { y: Number(raw) };
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function hashTarget(hash) {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  els.doc.querySelector('.source-target')?.classList.remove('source-target');
  const target = document.getElementById(id);
  if (target) return target;
  const lines = /^L(\d+)(?:-L(\d+))?$/.exec(id);
  if (!lines || current?.kind !== 'rfc') return null;
  const shown = anchorElements().filter((el) => el.closest('.rfc-body'));
  let original = shown;
  if (current.lang === 'ja') {
    // 原文と訳文は同じ要素構造を保つ。原文で位置を探し、表示中の訳文へ移る。
    const root = document.createElement('div');
    root.innerHTML = renderDocument(current.doc).html;
    original = [...root.querySelectorAll(ANCHOR_SEL)].filter((el) => el.closest('.rfc-body') && !el.closest('.toc-inline'));
  }
  const index = sourceTargetIndex(current.sourceText, Number(lines[1]), Number(lines[2] || lines[1]), original.map((el) => el.textContent));
  shown[index]?.classList.add('source-target');
  return shown[index] || null;
}

// スクロール位置: ハッシュがあればそこへ、なければ前回位置へ
function restoreScroll(hash, restore) {
  requestAnimationFrame(() => {
    if (hash) {
      const target = hashTarget(hash);
      if (target) target.scrollIntoView();
      else window.scrollTo(0, 0);
    } else if (restore && current) {
      const pos = savedPosition(current.posKey);
      // 前回と違う言語・文字サイズで開いても同じ箇所に戻れるよう、要素の位置を優先する
      if (pos && pos.i !== undefined) restoreAnchor(pos);
      else window.scrollTo(0, pos ? Number(pos.y) || 0 : 0);
    } else {
      window.scrollTo(0, 0);
    }
    updateProgress();
  });
}

// ---------- URL・PDF ファイル ----------
const memPdfs = new Map(); // IndexedDB を使えないときの保存先
const isPdfBytes = (buf) => String.fromCharCode(...new Uint8Array(buf.slice(0, 1024))).includes('%PDF-');

function documentUrl(value) {
  try {
    const url = new URL(value, location.href);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
  } catch {
    /* 無効な URL */
  }
  return null;
}

function fileName(url, fallback) {
  const name = url.pathname.split('/').pop() || fallback;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

const officialRfcNumber = (url) => Number(/^https:\/\/www\.rfc-editor\.org\/rfc\/rfc(\d+)\.txt$/.exec(url)?.[1]) || null;
const storedTextPath = (entry) => `texts/${encodeURIComponent(entry.file)}`;

async function fetchStoredText(entry) {
  if (typeof entry.file !== 'string' || !/^[^/\\]+\.[a-z0-9]+$/i.test(entry.file)) throw new Error('保存されたファイル名を読み込めませんでした。');
  const res = await fetch(storedTextPath(entry), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`GitHub に保存した文書を取得できませんでした (HTTP ${res.status})。`);
  const url = entry.sourceUrl || entry.url;
  const bytes = await readImportedTextBytes(res);
  const format = entry.format === 'markdown' ? 'markdown' : 'text';
  const tr = await fetchStoredTextTranslation(entry);
  return {
    text: decodeImportedText(bytes, entry.contentType || 'application/octet-stream'),
    format,
    tr,
    title: entry.title,
    url: url ? documentUrl(url)?.href : undefined,
    originalUrl: entry.sourceUrl && entry.url !== entry.sourceUrl ? normalizeImportedUrl(entry.url) : undefined,
    sourceNotice: entry.sourceNotice,
    github: entry,
  };
}

// 日本語訳 (texts/ja/<ファイル名>.json) があれば、RFC と同じ構造で表示して原文と切り替えられるようにする (Markdown は対象外)
const fetchStoredTextTranslation = (entry) => (entry.format === 'markdown' ? null : fetchTranslation(textTranslationPath(entry.file)));

async function readImportedTextBytes(res) {
  if (Number(res.headers.get('Content-Length')) > IMPORTED_TEXT_MAX_BYTES) throw new Error('テキストは 10 MiB まで読み込めます。');
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > IMPORTED_TEXT_MAX_BYTES) throw new Error('テキストは 10 MiB まで読み込めます。');
  return bytes;
}

// GitHub (pdfs/) に保存した PDF。保存済みなら元のサイトに取りに行かずにここから読む (ブラウザから取得できないサイトの PDF も読める)
async function fetchStoredPdf(entry) {
  const res = await fetch(storedPdfPath(entry), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`GitHub に保存した PDF を取得できませんでした (HTTP ${res.status})。`);
  const bytes = await res.arrayBuffer();
  if (!isPdfBytes(bytes)) throw new Error('GitHub に保存した PDF を取得できませんでした。');
  return { bytes, name: entry.file, url: entry.url || '', github: entry };
}

// PDF は端末キャッシュ、GitHub の保存済みファイル、元の URL の順で取得する。
// URL 入力では、同じレスポンスからテキストや Markdown も判定する。
async function loadLinkedDocument(key, storedP, storedT, detectFormat) {
  if (key.startsWith('local:')) {
    const rec = memPdfs.get(key) || (await pdfStore.get(key));
    if (rec) return { bytes: rec.bytes, name: rec.name || 'PDF', url: '' };
    const stored = await storedP;
    if (stored) return fetchStoredPdf(stored);
    throw new Error('この端末には保存されていません。もう一度ファイルを選んで開いてください。');
  }
  let url = documentUrl(detectFormat ? normalizeImportedUrl(key) || key : key);
  if (!url) throw new Error('HTTP または HTTPS の文書 URL を指定してください。');
  if (detectFormat) {
    const list = await storedT;
    const findSaved = (href) => list.find((entry) => normalizeImportedUrl(entry?.url) === href || (
      ietfDraftTextUrls(href).length && normalizeImportedUrl(entry?.sourceUrl) === href
    ));
    let saved = findSaved(url.href);
    if (!saved) {
      const resolved = await resolveIetfDraftUrl(url.href);
      if (resolved !== url.href) {
        url = new URL(resolved);
        saved = findSaved(resolved);
      }
    }
    if (saved) return fetchStoredText(saved);
    const rfcNumber = officialRfcNumber(url.href);
    if (rfcNumber) {
      const { text, source } = await fetchRfcText(rfcNumber);
      const title = parseRfc(text, { number: rfcNumber }).meta.title;
      return { format: 'text', text, title, url: url.href, rfcNumber, rfcSource: source };
    }
  }
  const cached = await pdfStore.get(key);
  if (cached) return { bytes: cached.bytes, name: cached.name, url: url.href };
  const stored = await storedP;
  if (stored) {
    try {
      return await fetchStoredPdf(stored);
    } catch {
      /* 元の URL から取得する */
    }
  }
  let res = await fetch(url).catch(() => null);
  let alternate;
  const candidate = detectFormat ? alternateImportedSource(url) : null;
  if (candidate && (!res?.ok || !importedDocumentType(res.headers.get('Content-Type'), res.url, url.href))) {
    const fallback = await fetch(candidate.url, { credentials: 'omit' }).catch(() => null);
    if (fallback?.ok) {
      res = fallback;
      alternate = candidate;
    }
  }
  if (!res) {
    const err = new Error('ブラウザからの取得が許可されていないか、ネットワークエラーです。');
    err.cors = true;
    throw err;
  }
  if (!res.ok) throw Object.assign(new Error(`取得できませんでした (HTTP ${res.status})。`), { http: true });
  const contentType = res.headers.get('Content-Type') || '';
  const finalUrl = documentUrl(res.url || alternate?.url || url.href) || url;
  const format = detectFormat ? importedDocumentType(contentType, finalUrl.href, url.href) : 'pdf';
  const textFormat = format === 'text' || format === 'markdown';
  const bytes = textFormat ? await readImportedTextBytes(res) : await res.arrayBuffer();
  if (isPdfBytes(bytes) && (!textFormat || /^%PDF-\d/.test(new TextDecoder().decode(bytes.slice(0, 8))))) {
    const name = fileName(url, 'PDF');
    await pdfStore.put({ key, name, bytes });
    return { bytes, name, url: url.href };
  }
  if (textFormat) return {
    format,
    text: decodeImportedText(bytes, contentType),
    url: finalUrl.href,
    title: alternate?.title,
    originalUrl: alternate ? url.href : undefined,
    sourceNotice: alternate?.notice,
  };
  if (format === 'pdf') throw new Error('PDF ファイルではないようです。');
  throw new Error('PDF・テキスト・Markdown ファイルの直接 URL を指定してください。');
}

async function showLinkedDocument(key, { hash = '', restore = true, lang = null, detectFormat = false } = {}) {
  const sourceUrl = detectFormat && normalizeImportedUrl(key);
  const hint = detectFormat ? importedDocumentType('', sourceUrl || key) : 'pdf';
  const label = hint === 'pdf' ? 'PDF' : hint ? textLabel(hint) : '文書';
  const token = startLoading(label, `${label}を読み込んでいます…`);
  const stale = () => loadToken !== token;
  const storedP = fetchIndex('pdfs/index.json').then((list) => findStoredPdf(list, key, location.href));
  const storedT = detectFormat ? fetchIndex('texts/index.json') : Promise.resolve([]);
  let src;
  let opened;
  let hex = '';
  let tr = null;
  let stored = null;
  try {
    src = await loadLinkedDocument(key, storedP, storedT, detectFormat);
    if (stale()) return;
    if (src.format) {
      showImported(src, { urlKey: key, hash, restore, lang });
      return;
    }
    if (detectFormat) {
      const url = new URL(location.href);
      url.searchParams.delete('url');
      url.searchParams.set('pdf', key);
      history.replaceState(history.state, '', url);
    }
    // 日本語訳 (pdfs/ja/<SHA-256 の先頭 16 文字>.json) は解析と並行して取りに行く
    hex = await sha256Hex(src.bytes);
    const trPromise = hex ? fetchTranslation(pdfTranslationPath(hex.slice(0, 16))) : Promise.resolve(null);
    showStatus('<span class="spinner"></span>PDF を解析しています…');
    opened = await openPdf(src.bytes, {
      onProgress: (i, total) => {
        if (!stale()) showStatus(`<span class="spinner"></span>PDF を解析しています… <small>(${i} / ${total} ページ)</small>`);
      },
    });
    [tr, stored] = await Promise.all([trPromise, storedP]);
  } catch (e) {
    if (stale()) return;
    console.error(e);
    const remote = key.startsWith('local:') ? null : documentUrl(sourceUrl || key);
    const mayBePdf = !hint || hint === 'pdf' || !!src?.bytes;
    const mayBeText = detectFormat && hint !== 'pdf' && !src?.bytes;
    const rfcNumber = officialRfcNumber(sourceUrl);
    const saveText = REPO && mayBeText && sourceUrl
      ? importedSaveLink(rfcNumber ? saveIssueUrl(rfcNumber) : saveTextIssueUrl(sourceUrl), hint ? 'GitHub に保存して読む' : 'テキストを GitHub に保存して読む', '') : '';
    const savePdf = REPO && mayBePdf && (e.cors || e.http) && /^https?:\/\//i.test(key)
      ? `<a class="btn" href="${escapeHtml(savePdfIssueUrl(key))}" target="_blank" rel="noopener">${hint === 'pdf' ? 'GitHub に保存して読む' : 'PDF を GitHub に保存して読む'}</a>` : '';
    const help = saveText || savePdf ? 'Issue を送信し、サイトの再公開後にこのページを再読み込みしてください。' : '';
    showStatus(`<strong>${src?.bytes ? 'PDF' : label}を表示できませんでした。</strong> ${escapeHtml(e.message)}`, {
      error: true,
      actions: `${saveText}${savePdf}${remote ? `<a class="btn secondary" href="${escapeHtml(remote.href)}" target="_blank" rel="noopener">元の${hint === 'pdf' ? ' PDF' : '文書'}を開く</a>` : ''}${mayBePdf ? '<button class="btn secondary" id="pick-again">PDF ファイルを選んで開く</button>' : ''}${mayBeText ? '<button class="btn secondary" id="paste-instead">文章を貼り付ける</button>' : ''}${help ? `<p class="help">${help}</p>` : ''}`,
    });
    $('#pick-again')?.addEventListener('click', () => els.pdfFile.click());
    $('#paste-instead')?.addEventListener('click', () => {
      navigateHome();
      els.pastePanel.open = true;
      els.pasteBody.focus();
    });
    return;
  }
  if (stale()) {
    opened.destroy();
    return;
  }
  const { doc, pdf } = opened;
  completePdfMeta(doc, src);
  const regions = createRegionRenderer(pdf);
  let blobUrl = '';
  current = {
    kind: 'pdf',
    pdfKey: key,
    doc,
    posKey: `${POS_PREFIX}pdf:${key}`,
    pdfId: hex.slice(0, 16),
    sha256: hex,
    name: src.name,
    url: src.url,
    github: src.github || null, // GitHub (pdfs/) から読んだときの pdfs/index.json の項目
    stored, // このキーに当たる GitHub 保存済みの PDF
    notices: '',
    regions,
    openOriginal: () => {
      if (!blobUrl) blobUrl = URL.createObjectURL(new Blob([src.bytes], { type: 'application/pdf' }));
      openInNewTab(blobUrl);
    },
    cleanup: () => {
      regions.destroy();
      opened.destroy();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    },
  };
  prepareTranslation(current, tr, lang);
  if (!present({ hash, restore })) {
    leaveDocument();
    return;
  }
  pushRecent(recentEntry());
  pdfStore.touch(key, { title: doc.meta.title });
}

// GitHub に保存済みならその表示、まだなら「GitHub に保存」(URL は Actions が取得、端末のファイルは Issue に添付)
function pdfActions(key, stored, name) {
  if (stored) return `<span class="stored-badge">GitHub に保存済み (pdfs/${escapeHtml(stored.file)})</span>`;
  if (!REPO) return '';
  if (key.startsWith('local:')) {
    return `<a class="btn small" href="${escapeHtml(savePdfFileIssueUrl(name))}" target="_blank" rel="noopener">GitHub に保存</a><span class="hint">Issue の作成画面が開きます。本文にこの PDF ファイルを添付して送信すると、GitHub Actions が pdfs/ に保存します。${PDF_PUBLIC_NOTE}</span>`;
  }
  if (!/^https?:\/\//i.test(key)) return '';
  return `<a class="btn small" href="${escapeHtml(savePdfIssueUrl(key))}" target="_blank" rel="noopener">GitHub に保存</a><span class="hint">Issue の作成画面が開きます。送信すると GitHub Actions が PDF を取得して pdfs/ に保存します。${PDF_PUBLIC_NOTE}</span>`;
}

els.urlInput.addEventListener('input', () => els.urlInput.setCustomValidity(''));
if (REPO && els.urlSaveGithub) els.urlSaveGithub.hidden = false;
els.urlForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = normalizePdfInput(els.urlInput.value);
  const save = REPO && e.submitter?.id === 'url-save-github';
  const canonical = normalizeImportedUrl(save ? input : (input && documentUrl(input)?.href));
  if (!canonical) {
    els.urlInput.setCustomValidity('文書の URL または arXiv ID を入力してください。');
    els.urlInput.reportValidity();
    return;
  }
  if (save) {
    openInNewTab(saveLinkedIssueUrl(canonical));
    return;
  }
  els.urlInput.blur();
  navigateRoute('url', canonical);
});

els.pdfFile.addEventListener('change', async () => {
  const file = els.pdfFile.files && els.pdfFile.files[0];
  els.pdfFile.value = '';
  if (!file) return;
  try {
    const bytes = await file.arrayBuffer();
    if (!isPdfBytes(bytes)) {
      showStatus('PDF ファイルを選んでください。', { error: true });
      return;
    }
    const key = await fileKey(bytes, file);
    const rec = { key, name: file.name, bytes };
    memPdfs.set(key, rec);
    await pdfStore.put(rec);
    navigateRoute('pdf', key);
  } catch (e) {
    showStatus(`ファイルを読み込めませんでした: ${escapeHtml(e.message)}`, { error: true });
  }
});

// ---------- テキスト・Markdown ----------
function importedSaveLink(href, label = 'GitHub に保存', hint = 'Issue を送信すると GitHub Actions が文書を保存します。') {
  return `<a class="btn small" id="save-github" href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}</a>${hint ? `<span class="hint">${hint}${TEXT_PUBLIC_NOTE}</span>` : ''}`;
}

function downloadTextAttachment({ text, title, format }) {
  const name = title.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '-').slice(0, 80).replace(/[. ]+$/, '') || 'document';
  const extension = format === 'markdown' ? 'md.txt' : 'txt';
  downloadFile(text, 'text/plain;charset=utf-8', `${name}.${extension}`);
}

function showImported({ text, format, title, url, originalUrl, sourceNotice, github, rfcNumber, rfcSource, tr }, { textKey, urlKey, localText, hash, restore, lang = null }) {
  // 日本語訳のあるテキストは RFC と同じ構造 (見出し・段落・目次) に組み直し、図とコードは原文の配置のまま表示する。
  // 見出しを読み取れない文書は、配置を保った表示のままにする
  // 題名は翻訳ファイルのひな形と同じく、保存したときの題名 (texts/index.json) を使う
  const structured = tr?.data ? parseStructuredText(text, { title: github?.title || title }) : null;
  const doc = structured || parseImportedDocument(text, { format, title, url });
  current = {
    kind: 'imported', doc, format, url, originalUrl, textKey, urlKey, localText, github, rfcNumber, rfcSource,
    structured: !!structured,
    // 組み直した表示と配置を保った表示では要素の並びが違うので、読んでいた位置の保存先を分ける
    posKey: `${POS_PREFIX}${textKey ? `text:${textKey}` : `url:${urlKey}`}${structured ? STRUCTURED_POS_SUFFIX : ''}`,
    notices: sourceNotice ? `<div class="notice">${escapeHtml(sourceNotice)}</div>` : '',
  };
  if (structured || tr?.error) prepareTranslation(current, tr, lang);
  else if (tr?.data) current.notices += '<div class="notice">見出しを読み取れないため、日本語訳は使わず原文の配置のまま表示しています。</div>';
  if (!present({ hash, restore })) {
    leaveDocument();
    return;
  }
  pushRecent(recentEntry());
}

async function showSavedText(key, { hash, restore, lang = null }) {
  const token = startLoading('保存した文章', '保存した文章を読み込んでいます…');
  try {
    const siteFile = /^local:([a-f0-9]{16}):(text|markdown)$/.exec(key);
    const [local, list] = await Promise.all([
      siteFile ? null : getTextDocument(key),
      fetchIndex('texts/index.json'),
    ]);
    let record = local;
    if (siteFile) {
      const [, hashPrefix, format] = siteFile;
      const saved = list.find((entry) => entry?.sha256?.startsWith(hashPrefix) && entry.format === format);
      if (saved) record = await fetchStoredText(saved);
    } else if (local) {
      const sha256 = await sha256Hex(new TextEncoder().encode(local.text));
      const saved = sha256 && list.find((entry) => entry?.sha256 === sha256 && entry.format === local.format);
      // 保存済みの文書と同じ本文なら、そちらの日本語訳も使えるようにする
      if (saved) record = { ...local, github: saved, tr: await fetchStoredTextTranslation(saved) };
    }
    if (loadToken !== token) return;
    if (!record) throw new Error('このブラウザには保存されていません。');
    showImported(record, { textKey: key, localText: local, hash, restore, lang });
  } catch (e) {
    if (loadToken !== token) return;
    showStatus(`<strong>文章を開けませんでした。</strong> ${escapeHtml(e.message)}`, { error: true });
  }
}

function pastedDocument() {
  const text = els.pasteBody.value;
  if (!text.trim()) {
    els.pasteStatus.textContent = '本文を入力してください。';
    els.pasteBody.focus();
    return null;
  }
  const format = els.pasteFormat.value;
  const title = els.pasteTitle.value.trim() || text.trimStart().split(/\r?\n/, 1)[0].replace(/^#{1,6}\s+/, '').trim().slice(0, 160) || '貼り付けた文章';
  return { text, format, title };
}

if (REPO && els.pasteGithub) {
  els.pasteGithub.hidden = false;
  els.pasteGithubIssue.href = saveTextIssueUrl();
  els.downloadPaste.addEventListener('click', () => {
    const doc = pastedDocument();
    if (!doc) return;
    els.pasteStatus.textContent = '';
    downloadTextAttachment(doc);
  });
}

els.pasteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = els.pasteForm.querySelector('button[type="submit"]');
  if (button.disabled) return;
  const doc = pastedDocument();
  if (!doc) return;
  const origin = location.href;
  button.disabled = true;
  els.pasteStatus.textContent = '保存しています…';
  try {
    const { id } = await saveTextDocument(doc);
    if (els.pasteBody.value === doc.text) els.pasteForm.reset();
    els.pasteStatus.textContent = '';
    if (location.href === origin) navigateRoute('text', id);
  } catch (e) {
    els.pasteStatus.textContent = `保存できませんでした。${e.message}`;
  } finally {
    button.disabled = false;
  }
});

async function removeSavedText(cur, button) {
  if (!window.confirm(`「${cur.doc.meta.title}」をこのブラウザから削除しますか？`)) return;
  button.disabled = true;
  try {
    await deleteTextDocument(cur.textKey);
  } catch (e) {
    button.disabled = false;
    if (current === cur) showStatus(`削除できませんでした。${escapeHtml(e.message)}`, { error: true });
    return;
  }
  try {
    localStorage.removeItem(cur.posKey);
    localStorage.removeItem(cur.posKey.endsWith(STRUCTURED_POS_SUFFIX) ? cur.posKey.slice(0, -STRUCTURED_POS_SUFFIX.length) : cur.posKey + STRUCTURED_POS_SUFFIX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(loadRecent().filter((entry) => entry.text !== cur.textKey)));
  } catch {
    /* 履歴を保存できなくても本文の削除は完了している */
  }
  if (current === cur) navigateHome();
  else if (!els.home.hidden) {
    renderRecent();
    renderSavedText();
  }
}

function observeHeadings() {
  if (headingObserver) headingObserver.disconnect();
  headingObserver = null;
  markCurrentHeading = () => {};
  const headings = [...els.doc.querySelectorAll('.rfc-body h2, .rfc-body h3, .rfc-body h4, .rfc-body h5, .rfc-body h6')];
  if (!headings.length || !('IntersectionObserver' in window)) return;
  const markCurrent = () => {
    let cur = null;
    const barBottom = 60;
    for (const h of headings) {
      if (h.getBoundingClientRect().top <= barBottom + 8) cur = h;
      else break;
    }
    els.tocBody.querySelectorAll('a.current').forEach((a) => a.classList.remove('current'));
    if (cur) {
      const a = els.tocBody.querySelector(`a[href="#${CSS.escape(cur.id)}"]`);
      if (a) a.classList.add('current');
    }
  };
  markCurrentHeading = markCurrent;
  headingObserver = new IntersectionObserver(markCurrent, { rootMargin: '-56px 0px 0px 0px' });
  headings.forEach((h) => headingObserver.observe(h));
}

// ---------- スクロール ----------
let scrollTimer = null;
function updateProgress() {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const y = window.scrollY;
  els.progress.style.width = current && max > 0 ? `${Math.min(100, (y / max) * 100)}%` : '0';
  els.fab.classList.toggle('show', !!current && y > window.innerHeight);
}
window.addEventListener(
  'scroll',
  () => {
    updateProgress();
    if (!current) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!current) return;
      try {
        // スクロール量に加えて、言語や文字サイズに依らない位置 (何番目の要素か) も残す
        localStorage.setItem(current.posKey, JSON.stringify({ y: Math.round(window.scrollY), ...readingAnchor() }));
      } catch {
        /* ignore */
      }
    }, 200);
  },
  { passive: true },
);
els.fab.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

// ---------- ルーティング ----------
const langParam = (v) => (v === 'ja' ? 'ja' : /^(orig|original|en|source)$/i.test(v || '') ? 'orig' : null);

function parseLocation() {
  const params = new URLSearchParams(location.search);
  const lang = langParam(params.get('lang'));
  const pdf = params.get('pdf');
  if (pdf) return { n: null, pdf, hash: location.hash, lang };
  const url = params.get('url');
  const text = params.get('text');
  if (url || text) return { url, text, hash: location.hash, lang };
  let n = params.get('rfc');
  if (!n) {
    const m = /^#\/?rfc\/?(\d+)/i.exec(location.hash) || /^#rfc(\d+)$/i.exec(location.hash);
    if (m) return { n: Number(m[1]), hash: '', lang };
  }
  if (!n) return { n: null, hash: location.hash, lang };
  n = Number(String(n).replace(/\D/g, ''));
  return { n, hash: location.hash, lang };
}

function route({ restore = true } = {}) {
  closeDrawers();
  const { n, pdf, url, text, hash, lang } = parseLocation();
  // 同じ文書の中のリンク (目次・節の参照) で戻る・進むときは、読み込み直さずにその位置へ移る
  if (current && ((pdf && current.pdfKey === pdf) || (url && current.urlKey === url) || (text && current.textKey === text) || (n && current.n === n))) {
    if (lang && lang !== current.lang && current.tr?.ja) {
      const anchor = hash ? undefined : readingAnchor();
      current.lang = lang;
      present({ hash, restore: false, anchor });
      return;
    }
    const target = hash && hashTarget(hash);
    if (target) target.scrollIntoView();
    else if (!hash) window.scrollTo(0, 0);
    return;
  }
  if (pdf || url) showLinkedDocument(pdf || url, { hash, restore, lang, detectFormat: !pdf });
  else if (text) showSavedText(text, { hash, restore, lang });
  else if (n) showRfc(n, { hash, restore, lang });
  else showHome();
}

function navigateRoute(param, key, hash = '') {
  history.pushState(null, '', `?${param}=${encodeURIComponent(key)}${hash}`);
  route({ restore: !hash });
}

function navigateHome() {
  history.pushState(null, '', location.pathname);
  route();
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const n = Number(els.input.value.replace(/\D/g, ''));
  if (!n) return;
  els.input.blur();
  navigateRoute('rfc', n);
});

document.addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  const link = e.target.closest('a[data-pdf], a[data-url], a[data-text]');
  if (link) {
    const param = ['pdf', 'url', 'text'].find((name) => link.hasAttribute(`data-${name}`));
    e.preventDefault();
    navigateRoute(param, link.dataset[param]);
    return;
  }
  const a = e.target.closest('a[data-rfc]');
  if (!a) return;
  const n = Number(a.dataset.rfc);
  if (!n) return;
  e.preventDefault();
  const u = new URL(a.getAttribute('href'), location.href);
  if (current && current.n === n && u.hash) {
    const t = hashTarget(u.hash);
    if (t) {
      const lang = new URLSearchParams(location.search).get('lang');
      history.pushState(null, '', `?rfc=${n}${lang ? `&lang=${encodeURIComponent(lang)}` : ''}${u.hash}`);
      t.scrollIntoView();
      return;
    }
  }
  navigateRoute('rfc', n, u.hash);
});

els.btnHome.addEventListener('click', navigateHome);
window.addEventListener('popstate', () => route());

applySettings();
route();

// ---------- Service Worker ----------
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
