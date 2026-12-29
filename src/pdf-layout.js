// PDF から取り出した文字の位置情報 (pdf-extract.js の出力) を、RFC パーサー (rfc-parser.js) と
// 同じブロック構造に組み立てる。render.js でそのまま HTML にできる。
// 図の範囲の検出 → 段組の検出 → 行の組み立て → ヘッダー・フッターの除去 → 段落への分割 → 見出し・リスト・図表・参考文献の判定 の順に処理する。
// 論文 (2 段組の LaTeX) と NIST SP のような Word 由来の文書 (Tagged PDF) を主な対象にしている。
// DOM に依存しないので Node のテストからも、ブラウザからも同じコードを使う。

const SUP_MAP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '(': '⁽', ')': '⁾', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ' };
// 行頭の箇条書き記号 (Word の Symbol / Wingdings フォントの記号は私用領域 U+F0xx になる)
const BULLET_RE = /^([•◦▪▫‣⁃∙●○■□►▶➢➤✓✔❖◆◇–—\-*·\uf000-\uf0ff])\s*(?=\S)/;
const ENUM_RE = /^(\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)])\s+(?=\S)/;
const CAPTION_RE = /^(?:(Figure|Fig\.|FIGURE|Table|TABLE|Listing|Algorithm|Exhibit)\s+((?:\d+|[IVXL]+|[A-Z])(?:[.-]\d+)?[a-z]?)(?:\s*[.:—–-]\s*|\s+(?=[A-Z])|$)|([図表])\s*(\d+(?:[.-]\d+)?)\s*[.:：]\s*)/;
// キャプションの 1 行目 (番号の後に区切りの記号があるもの)
const CAPTION_LINE_RE = /^(?:(?:Figure|Fig\.|FIGURE|Table|TABLE|Listing|Algorithm|Exhibit)\s+(?:\d+|[IVXL]+|[A-Z])|[図表]\s*\d+)(?:[.-]\d+)*[a-z]?\s*[.:|：—–]/;
const REFS_HEAD_RE = /^(?:\d+(?:\.\d+)*\.?\s+|[IVX]+\.\s+|(?:Appendix|Annex)\s+[A-Z]\s*[.:—–-]\s*)?(references|bibliography|works cited|literature cited|citations)$/i;
const KNOWN_HEAD_RE = /^(abstract|introduction|related work|background|conclusions?|discussion|acknowledg(?:e)?ments?|references|bibliography|appendix|appendices|executive summary|keywords|index terms|foreword|preface|glossary|summary|table of contents|contents|list of figures|list of tables|acronyms|abbreviations)$/i;
const NUM_HEAD_RE = /^((?:\d+\.)*\d+)\.?\s+(\S.*)$/;
const ROMAN_HEAD_RE = /^([IVX]{1,5})\.\s+(\S.*)$/;
const LETTER_HEAD_RE = /^([A-Z])(?:\.\s+|\s+(?=[A-Z]))(\S.*)$/;
const APPENDIX_HEAD_RE = /^(?:Appendix|APPENDIX|Annex|ANNEX)\s+([A-Z](?:\.\d+)*)(?:[.:—–-]\s*|\s+|$)(.*)$/;
const TOC_LINE_RE = /(?:\.\s?){4,}\s*(?:\d+|[ivxlc]+)\s*$|\s(?:\d{1,4}|[ivxlc]{1,5})$/i;
const PAGE_NUM_RE = /^(?:page\s+)?(?:[-–—]\s*)?(?:\d{1,4}|[ivxlc]{1,6})(?:\s*[-–—])?(?:\s*(?:of|\/)\s*\d{1,4})?$/i;
const CJK_RE = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const MATH_CHAR_RE = /[\u0391-\u03a9\u03b1-\u03c9\u2200-\u22ff\u2190-\u21ff\u27e8-\u27ef∑∏∫√∞≈≠≤≥±×÷′″\u{1d400}-\u{1d7ff}]/gu;
const SENT_END_RE = /[.!?:;]["'”’)\]]*$/;

const round = (v, step = 0.5) => Math.round(v / step) * step;
const sum = (arr, fn = (x) => x) => arr.reduce((a, x) => a + fn(x), 0);
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';

// 重み付きの最頻値
function mode(entries) {
  const m = new Map();
  for (const [k, w] of entries) m.set(k, (m.get(k) || 0) + w);
  let best = null;
  let bestW = -1;
  for (const [k, w] of m) {
    if (w > bestW) {
      best = k;
      bestW = w;
    }
  }
  return best;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))];
}

// ---------- 入口 ----------

export function layoutPdf(data, options = {}) {
  const ctx = makeContext(data, options);
  // ページごとに行を組み立て、読み順に並べる
  const prepared = data.pages.map((p, i) => preparePage(p, i, ctx));
  decideGutters(prepared, ctx);
  const pages = prepared.map((pp) => buildPageLines(pp, ctx));
  removeRunningLines(pages, ctx);
  ctx.bodyBox = bodyBoxes(pages);
  ctx.pageLines = pages.map((pg) => pg.lines);
  computeGeometry(pages, ctx);
  matchOutline(pages, ctx);
  let blocks = [];
  pages.forEach((pg) => {
    blocks.push(...pageBlocks(pg, ctx));
  });
  const doc = assemble(blocks, ctx);
  return doc;
}

function makeContext(data, options) {
  const fonts = data.fonts || [];
  const elems = data.elems || [];
  const sizeVotes = [];
  const fontVotes = [];
  const page0 = data.pages[0];
  for (const p of data.pages) {
    for (const it of p.items) {
      if (it.a) continue;
      const n = it.s.trim().length;
      sizeVotes.push([round(it.h), n]);
    }
  }
  const bodySize = mode(sizeVotes) || 10;
  const titleSize = Math.max(0, ...(page0?.items || []).filter((it) => it.y < page0.h * 0.5 && it.s.trim().length > 1).map((it) => it.h));
  for (const p of data.pages) {
    for (const it of p.items) if (!it.a && Math.abs(it.h - bodySize) < 0.6) fontVotes.push([it.f, it.s.trim().length]);
  }
  return {
    data,
    options,
    fonts,
    elems,
    // 1 ページ目の上半分でいちばん大きい文字 (題名)。本文と変わらない大きさなら題名とみなさない
    titleSize: titleSize >= bodySize * 1.25 ? titleSize : Infinity,
    repeated: repeatedBoxes(data),
    tagged: elems.length > 0,
    bodySize,
    bodyFont: mode(fontVotes),
    lineGap: bodySize * 1.2,
    ids: new Set(),
    refTags: new Set(),
    numPages: data.pages.length,
    outlineHits: new Map(),
  };
}

// ---------- タグ (Tagged PDF) ----------

function roleChain(ctx, e) {
  const chain = [];
  for (let k = e; k !== undefined && k >= 0 && chain.length < 12; k = ctx.elems[k]?.p) chain.push({ r: ctx.elems[k].r, e: k });
  return chain;
}

// 行やブロックの役割を、構造要素の祖先から決める
function tagRole(ctx, e) {
  if (!ctx.tagged || e === undefined) return null;
  for (const { r, e: id } of roleChain(ctx, e)) {
    if (/^H[1-6]?$/.test(r) || r === 'Title') return { kind: 'heading', level: r === 'Title' ? 0 : Number(r.slice(1)) || 0, e: id };
    if (r === 'TOC' || r === 'TOCI') return { kind: 'toc', e: id };
    if (r === 'Caption') return { kind: 'caption', e: id };
    if (r === 'TD' || r === 'TH') return { kind: 'cell', e: id };
    if (r === 'LI') return { kind: 'li', e: id };
    if (r === 'Code') return { kind: 'code', e: id };
    if (r === 'Note' || r === 'FENote') return { kind: 'note', e: id };
    if (r === 'BibEntry') return { kind: 'ref', e: id };
    if (r === 'Figure' || r === 'Formula') return { kind: 'figure', e: id };
    if (r === 'P' || r === 'BlockQuote' || r === 'Quote') return { kind: 'p', e: id };
  }
  return null;
}

// ---------- 行の組み立て ----------

function isMono(ctx, f) {
  return (ctx.fonts[f]?.family || '') === 'monospace';
}

// ベースラインの近い文字をまとめて「行の候補」にする。上付き・下付き文字は隣の行に吸収する
function buildRows(items) {
  const sorted = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    let row = null;
    for (let k = rows.length - 1; k >= 0 && k >= rows.length - 3; k--) {
      const r = rows[k];
      if (Math.abs(r.y - it.y) <= 0.2 * Math.max(r.h, it.h)) {
        row = r;
        break;
      }
    }
    if (!row) {
      row = { y: it.y, h: it.h, items: [] };
      rows.push(row);
    }
    row.items.push(it);
    if (it.h > row.h) row.h = it.h;
  }
  // 上付き・下付き (脚注番号、著者の所属番号、数式の添字) を、隣接する本体の行に移す
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const keep = [];
    for (const it of r.items) {
      let target = null;
      for (const k of [i + 1, i - 1, i + 2, i - 2]) {
        const n = rows[k];
        if (!n || n === r || !n.items.length) continue;
        if (it.h > n.h * 0.85) continue;
        const dy = it.y - n.y;
        if (dy < -0.65 * n.h || dy > 0.45 * n.h) continue;
        const near = n.items.some((m) => (it.x >= m.x + m.w - 0.3 * n.h && it.x <= m.x + m.w + 0.8 * n.h) || (it.x + it.w >= m.x - 0.8 * n.h && it.x + it.w <= m.x + 0.3 * n.h));
        // 脚注の先頭の記号は、字下げの分だけ本文から離れていることがある
        const first = Math.min(...n.items.map((m) => m.x));
        const mark = /^[*∗†‡§¶\d]{1,2}$/.test(it.s.trim()) && it.y < n.y && it.x + it.w <= first && first - it.x - it.w < 1.6 * n.h;
        if (near || mark) {
          target = n;
          break;
        }
      }
      if (target) {
        it.sup = it.y < target.y ? 1 : 0;
        it.sub = it.y > target.y ? 1 : 0;
        target.items.push(it);
      } else keep.push(it);
    }
    r.items = keep;
  }
  // 文中の分数の分子・分母 (行の上下に少しずれた短い断片) も、すぐ隣の行に入れる
  const live = rows.filter((r) => r.items.length);
  const extent = (r) => [Math.min(...r.items.map((it) => it.x)), Math.max(...r.items.map((it) => it.x + it.w))];
  for (let i = 0; i < live.length; i++) {
    const r = live[i];
    const [x0, x1] = extent(r);
    if (x1 - x0 > r.h * 6) continue;
    for (const k of [i - 1, i + 1]) {
      const n = live[k];
      if (!n || !n.items.length || r.h > n.h * 1.05 || Math.abs(r.y - n.y) > n.h * 0.8) continue;
      const near = n.items.some((m) => x0 < m.x + m.w + n.h && x1 > m.x - n.h);
      if (!near) continue;
      for (const it of r.items) {
        it.sup = r.y < n.y ? 1 : 0;
        it.sub = r.y > n.y ? 1 : 0;
        n.items.push(it);
      }
      r.items = [];
      break;
    }
  }
  return live.filter((r) => r.items.length);
}

// ページ中央付近の縦の空白 (段間) を探す。見つかれば [左端, 右端]
function findGutter(rows, page, ctx) {
  const W = page.w;
  const bin = 2;
  const n = Math.ceil(W / bin);
  const cover = new Array(n).fill(0);
  let counted = 0;
  for (const r of rows) {
    const body = r.items.filter((it) => !it.sup && !it.sub && it.h > ctx.bodySize * 0.75 && it.h < ctx.bodySize * 1.3);
    if (!body.length) continue;
    counted++;
    const seen = new Set();
    for (const it of body) {
      for (let b = Math.max(0, Math.floor(it.x / bin)); b <= Math.min(n - 1, Math.floor((it.x + it.w) / bin)); b++) seen.add(b);
    }
    seen.forEach((b) => cover[b]++);
  }
  if (counted < 8) return null;
  // 中央付近で被覆が両側の 3 割以下に落ち込む谷を探す (題名など段をまたぐ行があるので 0 にはならない)
  const lo = Math.floor((W * 0.3) / bin);
  const hi = Math.ceil((W * 0.7) / bin);
  const flank = (a, b) => Math.max(0, ...cover.slice(Math.max(0, a), Math.min(n, b)));
  let best = null;
  for (let b = lo; b <= hi; b++) {
    const leftMax = flank(Math.floor((W * 0.12) / bin), b);
    const rightMax = flank(b + 1, Math.ceil((W * 0.88) / bin));
    const limit = Math.max(1, Math.min(leftMax, rightMax) * 0.3);
    if (cover[b] > limit || Math.min(leftMax, rightMax) < counted * 0.3) continue;
    let s = b;
    let e = b;
    while (s - 1 >= 0 && cover[s - 1] <= limit) s--;
    while (e + 1 < n && cover[e + 1] <= limit) e++;
    const width = (e - s + 1) * bin;
    const depth = sum(cover.slice(s, e + 1)) / (e - s + 1);
    if (width >= 4 && width <= W * 0.2 && (!best || depth < best.depth || (depth === best.depth && width > best.width))) best = { s, e, width, depth };
    b = e;
  }
  if (!best) return null;
  return [best.s * bin, (best.e + 1) * bin];
}

function supText(s) {
  const t = s.trim();
  if (!t) return '';
  if ([...t].every((c) => SUP_MAP[c])) return [...t].map((c) => SUP_MAP[c]).join('');
  return t;
}

// 行内の文字列を、隙間に応じて空白を入れながらつなぐ
function makeLine(items, pageIndex, col, ctx) {
  items.sort((a, b) => a.x - b.x);
  const main = items.filter((it) => !it.sup && !it.sub);
  const base = main.length ? main : items;
  const size = mode(base.map((it) => [round(it.h), it.s.length])) || base[0].h;
  const font = mode(base.map((it) => [it.f, it.s.length]));
  const y = mode(base.map((it) => [round(it.y, 0.5), it.s.length]));
  let text = '';
  let prevEnd = null;
  let gaps = 0;
  let wide = 0;
  const cells = [[]];
  for (const it of items) {
    let s = it.sup ? supText(it.s) : it.s;
    if (prevEnd !== null) {
      const gap = it.x - prevEnd;
      // 行頭の箇条書き記号・番号の後の空きは、表の列の区切りとは数えない
      const marker = cells.length === 1 && /^\s*(?:[•◦▪▫‣⁃∙●○■□►▶➢➤✓✔❖◆◇–—\-*·\uf000-\uf0ff]|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]|\[[\w.+-]{1,20}\])\s*$/.test(text);
      if (gap > size * 0.8 && !marker) wide++;
      if (gap > size * 1.2 && !marker) {
        gaps++;
        cells.push([]);
      }
      const needSpace = !/\s$/.test(text) && !/^\s/.test(s);
      if (needSpace && !it.sup) {
        const cjk = CJK_RE.test(text.slice(-1)) && CJK_RE.test(s[0]);
        if (gap > size * (cjk ? 0.5 : 0.12)) text += ' ';
      }
    }
    text += s;
    cells[cells.length - 1].push(it);
    prevEnd = Math.max(prevEnd ?? -Infinity, it.x + it.w);
  }
  const chars = sum(base, (it) => it.s.length) || 1;
  const monoChars = sum(base.filter((it) => isMono(ctx, it.f)), (it) => it.s.length);
  const elem = mode(base.filter((it) => it.e !== undefined).map((it) => [it.e, it.s.length]));
  return {
    page: pageIndex,
    col,
    y,
    top: Math.min(y - size * 0.8, ...items.map((it) => it.y - it.h * 0.85)),
    bottom: Math.max(y + size * 0.25, ...items.map((it) => it.y + it.h * 0.25)),
    x0: Math.min(...items.map((it) => it.x)),
    x1: Math.max(...items.map((it) => it.x + it.w)),
    size,
    font,
    mono: monoChars / chars > 0.6,
    text: text.replace(/\s+/g, ' ').trim(),
    gaps,
    cells: cells.length,
    wide,
    elem: elem ?? undefined,
    art: base.every((it) => it.a),
  };
}

function preparePage(page, pageIndex, ctx) {
  const items = page.items.filter((it) => it.s && it.s.trim() !== '');
  const tables = (ctx.tagged ? takeTaggedTables(items, pageIndex, ctx) : []).filter((t) => {
    // 見出し行にしかタグがなく、縦の罫線が下の行へ続いている表は、文字だけの表にせず、罫線の範囲ごと 1 枚の図にする
    const below = (b) => b.y0 >= t.bottom && b.y0 < t.bottom + ctx.bodySize && b.y1 - b.y0 > ctx.bodySize && b.x1 - b.x0 < 3 && b.x0 > t.x0 - ctx.bodySize && b.x0 < t.x1 + ctx.bodySize;
    const partial = t.header.length + t.rows.length === 1 && (page.g || []).some(below);
    if (partial) t.items.forEach((it) => delete it.taken);
    delete t.items;
    return !partial;
  });
  const graphics = page.g ? takeGraphics(items, tables, page, pageIndex, ctx) : [];
  const rows = buildRows(items.filter((it) => !it.taken));
  return { page, pageIndex, tables, graphics, rows, gutter: findGutter(rows, page, ctx) };
}

// ---------- 図の範囲 (絵の位置から) ----------
// 線・塗り・画像の位置 (page.g) をまとめて図や表の範囲を決め、その中の文字を本文の流れから外す。
// 文字だけを見て段組や段落を組むと、1 枚の図がラベルごとの断片に分かれてしまうため

const touches = (a, b, gap = 0) => a.x0 <= b.x1 + gap && a.x1 >= b.x0 - gap && a.y0 <= b.y1 + gap && a.y1 >= b.y0 - gap;
const inBox = (b, x, y, pad = 0) => x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad;
const cx = (it) => it.x + it.w / 2;
const cy = (it) => it.y - it.h * 0.3;
const boxArea = (b) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);

function growBox(a, b) {
  a.x0 = Math.min(a.x0, b.x0);
  a.y0 = Math.min(a.y0, b.y0);
  a.x1 = Math.max(a.x1, b.x1);
  a.y1 = Math.max(a.y1, b.y1);
}

// 近い (gap 以内の) 範囲どうしを、変わらなくなるまでまとめる
function mergeBoxes(list, gap) {
  let out = list;
  for (let changed = true; changed; ) {
    changed = false;
    const next = [];
    for (const b of out) {
      const hit = next.find((o) => touches(o, b, gap));
      if (hit) {
        growBox(hit, b);
        hit.parts.push(...b.parts);
        changed = true;
      } else next.push({ ...b, parts: b.parts.slice() });
    }
    out = next;
  }
  return out;
}

// 多くのページの同じ位置にある絵 (ヘッダー・フッターの罫線やロゴ、余白の線)
function repeatedBoxes(data) {
  const counts = new Map();
  const key = (b) => [b.x0, b.y0, b.x1, b.y1].map(Math.round).join(',');
  for (const p of data.pages) new Set((p.g || []).map(key)).forEach((k) => counts.set(k, (counts.get(k) || 0) + 1));
  const need = Math.max(3, data.pages.length * 0.25);
  // 画像は、ページの中ほどにあっても (透かしなど) 同じ位置に繰り返すなら図ではない
  return (b, page) => (b.k !== 'p' || b.y1 < page.h * 0.1 || b.y0 > page.h * 0.9 || b.x1 < page.w * 0.1 || b.x0 > page.w * 0.9) && counts.get(key(b)) >= need;
}

const analysisRows = (items) => buildRows(items.map((it) => ({ ...it })));
const analysisLines = (items, pageIndex, ctx) => analysisRows(items).map((r) => makeLine(r.items, pageIndex, 'F', ctx));

// 行を大きな隙間で区切った断片 (段組が分かる前でも、左右の段の行を分けて見られる)
function analysisSegments(items, pageIndex, ctx) {
  const out = [];
  for (const r of analysisRows(items)) {
    const sorted = r.items.slice().sort((a, b) => a.x - b.x);
    let cur = [];
    let end = -Infinity;
    for (const it of sorted) {
      if (cur.length && it.x - end > r.h * 0.9) {
        out.push(makeLine(cur, pageIndex, 'F', ctx));
        cur = [];
      }
      cur.push(it);
      end = Math.max(end, it.x + it.w);
    }
    if (cur.length) out.push(makeLine(cur, pageIndex, 'F', ctx));
  }
  return markCaptions(out);
}

const captionText = (s) => CAPTION_LINE_RE.test(s) || (CAPTION_RE.test(s) && s.length > 24);

// キャプションの 1 行目に印を付ける。段落の途中の行がたまたま "Figure 2." で始まることもあるので、すぐ上に文章の行があるものは除く
function markCaptions(lines) {
  for (const l of lines) {
    if (l.kind || !captionText(l.text)) continue;
    l.cap = !lines.some((p) => !p.kind && p.y < l.y && l.y - p.y < l.size * 1.45 && Math.abs(p.size - l.size) < 0.3 && p.x0 < l.x1 && p.x1 > l.x0 && wordCount(p.text) >= 3);
  }
  return lines;
}
// 語の数。空白で区切らない日本語などは 3 文字を 1 語と数える
const wordCount = (s) => s.split(/\s+/).filter((w) => /^[A-Za-z][A-Za-z,.;:'’()-]*$/.test(w)).length + Math.floor([...s].filter((c) => CJK_RE.test(c)).length / 3);

function takeGraphics(items, tables, page, pageIndex, ctx) {
  const free = items.filter((it) => !it.taken);
  const pageBox = page.w * page.h;
  const boxes = page.g.filter((b) => {
    if (boxArea(b) > pageBox * 0.75 || ctx.repeated(b, page)) return false;
    // タグ付きの表 (文字を取り出して表にする) の罫線や塗り
    return !tables.some((t) => inBox({ x0: t.x0, x1: t.x1, y0: t.top, y1: t.bottom }, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, ctx.bodySize * 1.5));
  });
  if (!boxes.length) return [];
  const segs = analysisSegments(free, pageIndex, ctx);
  // 文の一部に付いた飾り (リンクの下線、文中のコードの背景色など)。表の罫線は文字から離れていて、セルの背景色は文字全体を囲む
  const decoration = (b) =>
    b.k === 'p' &&
    b.y1 - b.y0 < ctx.bodySize * 2 &&
    segs.some((l) => {
      if (b.y1 - b.y0 < 2) return b.y0 >= l.y - 0.5 && b.y1 <= l.y + l.size * 0.28 && b.x0 >= l.x0 - 2 && b.x1 <= l.x1 + 2;
      const mid = l.y - l.size * 0.3;
      return b.y0 < mid && b.y1 > mid && b.x0 < l.x1 && b.x1 > l.x0 && (l.x0 < b.x0 - l.size || l.x1 > b.x1 + l.size) && wordCount(l.text) >= 3;
    });
  let regions = mergeBoxes(boxes.filter((b) => !decoration(b)).map((b) => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, parts: [b] })), 3);
  regions = joinRules(regions, free, segs, pageIndex, ctx);
  regions = regions.flatMap((r) => splitAtCaptions(r, segs, ctx));

  const out = [];
  for (const r of regions) {
    // 図の枠の端に重なったキャプションは、図に含めない
    for (const l of segs) {
      const edge = (r.y1 - r.y0) * 0.15;
      if (!l.cap || !inBox(r, (l.x0 + l.x1) / 2, l.y - l.size * 0.3)) continue;
      if (l.top > r.y1 - edge) r.y1 = l.top;
      else if (l.bottom < r.y0 + edge) r.y0 = l.bottom;
    }
    const inside = free.filter((it) => !it.taken && inBox(r, cx(it), cy(it), 1));
    // 小さな絵 (行の中の記号や罫線) は図にしない。ただし、文字を持たない横長の画像は、1 行分の高さでも載せる (太字の行を画像にした PDF がある)
    const strip = !inside.length && r.parts.some((p) => p.k === 'i' && p.y1 - p.y0 > ctx.bodySize * 0.7 && p.x1 - p.x0 > ctx.bodySize * 8);
    if (!strip && (r.y1 - r.y0 < ctx.bodySize * 1.8 || r.x1 - r.x0 < ctx.bodySize * 3)) continue;
    const own = analysisLines(inside, pageIndex, ctx);
    if (!isFigure(r, inside, own, segs, ctx, pageIndex)) continue;
    inside.forEach((it) => {
      it.taken = true;
    });
    out.push({ kind: 'graphic', page: pageIndex, x0: r.x0, x1: r.x1, top: r.y0, bottom: r.y1, y: r.y0, size: ctx.bodySize, text: '', lines: own });
  }
  return out;
}

// 列に分かれた行か。本文の行の語間より広い隙間が 2 つ以上あれば、詰まった表の行とみなす
const tableRow = (l) => l.cells >= 2 || l.wide >= 2;
// 2 列目以降のセルだけの行 (左端が表の左端から大きく離れている行) か。本文の段落は左端から始まる
const innerCell = (l, x0, width) => l.x0 > x0 + width * 0.12;

// 表の横罫線をつなぐ: 左右の端がそろった罫線の間に、表の行 (列に分かれた行や小さい字の行) だけがあれば 1 つの範囲にする
function joinRules(regions, items, segs, pageIndex, ctx) {
  const list = regions.slice().sort((a, b) => a.y0 - b.y0);
  const minW = ctx.bodySize * 6;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a || a.x1 - a.x0 < minW) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b || b.y0 < a.y1 || Math.abs(a.x0 - b.x0) > 4 || Math.abs(a.x1 - b.x1) > 4) continue;
      const gap = { x0: a.x0, x1: a.x1, y0: a.y1, y1: b.y0 };
      const between = analysisLines(items.filter((it) => inBox(gap, cx(it), cy(it), 1)), pageIndex, ctx);
      const width = a.x1 - a.x0;
      const ruled = (r) => r.parts.some((p) => p.y1 - p.y0 < 3 && p.x1 - p.x0 > width * 0.9);
      if (!between.length || !ruled(a) || !ruled(b) || segs.some((l) => l.cap && inBox(gap, (l.x0 + l.x1) / 2, l.y))) break;
      // 罫線の間が大きく空いていれば、別の表の罫線
      const ys = [a.y1, ...between.map((l) => l.y), b.y0];
      if (ys.some((y, k) => k && y - ys[k - 1] > ctx.bodySize * 4)) break;
      const cells = between.filter((l) => tableRow(l) || innerCell(l, a.x0, width) || l.size < ctx.bodySize * 0.88 || (l.x1 - l.x0 < width * 0.5 && l.text.length < 40));
      const prose = between.filter((l) => !cells.includes(l) && wordCount(l.text) >= 8);
      const captioned = captionNear(a, segs, ctx, 'above', /^(Table|Algorithm|表)/i);
      if ((cells.length < between.length * 0.6 || prose.length > between.length * 0.25) && !captioned) break;
      growBox(a, b);
      a.parts.push(...b.parts);
      list[j] = null;
    }
  }
  return mergeBoxes(list.filter(Boolean), 0);
}

// 範囲のすぐ上・下にあるキャプションの行
function captionNear(r, segs, ctx, side, re = /./) {
  const L = ctx.bodySize * 1.2;
  return segs.some((l) => {
    if (!l.cap || !re.test(l.text) || l.x1 < r.x0 || l.x0 > r.x1) return false;
    if (side !== 'below' && l.bottom <= r.y0 + 3 && r.y0 - l.bottom < L * 2) return true;
    return side !== 'above' && l.top >= r.y1 - 3 && l.top - r.y1 < L * 2;
  });
}

// 線で囲んだ範囲にキャプションの行が入っているとき (上下の罫線の間に題名を置くアルゴリズムなど) は、キャプションの上と下に分ける
function splitAtCaptions(r, segs, ctx) {
  if (r.parts.some((p) => p.k !== 'p' && boxArea(p) > boxArea(r) * 0.5)) return [r];
  const inside = segs.filter((l) => inBox(r, (l.x0 + l.x1) / 2, l.y - l.size * 0.3));
  const cap = inside.find((l) => l.cap && l.size >= ctx.bodySize * 0.85);
  if (!cap) return [r];
  // キャプションが何行か続くときは最後の行まで
  let bottom = cap.bottom;
  let last = cap;
  for (const l of inside) {
    if (l.y > last.y && l.y - last.y < cap.size * 1.4 && Math.abs(l.size - cap.size) < 0.3 && last.x1 > r.x1 - (r.x1 - r.x0) * 0.15) {
      bottom = l.bottom;
      last = l;
    }
  }
  const cut = (y0, y1) => {
    const parts = r.parts.filter((p) => (p.y0 + p.y1) / 2 >= y0 && (p.y0 + p.y1) / 2 <= y1);
    if (!parts.length) return [];
    const box = { ...parts[0], parts };
    parts.forEach((p) => growBox(box, p));
    box.y0 = Math.max(box.y0, y0);
    box.y1 = Math.min(box.y1, y1);
    return [box];
  };
  return [...cut(r.y0, cap.top), ...cut(bottom, r.y1).flatMap((b) => splitAtCaptions(b, segs, ctx))];
}

// 絵のある範囲が図・表か。本文の装飾 (下線、文字の背景、段落を囲む枠) なら文字のまま読めるように false にする
function isFigure(r, items, own, segs, ctx, pageIndex) {
  const W = r.x1 - r.x0;
  const media = r.parts.filter((p) => p.k !== 'p');
  const hasMedia = media.some((p) => boxArea(p) > boxArea(r) * 0.2);
  // 1 ページ目の題名を含む飾りや、キャプションのない表紙の飾りは図にしない
  if (pageIndex === 0 && (items.some((it) => it.h >= ctx.titleSize - 0.1) || (own.length && !segs.some((l) => l.cap)))) return false;
  if (!own.length) return hasMedia || r.parts.length >= 3;

  const prose = own.filter((l) => !tableRow(l) && !(!hasMedia && innerCell(l, r.x0, W)) && !l.mono && l.size >= ctx.bodySize * 0.92 && wordCount(l.text) >= 5 && l.x1 - l.x0 > W * 0.55 && (!hasMedia || l.font === ctx.bodyFont));
  if (prose.length > own.length * 0.5) return false;
  if (hasMedia) return true;

  // 段落の一部だけに掛かる飾り: 範囲の外まで文字が続いている
  const spill = own.filter((l) => segs.some((o) => Math.abs(o.y - l.y) < 1 && o.x0 < l.x1 && o.x1 > l.x0 && (o.x0 < r.x0 - ctx.bodySize || o.x1 > r.x1 + ctx.bodySize)));
  if (spill.length >= own.length * 0.5) return false;

  const mono = own.filter((l) => l.mono).length > own.length * 0.5;
  const frame = r.parts.every((p) => p.x1 - p.x0 > W * 0.9 || (p.x1 - p.x0 < 3 && (p.x0 - r.x0 < 3 || r.x1 - p.x1 < 3)));
  if (frame) {
    if (mono) return false;
    if (captionNear(r, segs, ctx, 'both', /^(Table|Algorithm|表)/i)) return true;
    // 仕切りの罫線がなく、背景を塗っただけの帯や箱 (見出しの帯、囲み記事) は、中が列に分かれていなければ文字のまま読む
    const H = r.y1 - r.y0;
    const ruled = r.parts.some((p) => p.x1 - p.x0 > W * 0.9 && p.y1 - p.y0 < 3 && p.y0 - r.y0 > H * 0.08 && r.y1 - p.y1 > H * 0.08);
    const filled = r.parts.some((p) => p.x1 - p.x0 > W * 0.9 && p.y1 - p.y0 >= 3);
    const rows = own.filter(tableRow).length;
    if (!ruled && (!rows || (filled && (own.length < 3 || rows < own.length * 0.5)))) return false;
    return own.filter((l) => tableRow(l) || innerCell(l, r.x0, W) || (l.size < ctx.bodySize * 0.85 && wordCount(l.text) < 6)).length >= own.length * 0.5;
  }
  return !mono || captionNear(r, segs, ctx, 'both', /^(Fig|Table|Exhibit|[図表])/i);
}

// 1 段組のページで、図・キャプションと、ほかの図・キャプション・本文が左右に並んでいる帯を探す。
// 帯の中だけを 2 段組とみなして左右に分ける。返り値: [{ y0, y1, x }]  x は左右の境目
function sideBySide(rows, graphics, pageIndex, ctx) {
  // 2 つのキャプションが狭い間隔で左右に並ぶときの、右のキャプションの左端
  let pair = null;
  const units = rows.flatMap((r) => {
    const segs = [];
    let cur = [];
    let end = -Infinity;
    if (pair && r.y - pair.y > r.h * 1.6) pair = null;
    const second = r.items.find((it) => CAPTION_LINE_RE.test(it.s) && r.items.some((o) => o.x < it.x && CAPTION_LINE_RE.test(o.s)));
    if (second) pair = { x: second.x, y: r.y };
    else if (pair && r.items.some((it) => Math.abs(it.x - pair.x) < 2)) pair.y = r.y;
    for (const it of r.items.slice().sort((a, b) => a.x - b.x)) {
      if (cur.length && it.x - end > (pair && Math.abs(it.x - pair.x) < 2 ? r.h * 0.2 : r.h * 0.9)) {
        segs.push(cur);
        cur = [];
      }
      cur.push(it);
      end = Math.max(end, it.x + it.w);
    }
    segs.push(cur);
    return segs.map((items) => makeLine(items, pageIndex, 'F', ctx));
  });
  markCaptions(units);
  units.push(...graphics);
  units.sort((a, b) => a.top - b.top);
  const L = ctx.bodySize * 1.2;
  const text = (u) => u.kind !== 'graphic' && (u.cap || wordCount(u.text) >= 4);
  const bands = [];
  for (const u of units) {
    if (!u.cap && u.kind !== 'graphic') continue;
    if (bands.some((b) => u.top < b.y1 && u.bottom > b.y0)) continue;
    // 左右に並ぶ相手: どちらかがキャプションか、図の横の文章
    const v = units.find((o) => o !== u && text(o) && o.top < u.bottom - 1 && o.bottom > u.top + 1 && (o.x0 > u.x1 + 4 || o.x1 < u.x0 - 4));
    if (!v) continue;
    const [left, right] = u.x0 < v.x0 ? [u, v] : [v, u];
    const st = { lo: left.x1, hi: right.x0, members: [] };
    // 境目の空白をまたぐものが現れるまで、上下に広げる
    const add = (o) => {
      const lo = o.x0 + o.x1 < st.lo + st.hi ? Math.max(st.lo, o.x1) : st.lo;
      const hi = o.x0 + o.x1 < st.lo + st.hi ? st.hi : Math.min(st.hi, o.x0);
      if (hi - lo < 4) return false;
      Object.assign(st, { lo, hi });
      st.members.push(o);
      return true;
    };
    const start = units.filter((o) => o.top < Math.max(u.bottom, v.bottom) && o.bottom > Math.min(u.top, v.top));
    if (!start.every(add)) continue;
    let y0 = Math.min(...st.members.map((o) => o.top));
    let y1 = Math.max(...st.members.map((o) => o.bottom));
    for (const o of units.filter((o) => o.top >= y1 - 1 && !st.members.includes(o))) {
      if (o.top - y1 > L * (o.kind === 'graphic' ? 2.5 : 1.5) || !add(o)) break;
      y1 = Math.max(y1, o.bottom);
    }
    for (const o of units.filter((o) => o.bottom <= y0 + 1 && !st.members.includes(o)).sort((a, b) => b.bottom - a.bottom)) {
      if (y0 - o.bottom > L * (o.kind === 'graphic' ? 2.5 : 1.5) || !add(o)) break;
      y0 = Math.min(y0, o.top);
    }
    // 片側にしか文字のない端の行 (帯の後の見出しなど) は、その側の行の続きでなければ外す
    const x = (st.lo + st.hi) / 2;
    const side = (o) => (o.x0 + o.x1) / 2 < x;
    const a = st.members.filter(side);
    const b = st.members.filter((o) => !side(o));
    const tail = (mine, other) => {
      let end = Math.min(Math.max(...mine.map((o) => o.bottom)), Math.max(...other.map((o) => o.bottom)));
      for (const o of mine.slice().sort((p, q) => p.top - q.top)) if (o.bottom > end && o.top - end < ctx.bodySize * 0.6) end = o.bottom;
      return end;
    };
    const head = (mine, other) => {
      let begin = Math.max(Math.min(...mine.map((o) => o.top)), Math.min(...other.map((o) => o.top)));
      for (const o of mine.slice().sort((p, q) => q.top - p.top)) if (o.top < begin && begin - o.bottom < ctx.bodySize * 0.6) begin = o.top;
      return begin;
    };
    bands.push({ y0: Math.min(head(a, b), head(b, a)) - 0.5, y1: Math.max(tail(a, b), tail(b, a)) + 0.5, x });
  }
  return bands;
}

// 行の並びができた後の仕上げ: 図の横や間に残ったラベルを図に含め、1 つのキャプションに付く複数の絵を 1 枚の図にまとめる
function mergeGraphicLines(lines, gutter, ctx) {
  let out = markCaptions(lines);
  const L = ctx.bodySize * 1.2;
  const sameCol = (a, b) => a.col === b.col || a.col === 'F' || b.col === 'F';
  const absorb = (g, o) => {
    if (o.kind === 'graphic') g.lines.push(...o.lines);
    else g.lines.push(o);
    g.lines.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    g.x0 = Math.min(g.x0, o.x0);
    g.x1 = Math.max(g.x1, o.x1);
    g.top = Math.min(g.top, o.top);
    g.bottom = Math.max(g.bottom, o.bottom);
    g.y = g.top;
    if (o.col === 'F' || o.col !== g.col) g.col = 'F';
    out = out.filter((l) => l !== o);
  };
  const beside = () => {
    for (let k = 0; k < out.length; k++) {
      const g = out[k];
      if (g.kind !== 'graphic') continue;
      const near = out.filter((l) => l !== g && l.kind !== 'table' && sameCol(l, g) && (l.kind === 'graphic' ? l.top < g.bottom && l.bottom > g.top : l.y - l.size * 0.3 > g.top - 1 && l.y - l.size * 0.3 < g.bottom + 1));
      const text = near.filter((l) => l.kind !== 'graphic');
      // 文章が横に回り込んでいる図は、図の幅だけを切り出す
      const wrapped = text.some((l) => l.cap || wordCount(l.text) >= 5);
      if (wrapped) g.tight = true;
      const take = near.filter((l) => l.kind === 'graphic' || !wrapped);
      if (take.length) {
        take.forEach((l) => absorb(g, l));
        return true;
      }
    }
    return false;
  };
  while (beside());

  // キャプションから上 (下) へ、絵と短いラベルが続くところまでを 1 枚にする
  const titles = new Set((ctx.data.outline || []).filter((o) => out[0] && o.p === out[0].page).map((o) => normTitle(o.t)));
  const headed = (l) => /^(?:[1-9]\d?|[A-Z])(?:\.\d{1,2})+\.?\s+[A-Z]/.test(l.text) || (l.text.length > 3 && titles.has(normTitle(l.text)));
  const label = (l) => l.text.length < 140 && !headed(l) && (/^\(?[a-z]\)\s/.test(l.text) || ((l.size < ctx.bodySize * 0.85 || l.cells >= 2 || wordCount(l.text) < 5) && !SENT_END_RE.test(l.text)));
  const groupFrom = (c, dir) => {
    const scope = out.filter((l) => l !== c && (c.col === 'F' || sameCol(l, c)) && (dir < 0 ? l.bottom <= c.top + 3 : l.top >= c.bottom - 3));
    scope.sort((a, b) => (dir < 0 ? b.bottom - a.bottom : a.top - b.top));
    let edge = dir < 0 ? c.top : c.bottom;
    let from = 0;
    if (dir > 0) {
      // キャプションの 2 行目以降を飛ばす
      while (scope[from] && !scope[from].kind && scope[from].top - edge < c.size * 0.5 && Math.abs(scope[from].size - c.size) < 0.3) edge = scope[from++].bottom;
    }
    const group = [];
    let count = 0;
    for (const l of scope.slice(from)) {
      const gap = dir < 0 ? edge - l.bottom : l.top - edge;
      if (gap > L * 3 || l.kind === 'table') break;
      if (l.kind !== 'graphic' && (l.cap || !label(l))) break;
      group.push(l);
      if (l.kind === 'graphic') count = group.length;
      edge = dir < 0 ? Math.min(edge, l.top) : Math.max(edge, l.bottom);
    }
    return group.slice(0, count);
  };
  for (const c of out.filter((l) => l.cap)) {
    const sides = [groupFrom(c, -1), groupFrom(c, 1)];
    for (const k of [0, 1]) {
      let members = sides[k];
      if (members.length < 2 || !out.includes(c) || members.some((l) => !out.includes(l))) continue;
      // 別のキャプションが付いた絵はまとめない。このキャプションの反対側にも絵があれば、こちら側は別のキャプションの絵とみなす。
      // 絵の並びの両端にキャプションがあれば (上にある表の題名と、下にある図の題名など)、間がいちばん空いたところで分ける
      const others = out.filter((l) => l.cap && l !== c && members.some((m) => l.x0 < m.x1 && l.x1 > m.x0 && l.top - m.bottom < L * 2 && m.top - l.bottom < L * 2));
      if (sides[1 - k].length && others.length) continue;
      const far = others.find((l) => groupFrom(l, k ? 1 : -1).length === 0 && groupFrom(l, k ? -1 : 1).length);
      if (far) {
        const gaps = members.map((m, i) => (i ? (k ? m.top - Math.max(...members.slice(0, i).map((o) => o.bottom)) : Math.min(...members.slice(0, i).map((o) => o.top)) - m.bottom) : -Infinity));
        members = members.slice(0, gaps.indexOf(Math.max(...gaps)));
        if (members.length < 2) continue;
      }
      const g = members.find((l) => l.kind === 'graphic');
      members.filter((l) => l !== g).forEach((l) => absorb(g, l));
      if (c.col === 'F' && gutter && g.x0 < gutter[0] && g.x1 > gutter[1]) g.col = 'F';
    }
  }
  while (beside());
  return out;
}

// 段間が見つかったページが少ない (1 段組の文書で、表などが偶然谷を作った) 場合は使わない。
// 2 段組の文書なら、谷が見つからなかったページにも文書全体の段間を当てはめる (全幅の表がある頁など)
function decideGutters(prepared, ctx) {
  const withText = prepared.filter((pp) => pp.rows.length >= 8);
  const found = withText.filter((pp) => pp.gutter);
  if (!found.length || found.length < withText.length * 0.3) {
    prepared.forEach((pp) => {
      pp.gutter = null;
    });
    return;
  }
  const center = mode(found.map((pp) => [round((pp.gutter[0] + pp.gutter[1]) / 2, 4), 1]));
  const typical = found.find((pp) => Math.abs((pp.gutter[0] + pp.gutter[1]) / 2 - center) <= 4).gutter;
  for (const pp of prepared) {
    if (pp.gutter && Math.abs((pp.gutter[0] + pp.gutter[1]) / 2 - center) > 16) pp.gutter = null;
    if (!pp.gutter && pp.rows.length >= 8) {
      const crossing = pp.rows.filter((r) => r.items.some((it) => it.x < typical[0] - 1 && it.x + it.w > typical[1] + 1)).length;
      if (crossing < pp.rows.length * 0.5) pp.gutter = typical;
    }
  }
}

function buildPageLines(pp, ctx) {
  const { page, pageIndex, tables, graphics, rows, gutter } = pp;
  const lines = [];
  const bands = !gutter && graphics.length ? sideBySide(rows, graphics, pageIndex, ctx) : [];
  const bandAt = (y) => bands.find((b) => y > b.y0 && y < b.y1);
  for (const r of rows) {
    if (!gutter) {
      const band = bandAt(r.y - r.h * 0.3);
      if (band) {
        const left = r.items.filter((it) => cx(it) < band.x);
        const right = r.items.filter((it) => cx(it) >= band.x);
        if (left.length) lines.push(makeLine(left, pageIndex, 'L', ctx));
        if (right.length) lines.push(makeLine(right, pageIndex, 'R', ctx));
      } else lines.push(makeLine(r.items, pageIndex, 'F', ctx));
      continue;
    }
    const [gL, gR] = gutter;
    const mid = (gL + gR) / 2;
    const crossing = r.items.filter((it) => !it.sup && it.x < gL - 1 && it.x + it.w > gR + 1);
    let left = r.items.filter((it) => it.x + it.w / 2 < mid);
    let right = r.items.filter((it) => it.x + it.w / 2 >= mid);
    let span = crossing.length > 0;
    const maxEnd = Math.max(...r.items.map((it) => it.x + it.w));
    // 右の段から新しく始まる文字 (左の文字の続きではないもの) があるか
    const rightStarts = r.items.some((it) => {
      if (it.x < gR - 1) return false;
      const before = r.items.filter((o) => o !== it && o.x < it.x);
      return !before.length || it.x - Math.max(...before.map((o) => o.x + o.w)) > r.h * 0.5;
    });
    // (はみ出す行は左の段の左端付近から始まる。段間をまたいで中央に置かれた短い行は全幅の行)
    const minX = Math.min(...r.items.map((it) => it.x));
    if (minX < gL * 0.5 && maxEnd < gR + Math.min(r.h, ctx.bodySize * 1.2) * 2 && !rightStarts) {
      // 左の段の行が段間に少しはみ出しただけ
      span = false;
      left = r.items;
      right = [];
    } else if (span) {
      // 左の段からはみ出した長い URL など: はみ出した要素より右に、右の段の文字が離れて続いていれば 2 つに分ける
      const end = Math.max(...crossing.map((it) => it.x + it.w));
      // (はみ出した URL は右の段の文字と重なって描かれることもある)
      // 右の段の文字は段の左端 (段間の右端) から始まる
      const rightOnes = r.items.filter((it) => !crossing.includes(it) && it.x >= gR - 3 && (it.x > end + r.h || it.x < end - r.h));
      const rStart = rightOnes.length ? Math.min(...rightOnes.map((it) => it.x)) : 0;
      const overlaps = rightOnes.some((it) => it.x < end - r.h);
      if (rightOnes.length && (overlaps || Math.abs(rStart - gR) < 4) && crossing.every((it) => it.x < mid)) {
        span = false;
        // 重なった左右の文字を、それぞれの続き (直前の要素の終わりに近い方) に振り分ける
        left = [];
        right = [];
        let lEnd = -Infinity;
        let rEnd = null;
        for (const it of r.items.slice().sort((a, b) => a.x - b.x)) {
          const toLeft = it.x < rStart - 0.5 || crossing.includes(it) || (rEnd !== null && Math.abs(it.x - lEnd) < Math.abs(it.x - rEnd));
          if (toLeft) {
            left.push(it);
            lEnd = Math.max(lEnd, it.x + it.w);
          } else {
            right.push(it);
            rEnd = Math.max(rEnd ?? -Infinity, it.x + it.w);
          }
        }
      }
    } else if (left.length && right.length) {
      // 段間をまたぐ 1 行 (題名・全幅の図のキャプション): 左右の部分の隙間が狭ければ 1 行とみなす
      const lEnd = Math.max(...left.map((it) => it.x + it.w));
      const rStart = Math.min(...right.map((it) => it.x));
      if (rStart - lEnd < r.h * 0.6) span = true;
    }
    if (span) lines.push(makeLine(r.items, pageIndex, 'F', ctx));
    else {
      if (left.length) lines.push(makeLine(left, pageIndex, 'L', ctx));
      if (right.length) lines.push(makeLine(right, pageIndex, 'R', ctx));
    }
  }
  if (gutter) spanningTails(lines, gutter);
  for (const t of tables) lines.push(t);
  if (!graphics.length) return { index: pageIndex, w: page.w, h: page.h, gutter, lines: orderLines(lines, gutter) };
  for (const g of graphics) {
    g.col = 'F';
    if (gutter) {
      const left = Math.max(0, Math.min(g.x1, gutter[0]) - g.x0);
      const right = Math.max(0, g.x1 - Math.max(g.x0, gutter[1]));
      if (Math.min(left, right) < Math.max(left, right) * 0.15) g.col = left > right ? 'L' : 'R';
    } else {
      const band = bandAt((g.top + g.bottom) / 2);
      if (band) {
        g.col = (g.x0 + g.x1) / 2 < band.x ? 'L' : 'R';
        g.tight = true;
      }
    }
    lines.push(g);
  }
  return { index: pageIndex, w: page.w, h: page.h, gutter, lines: orderLines(mergeGraphicLines(lines, gutter, ctx), gutter || bands.length) };
}

// 全幅の段落 (キャプションなど) の最後の行は短く、左の段だけに収まることがある。上の行に続いていれば全幅の行とみなす
function spanningTails(lines, [, gR]) {
  const sorted = lines.slice().sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    const l = sorted[i];
    const p = sorted[i - 1];
    if (l.col !== 'L' || p.col !== 'F' || p.x1 < gR + (p.x1 - p.x0) * 0.3) continue;
    if (Math.abs(l.x0 - p.x0) > 2 || Math.abs(l.size - p.size) > 0.3 || l.y - p.y > p.size * 1.35) continue;
    if (sorted.some((o) => o.col === 'R' && o.top < l.bottom && o.bottom > l.top)) continue;
    l.col = 'F';
  }
}

// 読み順: 上から順に、全幅の行の帯と 2 段の帯を交互にたどり、2 段の帯は左の段 → 右の段の順に読む
function orderLines(lines, gutter) {
  const sorted = lines.slice().sort((a, b) => a.top - b.top || a.x0 - b.x0);
  if (!gutter) return sorted;
  const out = [];
  let band = [];
  const flush = () => {
    out.push(...band.filter((l) => l.col === 'L'), ...band.filter((l) => l.col === 'R'));
    band = [];
  };
  for (const l of sorted) {
    if (l.col === 'F') {
      flush();
      out.push(l);
    } else band.push(l);
  }
  flush();
  return out;
}

// Tagged PDF の表 (Table > TR > TD) を、セル単位で文字を集めて表にする
function takeTaggedTables(items, pageIndex, ctx) {
  const byTable = new Map();
  for (const it of items) {
    if (it.e === undefined) continue;
    const chain = roleChain(ctx, it.e);
    const cell = chain.find((c) => c.r === 'TD' || c.r === 'TH');
    if (!cell) continue;
    const row = chain.find((c) => c.r === 'TR');
    const table = chain.find((c) => c.r === 'Table');
    if (!row || !table) continue;
    it.taken = true;
    if (!byTable.has(table.e)) byTable.set(table.e, { rows: new Map(), items: [] });
    const t = byTable.get(table.e);
    t.items.push(it);
    if (!t.rows.has(row.e)) t.rows.set(row.e, new Map());
    const r = t.rows.get(row.e);
    if (!r.has(cell.e)) r.set(cell.e, { th: cell.r === 'TH', items: [] });
    r.get(cell.e).items.push(it);
  }
  const out = [];
  for (const t of byTable.values()) {
    const rows = [...t.rows.values()].map((cells) =>
      [...cells.values()]
        .map((c) => ({ th: c.th, x: Math.min(...c.items.map((it) => it.x)), text: cellText(c.items, ctx) }))
        .sort((a, b) => a.x - b.x),
    );
    const sortedRows = [...t.rows.values()].map((cells, i) => ({ i, y: Math.min(...[...cells.values()].flatMap((c) => c.items.map((it) => it.y))) }));
    sortedRows.sort((a, b) => a.y - b.y);
    const ordered = sortedRows.map((r) => rows[r.i]);
    const headerCount = ordered.length > 1 && ordered[0].every((c) => c.th) ? 1 : 0;
    const x0 = Math.min(...t.items.map((it) => it.x));
    const x1 = Math.max(...t.items.map((it) => it.x + it.w));
    const top = Math.min(...t.items.map((it) => it.y - it.h));
    const bottom = Math.max(...t.items.map((it) => it.y));
    out.push({
      kind: 'table',
      page: pageIndex,
      col: 'F',
      y: top,
      top,
      bottom,
      x0,
      x1,
      size: ctx.bodySize,
      text: '',
      header: ordered.slice(0, headerCount).map((r) => r.map((c) => c.text)),
      rows: ordered.slice(headerCount).map((r) => r.map((c) => c.text)),
      items: t.items,
    });
  }
  return out;
}

function cellText(items, ctx) {
  const rows = buildRows(items);
  return rows.map((r) => makeLine(r.items, 0, 'F', ctx).text).join(' ').replace(/\s+/g, ' ').trim();
}

// ---------- ヘッダー・フッターの除去 ----------

function removeRunningLines(pages, ctx) {
  const key = (t) => t.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  const counts = new Map();
  const candidates = (pg) => pg.lines.filter((l) => !l.kind && (l.top < pg.h * 0.1 || l.bottom > pg.h * 0.9));
  for (const pg of pages) {
    const seen = new Set();
    for (const l of candidates(pg)) seen.add(key(l.text));
    seen.forEach((k) => counts.set(k, (counts.get(k) || 0) + 1));
  }
  const need = Math.max(2, Math.ceil(pages.length * 0.25));
  for (const pg of pages) {
    const drop = new Set();
    for (const l of candidates(pg)) {
      if (l.art || PAGE_NUM_RE.test(l.text) || (pages.length >= 2 && counts.get(key(l.text)) >= need)) drop.add(l);
    }
    pg.lines = pg.lines.filter((l) => !drop.has(l) && !l.art);
  }
}

// ページごとの、本文 (文字と図) を置く範囲の上端と下端。前後に段落のない図の範囲を決めるのに使う。
// 図は画像なので文字として取り出せず、ページの先頭 (末尾) にある図は、そのページの文字の範囲に入らない。
// そのため、ほかのページで本文が始まる (終わる) 位置まで広げる
function bodyBoxes(pages) {
  const extent = (pg) => (pg.lines.length ? { top: Math.min(...pg.lines.map((l) => l.top)), bottom: Math.max(...pg.lines.map((l) => l.bottom)) } : null);
  const boxes = pages.map(extent);
  const filled = boxes.filter(Boolean);
  // 表紙や、章の終わりで余白の多いページに引きずられないよう、端から 1 割のところを取る
  const top = percentile(filled.map((b) => b.top), 0.1);
  const bottom = percentile(filled.map((b) => b.bottom), 0.9);
  return boxes.map((b, i) => (b ? { top: Math.min(b.top, top), bottom: Math.max(b.bottom, bottom) } : { top: 0, bottom: pages[i].h }));
}

// ---------- 段組の幾何 (左端・右端・行間) ----------

function computeGeometry(pages, ctx) {
  const gaps = [];
  const justified = [0, 0];
  const edges = { F: [], L: [], R: [] };
  for (const pg of pages) {
    pg.cols = {};
    for (const col of ['F', 'L', 'R']) {
      const ls = pg.lines.filter((l) => l.col === col && !l.kind);
      const body = ls.filter((l) => Math.abs(l.size - ctx.bodySize) < 0.6 && l.text.length > 20);
      if (!ls.length) continue;
      const left = body.length ? mode(body.map((l) => [round(l.x0, 1), 1])) : Math.min(...ls.map((l) => l.x0));
      const right = body.length ? percentile(body.map((l) => l.x1), 0.9) : Math.max(...ls.map((l) => l.x1));
      pg.cols[col] = { left, right, width: Math.max(1, right - left) };
      if (body.length >= 5) edges[col].push({ left, right });
      for (let i = 1; i < ls.length; i++) {
        const a = ls[i - 1];
        const b = ls[i];
        if (Math.abs(a.size - ctx.bodySize) < 0.6 && Math.abs(b.size - ctx.bodySize) < 0.6) {
          const d = b.y - a.y;
          if (d > 0 && d < ctx.bodySize * 2.5) gaps.push([round(d, 0.5), 1]);
          if (a.x1 > left + (right - left) * 0.5) justified[a.x1 >= right - ctx.bodySize * 0.6 ? 0 : 1]++;
        }
      }
    }
  }
  ctx.lineGap = mode(gaps) || ctx.bodySize * 1.2;
  ctx.justified = justified[0] > (justified[0] + justified[1]) * 0.6;
  // 文書全体での段の左端・右端 (本文の行が十分にあるページから)。行の少ないページの図の幅に使う
  ctx.colGeo = {};
  for (const [col, list] of Object.entries(edges)) {
    if (list.length) ctx.colGeo[col] = { left: mode(list.map((e) => [round(e.left, 1), 1])), right: percentile(list.map((e) => e.right), 0.5) };
  }
}

// ---------- しおり (アウトライン) と見出しの対応付け ----------

const norm = (s) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9\u3040-\u9fff]+/g, '');
// 見出し番号 ("3.2" "IV." "A." "A.4" "Appendix B") を除いて比べる
const normTitle = (s) => norm(s.replace(/^\s*(?:(?:\d+\.)*\d+\.?|[IVXLC]+\.|[A-Z](?:\.\d+)*\.?|(?:Appendix|Annex)\s+[A-Z](?:\.\d+)*[.:]?)\s+(?=\S)/i, ''));

function matchOutline(pages, ctx) {
  const outline = (ctx.data.outline || []).filter((o) => o.p >= 0 && o.p < pages.length);
  for (const o of outline) {
    const want = normTitle(o.t);
    if (!want) continue;
    const ok = (cand) => cand === want || (want.length >= 6 && cand.startsWith(want) && cand.length <= want.length * 1.15 + 2);
    const partial = (cand) => cand.length >= 3 && want.startsWith(cand) && cand.length >= want.length * 0.4;
    let hit = null;
    for (const pi of [o.p, o.p + 1]) {
      const pg = pages[pi];
      if (!pg) continue;
      for (let i = 0; i < pg.lines.length && !hit; i++) {
        const l = pg.lines[i];
        if (l.kind || l.heading) continue;
        if (pi === o.p && o.y !== null && (l.y < o.y - 12 || l.y > o.y + 80)) continue;
        if (pi !== o.p && l.y > pg.h * 0.4) continue;
        const one = normTitle(l.text);
        if (ok(one)) hit = { l, cont: null };
        else {
          // 見出しが 2 行に折り返されている場合は次の行までつなげて比べる
          const next = pg.lines[i + 1];
          if (next && next.col === l.col && partial(one) && ok(normTitle(`${l.text.replace(/-$/, '')}${/-$/.test(l.text) ? '' : ' '}${next.text}`))) hit = { l, cont: next };
        }
      }
      if (hit) break;
    }
    if (!hit) continue;
    if (hit.l.text.length > 160) continue;
    hit.l.heading = { level: o.d + 1, from: 'outline' };
    if (hit.cont) hit.cont.headingCont = true;
    ctx.outlineHits.set(o, hit.l);
  }
  ctx.useOutline = outline.length >= 2 && ctx.outlineHits.size >= outline.length * 0.5;
}

// ---------- 段落への分割 ----------

function startsItem(text) {
  return BULLET_RE.test(text) || ENUM_RE.test(text);
}

function pageBlocks(pg, ctx) {
  const out = [];
  let cur = null;
  const lines = pg.lines;
  const close = () => {
    if (cur) out.push(cur);
    cur = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.kind === 'table') {
      close();
      out.push({ type: 'table', page: pg.index, col: l.col, top: l.top, bottom: l.bottom, x0: l.x0, x1: l.x1, header: l.header, rows: l.rows, lines: [] });
      continue;
    }
    const geo = pg.cols[l.col] || { left: l.x0, right: l.x1, width: l.x1 - l.x0 };
    if (l.kind === 'graphic') {
      close();
      out.push({ type: 'zone', graphic: true, tight: !!l.tight, floatLike: true, page: pg.index, col: l.col, top: l.top, bottom: l.bottom, x0: l.x0, x1: l.x1, lines: l.lines, geo });
      continue;
    }
    if (cur && !breakBetween(cur, l, lines[i + 1], geo, ctx)) {
      cur.lines.push(l);
      cur.bottom = l.bottom;
      cur.x0 = Math.min(cur.x0, l.x0);
      cur.x1 = Math.max(cur.x1, l.x1);
      continue;
    }
    close();
    cur = { type: 'raw', page: pg.index, col: l.col, top: l.top, bottom: l.bottom, x0: l.x0, x1: l.x1, lines: [l], geo };
  }
  close();
  return out;
}

function breakBetween(block, b, next, geo, ctx) {
  const a = block.lines[block.lines.length - 1];
  if (b.col !== a.col) return true;
  if (b.heading || a.heading) return !(a.heading && b.headingCont);
  if (b.headingCont) return false;
  if (a.headingCont) return true;
  const L = ctx.lineGap;
  const dy = b.y - a.y;
  if (dy <= 0 || dy > Math.max(L, a.size * 1.1) * 1.45) return true;
  if (Math.abs(b.size - a.size) > 0.75) return true;
  // 表の行 (大きな隙間で区切られた行) と文章の行は別のブロック
  if ((a.cells >= 2) !== (b.cells >= 2)) return true;
  if (a.mono !== b.mono) {
    // 段落の途中で行全体が等幅になっただけ (折り返した URL や、文中のコード) なら段落を続ける
    const inline = (m, p) => m.text.length < 70 && !/\s{2,}/.test(m.text) && p.x1 >= geo.right - ctx.bodySize * 1.5 && !SENT_END_RE.test(p.text);
    if (b.mono && !a.mono && inline(b, a)) b.mono = false;
    else if (a.mono && !b.mono && block.lines.length > 1 && !block.lines[0].mono && inline(a, block.lines[block.lines.length - 2])) a.mono = false;
    else return true;
  }
  if (ctx.tagged && a.elem !== undefined && b.elem !== undefined) {
    const ra = tagRole(ctx, a.elem);
    const rb = tagRole(ctx, b.elem);
    if (ra && rb) return ra.e !== rb.e;
  }
  if (b.mono) return false;
  if (startsItem(b.text) && !startsItem(a.text.slice(-3))) return true;
  const ind = ctx.bodySize;
  // 箇条書きの項目の 2 行目以降 (記号より右から始まる行) は同じ項目
  const head = block.lines[0];
  if (startsItem(head.text)) return !(b.x0 > head.x0 + ind * 0.3 && dy <= Math.max(L, a.size * 1.1) * 1.3);
  // 本文と同じ大きさの太字などで書かれた見出しの行 (次の行から本文の書体に戻る)
  if (block.lines.length === 1 && a.font !== b.font && a.font !== ctx.bodyFont && b.font === ctx.bodyFont) {
    const info = headingInfo(a.text, ctx, a);
    if (info.number || KNOWN_HEAD_RE.test(info.text) || a.x1 < geo.right - geo.width * 0.25) return true;
  }
  const aLeft = a.x0 - geo.left < ind * 0.6;
  const bInd = b.x0 - geo.left;
  // 字下げ段落 (LaTeX): 次の行が 1〜4 字分字下げされ、その次の行は左端に戻る
  if (aLeft && bInd > ind * 0.6 && bInd < ind * 4) {
    const nextBack = next && next.col === b.col && next.y > b.y && next.x0 - geo.left < ind * 0.6;
    if (nextBack || !next || SENT_END_RE.test(a.text)) return true;
  }
  // 右端まで届かずに文が終わった行の次で、左端から始まる行
  // (両端揃えの文書では段落の途中の行は右端まで届くので、少しでも短ければ段落の終わり)
  const short = ctx.justified ? ind * 0.5 : Math.max(geo.width * 0.2, ind * 6);
  if (a.x1 < geo.right - short && SENT_END_RE.test(a.text) && bInd < ind * 0.6 && block.lines.length > 1) return true;
  // 中央寄せの行と本文の行は別のブロック
  const centered = (l) => l.x0 - geo.left > geo.width * 0.12 && geo.right - l.x1 > geo.width * 0.12 && Math.abs(l.x0 - geo.left - (geo.right - l.x1)) < ind * 2;
  // (幅いっぱいの行の次に中央寄せの短い行が続くのは、中央寄せの段落や題名の折り返し)
  const wide = (l) => l.x1 - l.x0 > geo.width * 0.7;
  if (centered(a) !== centered(b) && !(wide(a) && centered(b) && Math.abs(a.size - b.size) < 0.5)) return true;
  return false;
}

// ---------- 段・ページをまたぐ段落の連結 ----------

function mergeAcrossBreaks(blocks, ctx) {
  const out = [];
  for (const b of blocks) {
    // 直前の本文 (間にある図・脚注は飛ばす) が文の途中で終わっていれば、続きとしてつなぐ
    let k = out.length - 1;
    let skipped = false;
    while (k >= 0 && out[k].floatLike) {
      k--;
      skipped = true;
    }
    const prev = out[k];
    const broken = prev && (prev.page !== b.page || prev.col !== b.col || skipped);
    if (broken && b.lines && prev.lines && !b.floatLike && !prev.center && !b.center && continues(prev, b, ctx)) {
      if ((prev.type === 'para' || prev.type === 'item') && b.type === 'para') {
        prev.lines.push(...b.lines);
        prev.text = joinText(prev.lines, ctx);
        continue;
      }
      if (prev.type === 'code' && b.type === 'code') {
        prev.lines.push(...b.lines);
        prev.codeLines.push(...b.codeLines);
        continue;
      }
    }
    out.push(b);
  }
  return out;
}

function continues(a, b, ctx) {
  const la = a.lines[a.lines.length - 1];
  const fb = b.lines[0];
  if (!la || !fb) return false;
  if (la.heading || fb.heading) return false;
  // 段の終わりで切れたコード
  if (la.mono && fb.mono) return a.lines.every((l) => l.mono) && b.lines.every((l) => l.mono) && !/^\s*$/.test(fb.text);
  if (la.mono || fb.mono) return false;
  if (Math.abs(la.size - ctx.bodySize) > 0.6 || Math.abs(fb.size - ctx.bodySize) > 0.6) return false;
  if (SENT_END_RE.test(la.text) || startsItem(fb.text) || CAPTION_RE.test(fb.text)) return false;
  if (la.x1 < a.geo.right - ctx.bodySize * 2) return false;
  // 箇条書きの項目の続きは、項目の本文の位置 (ぶら下げインデント) から始まる
  const indent = startsItem(a.lines[0].text) ? ctx.bodySize * 4 : ctx.bodySize * 0.6;
  if (b.geo && fb.x0 - b.geo.left > indent) return false;
  return /^[a-z(\[0-9"“,;]/.test(fb.text) || /[a-z,]-?$/.test(la.text);
}

// ---------- ブロックの判定 ----------

function joinText(lines, ctx) {
  let out = '';
  for (const l of lines) {
    const t = l.text;
    if (!t) continue;
    if (!out) {
      out = t;
      continue;
    }
    const m = /([A-Za-z]+)-$/.exec(out);
    // 小文字で続く語、または大文字だけの見出しの語 ("MO-" + "MENTS")
    if (m && (/^[a-z]/.test(t) || (/^[A-Z]{2,}$/.test(m[1]) && /^[A-Z]{2,}\b/.test(t)))) {
      const w2 = /^[A-Za-z]+/.exec(t)[0].toLowerCase();
      const joined = (m[1] + w2).toLowerCase();
      const hyph = `${m[1]}-${w2}`.toLowerCase();
      const token = /(\S+)-$/.exec(out)[1].toLowerCase();
      let keep;
      if (ctx.vocab.has(joined)) keep = false;
      else if (ctx.vocab.has(hyph) || ctx.vocab.has(`${token}-${w2}`)) keep = true;
      // "state-of-the-" のように途中にもハイフンがある語は複合語の途中
      else if (/[a-z]-[a-z]/.test(token)) keep = true;
      // 前後がどちらも単独の語として文書中に現れる ("attacker-controlled") なら複合語のハイフン
      else if (m[1].length >= 3 && w2.length >= 3 && ctx.vocab.has(m[1].toLowerCase()) && ctx.vocab.has(w2)) keep = true;
      else keep = !ctx.justified;
      out = keep ? out + t : out.slice(0, -1) + t;
    } else if (/-$/.test(out) && /^[A-Za-z0-9]/.test(t) && /[A-Za-z0-9]-$/.test(out)) {
      out += t;
    } else if (CJK_RE.test(out.slice(-1)) && CJK_RE.test(t[0])) {
      out += t;
    } else if (/https?:\/\/\S*[/._-]$/.test(out) || (/https?:\/\/\S+$/.test(out) && /^[a-z0-9][^\s]*[/.-]/.test(t))) {
      out += t;
    } else out += ` ${t}`;
  }
  return out;
}

function buildVocab(blocks) {
  const vocab = new Set();
  for (const b of blocks) {
    for (const l of b.lines || []) {
      const words = l.text.split(/[^A-Za-z-]+/);
      // 行末の語はハイフンで折り返した途中の語かもしれないので数えない
      words.slice(0, -1).forEach((w) => {
        if (w.length > 2) vocab.add(w.toLowerCase().replace(/^-+|-+$/g, ''));
      });
    }
  }
  return vocab;
}

function headingInfo(text, ctx, l) {
  let m;
  const t = text.trim();
  if ((m = APPENDIX_HEAD_RE.exec(t))) return { number: m[1], text: m[2] || t, appendix: true, depth: m[1].split('.').length };
  if ((m = NUM_HEAD_RE.exec(t)) && !/^\d/.test(m[2])) return { number: m[1], text: m[2], depth: m[1].split('.').length };
  if ((m = ROMAN_HEAD_RE.exec(t))) return { number: m[1], text: m[2], depth: 1, roman: true };
  if ((m = LETTER_HEAD_RE.exec(t)) && l && m[2].length > 2) return { number: m[1], text: m[2], depth: ctx.romanSections ? 2 : 1, letter: true };
  return { number: '', text: t, depth: 0 };
}

// 見出しらしさ (しおりもタグもない文書用)
function looksHeading(blk, ctx) {
  const ls = blk.lines;
  if (ls.length > 3) return false;
  const text = joinText(ls, ctx);
  if (text.length > 120 || text.length < 2) return false;
  if (TOC_LINE_RE.test(text) && /\.{4,}|\s\d+$/.test(text)) return false;
  if (CAPTION_RE.test(text)) return false;
  const first = ls[0];
  const size = first.size;
  const bigger = size >= ctx.bodySize * 1.12;
  const otherFont = first.font !== ctx.bodyFont;
  const info = headingInfo(text, ctx, first);
  const known = KNOWN_HEAD_RE.test(info.text.replace(/[.:]$/, ''));
  if (/[.,;]$/.test(text) && !known && !/^\d+(\.\d+)*\.$/.test(text)) return false;
  if (size < ctx.bodySize * 0.95 && !known) return false;
  if (bigger && (info.number || known || /^[A-Z]/.test(info.text))) return true;
  if (otherFont && (info.number || known) && /^[A-Z]/.test(info.text)) return true;
  if (otherFont && info.text === info.text.toUpperCase() && /[A-Z]{3}/.test(info.text) && info.number) return true;
  return false;
}

function codeLines(blk) {
  const minX = Math.min(...blk.lines.map((l) => l.x0));
  const cw = blk.lines[0].size * 0.6;
  return blk.lines.map((l) => ' '.repeat(Math.max(0, Math.round((l.x0 - minX) / cw))) + l.text);
}

// 図表の中の文字・数式など、段落として読めない行か
// 小さい字でも、単語が並んだ長い行 (著作権表示や脚注) は文章として読む
function wordyLine(l, geo) {
  const words = l.text.split(/\s+/).filter((w) => /^[A-Za-z][A-Za-z,.;:'’()-]*$/.test(w)).length;
  return words >= 6 && l.x1 - l.x0 > geo.width * 0.6 && l.cells === 1;
}

function nonProse(l, geo, ctx) {
  if (l.mono || l.heading) return false;
  if (l.size < ctx.bodySize * 0.85) return !wordyLine(l, geo);
  // 大きく空いた隙間のある行 (表の行、図のラベル、式番号の付いた数式)
  if (l.cells >= 2) return true;
  const indented = l.x0 - geo.left > geo.width * 0.1;
  const centered = indented && geo.right - l.x1 > geo.width * 0.1;
  // 中央寄せの数式、分数の分子・分母のような短い断片
  if (centered && /[=≤≥<>∑∏∫∈→]/.test(l.text) && !SENT_END_RE.test(l.text)) return true;
  if (indented && l.text.length < 30 && l.x1 - l.x0 < geo.width * 0.25 && !SENT_END_RE.test(l.text) && !/[a-z]{4,}\s+[a-z]{3,}/.test(l.text)) return true;
  // 記号の多い数式の行。文中に式を含むだけの文章の行 (単語が並ぶ) は文章として読む
  const math = (l.text.match(MATH_CHAR_RE) || []).length;
  const letters = (l.text.match(/[A-Za-z]/g) || []).length;
  const words = (l.text.match(/\b[A-Za-z]{3,}\b/g) || []).length;
  if (math >= 2 && math > letters * 0.15 && words < 4) return true;
  if (/\(\d{1,3}\)$/.test(l.text) && l.cells >= 2) return true; // 式番号付きの数式
  return false;
}

// 数式の行か (記号や式番号を含む行)
function mathLine(l) {
  return l.text.search(MATH_CHAR_RE) >= 0 || /[=≤≥<>+^]/.test(l.text) || /\(\d{1,3}(?:\.\d+)?[a-z]?\)$/.test(l.text);
}

function classify(blocks, ctx) {
  ctx.vocab = buildVocab(blocks);
  ctx.romanSections = blocks.some((b) => b.type === 'raw' && b.lines.length === 1 && /^I\.\s+[A-Z]/.test(b.lines[0].text) && b.lines[0].font !== ctx.bodyFont);
  const out = [];
  let inRefs = false;
  let seenHeading = false;
  let refBuf = [];
  const flushRefs = () => {
    if (refBuf.length) out.push(...splitRefs(refBuf, ctx));
    refBuf = [];
  };
  let front = true;
  let inToc = false;
  const tocTag = (l) => ctx.tagged && tagRole(ctx, l.elem)?.kind === 'toc';
  const isToc = (b, re) => b.lines.every((l) => TOC_LINE_RE.test(l.text)) && re.test(joinText(b.lines, ctx));
  for (const [i, b] of blocks.entries()) {
    if (b.type !== 'raw') {
      // 本文が始まる前の、文字のない絵 (表紙のロゴや飾り) は、キャプションがなければ載せない
      const captioned = [blocks[i - 1], blocks[i + 1]].some((n) => n && n.type === 'raw' && n.page === b.page && captionText(n.lines[0].text));
      // 目次の行の間にある、文字のない画像 (目次の行を画像にした PDF がある) も、目次と一緒に捨てる
      const next = inToc && blocks.slice(i + 1).find((n) => n.type === 'raw');
      const toc = next && next.page === b.page && (tocTag(next.lines[0]) || isToc(next, /(?:\.\s?){4,}/));
      if (!(b.graphic && !b.lines.length && !captioned && (front || toc))) out.push(b);
      continue;
    }
    const first = b.lines[0];
    const text = joinText(b.lines, ctx);
    const tag = ctx.tagged ? tagRole(ctx, first.elem) : null;
    if (tag && tag.kind === 'toc') {
      inToc = true;
      continue;
    }
    // 見出し
    let heading = null;
    if (first.heading) heading = first.heading;
    else if (tag && tag.kind === 'heading') heading = { level: tag.level || 0, from: 'tag' };
    else if (!ctx.useOutline && !(ctx.tagged && ctx.taggedHeadings) && looksHeading(b, ctx)) heading = { level: 0, from: 'guess' };
    else if ((ctx.useOutline || ctx.tagged) && looksHeading(b, ctx) && KNOWN_HEAD_RE.test(text.replace(/^(?:\d+\.?|[IVX]+\.)\s+/, ''))) heading = { level: 0, from: 'guess' };
    if (heading && text.length <= 160) {
      flushRefs();
      const info = headingInfo(text, ctx, first);
      // 1 ページ目の大きな番号なしの「見出し」は題名かもしれないので、前付け (著者など) の扱いを続ける
      if (info.number || KNOWN_HEAD_RE.test(info.text) || b.page > 0 || first.size < ctx.bodySize * 1.25) seenHeading = true;
      if (info.number || KNOWN_HEAD_RE.test(info.text)) front = false;
      inRefs = REFS_HEAD_RE.test(text);
      out.push({ type: 'heading', level: heading.level, info, text, size: first.size, page: b.page, col: b.col, top: b.top, bottom: b.bottom, from: heading.from });
      continue;
    }
    // 元の目次 (点線と頁番号)。見出しから目次を作るので捨てる。題名が長くて点線が短い行も、目次の行に続いていれば捨てる
    if (isToc(b, inToc ? /(?:\.\s?){2,}\S+$/ : /(?:\.\s?){4,}/)) {
      inToc = true;
      continue;
    }
    inToc = false;
    let m;
    if ((m = CAPTION_RE.exec(text)) && (!tag || tag.kind === 'caption' || tag.kind === 'p')) {
      const label = m[3] ? `${m[3]} ${m[4]}` : `${m[1] === 'Fig.' || m[1] === 'FIGURE' ? 'Figure' : m[1] === 'TABLE' ? 'Table' : m[1]} ${m[2]}`;
      out.push({ ...b, type: 'caption', label, text: text.slice(m[0].length).trim(), raw: text, floatLike: true });
      continue;
    }
    if (inRefs) {
      // 参考文献は段・ページをまたいで続くので、次の見出しまでまとめてから 1 件ずつに分ける
      refBuf.push(b);
      continue;
    }
    if (b.lines.every((l) => l.mono) && seenHeading) {
      const prev = out[out.length - 1];
      const mergeable = !!prev && prev.type === 'code' && prev.page === b.page && prev.col === b.col && b.top - prev.bottom < ctx.lineGap * 3;
      out.push({ ...b, type: 'code', codeLines: codeLines(b), mergeable });
      continue;
    }
    // 脚注: 本文より小さい字で、ページ下部にあり、番号や記号で始まる
    const pgH = ctx.data.pages[b.page].h;
    if (first.size < ctx.bodySize * 0.92 && b.top > pgH * 0.6 && /^([¹²³⁴⁵⁶⁷⁸⁹⁰*∗†‡§¶]|\d{1,2}\s)/.test(first.text)) {
      out.push({ ...b, type: 'note', text, floatLike: true });
      continue;
    }
    if (first.size < ctx.bodySize * 0.92 && b.lines.filter((l) => wordyLine(l, b.geo)).length >= b.lines.length * 0.5) {
      out.push({ ...b, type: 'note', text, floatLike: true });
      continue;
    }
    if (startsItem(first.text) || (tag && tag.kind === 'li')) {
      out.push({ ...b, type: 'item', text });
      continue;
    }
    const np = b.lines.filter((l) => nonProse(l, b.geo, ctx)).length;
    if (seenHeading && np >= Math.max(1, b.lines.length * 0.5)) {
      out.push({ ...b, type: 'zone', floatLike: true });
      continue;
    }
    const geo = b.geo;
    const centered = b.lines.every((l) => l.x0 - geo.left > geo.width * 0.12 && geo.right - l.x1 > geo.width * 0.12);
    if (!seenHeading || (centered && b.lines.length <= 4 && b.lines.every((l) => l.text.length < 90))) {
      const shortLines = b.lines.every((l) => l.x1 - l.x0 < geo.width * 0.75);
      // 題名の下の著者・所属・メールアドレスは行のまま並べる
      const grid = b.lines.some((l) => l.cells >= 2 || l.mono);
      if (!seenHeading && (centered || shortLines || grid) && (b.lines.length > 1 || grid)) {
        out.push({ ...b, type: 'lines', textLines: b.lines.map((l) => l.text), center: centered });
        continue;
      }
    }
    out.push({ ...b, type: 'para', text, center: centered && b.lines.length <= 3 });
  }
  flushRefs();
  return out;
}

// 参考文献の段落を 1 件ずつに分ける。[1] / [ABC12] / 1. で始まる形式ならその行から、
// そうでなければぶら下げインデントの 1 行目か、段落の切れ目から新しい項目にする
function splitRefs(blocks, ctx) {
  const tagRe = /^\[([A-Za-z0-9][\w.+:/-]{0,39}(?: \d{2,4}[a-z]?)?)\]\s*/;
  const numRe = /^(\d{1,3})\.\s+/;
  const lines = blocks.flatMap((b) => b.lines.map((l, i) => ({ l, b, first: i === 0, left: b.geo.left })));
  const tagged = !!lines.length && tagRe.test(lines[0].l.text) && lines.filter((x) => tagRe.test(x.l.text)).length >= 2;
  const numbered = !tagged && !!lines.length && numRe.test(lines[0].l.text) && lines.filter((x) => numRe.test(x.l.text)).length >= 2;
  const entries = [];
  let cur = null;
  const ind = ctx.bodySize;
  lines.forEach((x, i) => {
    const prev = lines[i - 1];
    let start = !cur;
    if (tagged) start = start || tagRe.test(x.l.text);
    else if (numbered) start = start || numRe.test(x.l.text);
    else {
      const atLeft = x.l.x0 - x.left < ind * 0.5;
      const prevIndented = prev && prev.l.x0 - prev.left > ind * 0.8;
      start = start || (atLeft && prevIndented) || (x.first && atLeft && prev && SENT_END_RE.test(prev.l.text));
    }
    if (start) {
      cur = { lines: [], b: x.b };
      entries.push(cur);
    }
    cur.lines.push(x.l);
  });
  return entries.map((e) => {
    const text = joinText(e.lines, ctx);
    const base = { type: 'ref', page: e.b.page, col: e.b.col, top: e.b.top, bottom: e.b.bottom, lines: e.lines, geo: e.b.geo };
    let m;
    if (tagged && (m = tagRe.exec(text))) return { ...base, tag: m[1], text: text.slice(m[0].length) };
    if (numbered && (m = numRe.exec(text))) return { ...base, tag: m[1], text: text.slice(m[0].length) };
    return { ...base, tag: '', text };
  });
}

// ---------- 図表の領域 ----------

// 隣り合う「段落として読めない行」の塊 (表の行、数式) を 1 つにまとめる。
// 塊に挟まれた短い断片 (表の "(A)" のような行見出し) も表の一部とみなす
function mergeZones(blocks, ctx) {
  const L = ctx.lineGap;
  const close = (a, b) => a && b && a.page === b.page && a.col === b.col && b.top - a.bottom < L * 1.6;
  const fragment = (b) => (b.type === 'para' || b.type === 'lines') && b.lines && b.lines.length <= 2 && b.lines.every((l) => l.text.length < 40) && !SENT_END_RE.test(b.lines[b.lines.length - 1].text);
  const list = blocks.slice();
  for (let i = 1; i < list.length - 1; i++) {
    const before = list[i - 1].type === 'zone' || list[i - 1].type === 'caption';
    if (fragment(list[i]) && before && list[i + 1].type === 'zone' && close(list[i - 1], list[i]) && close(list[i], list[i + 1])) {
      list[i] = { ...list[i], type: 'zone', floatLike: true };
    }
  }
  const out = [];
  const caption = (a, b) => a && a.type === 'caption' && a.page === b.page && a.col === b.col;
  for (const [i, b] of list.entries()) {
    const prev = out[out.length - 1];
    // 上にも下にもキャプションがある 2 枚の絵は、別々の図表なので分けておく (attachFloats で組にする)
    const apart = b.graphic && prev && prev.graphic && caption(out[out.length - 2], prev) && caption(list[i + 1], b);
    if (b.type === 'zone' && prev && prev.type === 'zone' && close(prev, b) && !apart) {
      out[out.length - 1] = { ...prev, graphic: prev.graphic || b.graphic, tight: prev.tight || b.tight, lines: [...prev.lines, ...b.lines], bottom: Math.max(prev.bottom, b.bottom), top: Math.min(prev.top, b.top), x0: Math.min(prev.x0, b.x0), x1: Math.max(prev.x1, b.x1) };
      continue;
    }
    out.push(b);
  }
  return out;
}

// キャプションと、その上下にある図 (絵の範囲、段落として読めない行、空白) を組にして、ページの一部を切り出す図にする
function attachFloats(blocks, ctx) {
  const out = blocks.slice();
  const L = ctx.lineGap;
  const pageOf = (b) => ctx.data.pages[b.page];
  const sameCol = (a, b) => a && b && a.page === b.page && a.col === b.col;
  const regionFor = (zoneTop, zoneBottom, b, zones = []) => {
    const pg = pageOf(b);
    const geo = b.geo || { left: 0, right: pg.w };
    // ページに本文の行が少ないと段の幅を狭く見積もるので、文書全体の段の幅まで広げる
    const doc = ctx.colGeo[b.col] || geo;
    const full = b.col === 'F';
    const own = zones.length ? zones : [b];
    let x0 = Math.min(geo.left, doc.left, ...own.filter((z) => full || z.graphic).map((z) => z.x0), full ? b.x0 : Infinity);
    let x1 = Math.max(geo.right, doc.right, ...own.filter((z) => full || z.graphic).map((z) => z.x1), full ? b.x1 : -Infinity);
    // 文章が横に回り込んでいる図は、図の幅だけにする
    if (own.some((z) => z.tight)) {
      x0 = Math.min(...own.map((z) => z.x0));
      x1 = Math.max(...own.map((z) => z.x1));
    }
    return { page: b.page, x0: Math.max(0, x0 - 4), x1: Math.min(pg.w, x1 + 4), y0: Math.max(0, zoneTop), y1: Math.min(pg.h, zoneBottom) };
  };
  // 同じ段 (全幅の行は両方の段) にある行のうち、y より上でいちばん下の行の下端・y より下でいちばん上の行の上端。
  // 段落は前の段・ページの続きとしてつなぐと元の位置から消えるので、ブロックではなく行で調べる
  const facing = (l, c) => l.col === c.col || l.col === 'F' || c.col === 'F';
  const above = (c, y, taken = []) => {
    const ys = ctx.pageLines[c.page].filter((l) => facing(l, c) && l.bottom <= y + 1 && !taken.some((z) => l.top >= z.top - 1 && l.bottom <= z.bottom + 1)).map((l) => l.bottom);
    return ys.length ? Math.max(...ys) : ctx.bodyBox[c.page].top - 2;
  };
  const below = (c, y, taken = []) => {
    const ys = ctx.pageLines[c.page].filter((l) => facing(l, c) && l.top >= y - 1 && !taken.some((z) => l.top >= z.top - 1 && l.bottom <= z.bottom + 1)).map((l) => l.top);
    return ys.length ? Math.min(...ys) : ctx.bodyBox[c.page].bottom + 2;
  };
  // 空白に絵があるか。絵の位置が分からないページでは、空白があれば画像の図があるとみなす
  const inked = (c, y0, y1) => {
    const { g, w, h } = pageOf(c);
    if (!g) return true;
    const { x0, x1 } = regionFor(y0, y1, c);
    return g.some((p) => boxArea(p) < w * h * 0.75 && Math.min(p.x1, x1) - Math.max(p.x0, x0) > (x1 - x0) * 0.1 && Math.min(p.y1, y1) - Math.max(p.y0, y0) > L);
  };
  // キャプションの上 (dir = -1) か下 (dir = 1) に続く図
  const zonesFrom = (i, dir) => {
    const taken = [];
    let k = i + dir;
    for (; k >= 0 && k < out.length && sameCol(out[k], out[i]) && out[k].type === 'zone'; k += dir) taken.push(k);
    // 図の並びの両端にキャプションがあれば (上にある表の題名と、下にある図の題名など)、間がいちばん空いたところで分ける
    const far = out[k];
    const beyond = out[k + dir];
    if (taken.length < 2 || !sameCol(far, out[i]) || far.type !== 'caption' || (sameCol(beyond, far) && beyond.type === 'zone' && beyond.graphic)) return taken;
    const gaps = taken.map((t, n) => (n ? (dir > 0 ? out[t].top - out[taken[n - 1]].bottom : out[taken[n - 1]].top - out[t].bottom) : -Infinity));
    return taken.slice(0, gaps.indexOf(Math.max(...gaps)));
  };
  const tryAbove = (i) => {
    const c = out[i];
    const taken = zonesFrom(i, -1);
    const zones = taken.map((k) => out[k]);
    const graphic = zones.some((z) => z.graphic);
    let top = zones.length ? Math.min(...zones.map((z) => z.top)) : null;
    const limit = above(c, top ?? c.top, zones);
    if (top === null && c.top - limit > L * 2.5 && inked(c, limit, c.top)) top = limit + 2;
    if (top === null) return null;
    // 文字の位置から決めた範囲では、図の線が文字より外に広がっていることが多いので、前の段落との間の余白まで広げる
    const pad = zones.some((z) => z.graphic && z.top <= top) ? 3 : L * 0.8;
    return { region: regionFor(Math.min(Math.max(limit + 1, top - pad), top - 1), c.top - 2, c, zones), taken, dir: -1, graphic, gap: zones.length ? c.top - Math.max(...zones.map((z) => z.bottom)) : 0 };
  };
  const tryBelow = (i) => {
    const c = out[i];
    const taken = zonesFrom(i, 1);
    const zones = taken.map((k) => out[k]);
    const graphic = zones.some((z) => z.graphic);
    let bottom = zones.length ? Math.max(...zones.map((z) => z.bottom)) : null;
    const limit = below(c, bottom ?? c.bottom, zones);
    if (bottom === null && limit - c.bottom > L * 2.5 && inked(c, c.bottom, limit)) bottom = limit - 2;
    if (bottom === null) return null;
    return { region: regionFor(c.bottom + 2, Math.max(Math.min(limit - 1, bottom + L * 0.5), bottom + 1), c, zones), taken, dir: 1, graphic, gap: zones.length ? Math.min(...zones.map((z) => z.top)) - c.bottom : 0 };
  };

  // 図・表のキャプションを上に置くか下に置くかは文書ごとに決まっている。上下の一方にだけ図があるキャプションから読み取る
  const kindOf = (c) => c.label.split(' ')[0];
  const sides = {};
  out.forEach((c, i) => {
    if (c.type !== 'caption') return;
    const found = (dir) => zonesFrom(i, dir).some((k) => out[k].graphic || !pageOf(c).g);
    const up = found(-1);
    const down = found(1);
    if (up !== down) sides[kindOf(c)] = (sides[kindOf(c)] || 0) + (up ? 1 : -1);
  });
  // 図とキャプションが交互に続くとき、図で始まりキャプションで終わる並びならキャプションは図の下、その逆なら図の上にある
  const runSide = (i) => {
    const member = (k) => sameCol(out[k], out[i]) && (out[k].type === 'caption' || (out[k].type === 'zone' && out[k].graphic));
    let lo = i;
    let hi = i;
    while (member(lo - 1)) lo--;
    while (member(hi + 1)) hi++;
    const starts = out[lo].type === 'zone';
    const ends = out[hi].type === 'zone';
    return starts === ends ? 0 : starts ? -1 : 1;
  };
  const runSides = out.map((c, i) => (c.type === 'caption' ? runSide(i) : 0));
  const prefersAbove = (c) => (sides[kindOf(c)] ? sides[kindOf(c)] > 0 : !/^(Table|Algorithm|Listing|表)/.test(c.label));

  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (!c || c.type !== 'caption') continue;
    // 直前・直後のコードや表 (Tagged PDF) に付くキャプション
    const firstInCol = !sameCol(out[i - 1], c);
    const near = [i - 1, i + 1]
      .map((k) => out[k])
      .filter((n) => n && (n.type === 'code' || n.type === 'table') && !n.captionBlock && ((n.page === c.page && n.top - c.bottom < L * 3 && c.top - n.bottom < L * 3) || (n === out[i - 1] && firstInCol)));
    // 見出しの行を縦書きにした表は、文字を取り出せる行がキャプションから離れているので、すぐ下に続く表なら離れていても組にする
    const next = out[i + 1];
    if (/^(Table|表)/.test(c.label) && next && next.type === 'table' && next.page === c.page && !next.captionBlock && !near.includes(next) && below(c, c.bottom + 1) >= next.top) near.push(next);
    // 絵のある図が隣にあれば、コードよりそちらを優先する
    const beside = [i - 1, i + 1].some((k) => sameCol(out[k], c) && out[k].graphic);
    const target = near.filter((n) => n.type === 'table' || !beside).find((n) => n.type === (/^(Table|表)/.test(c.label) ? 'table' : 'code')) || (!beside && /^(Listing|Algorithm|Table|表)/.test(c.label) ? near[0] : null);
    if (target) {
      target.captionBlock = c;
      c.attached = true;
      continue;
    }
    const hits = (prefersAbove(c) ? [tryAbove(i), tryBelow(i)] : [tryBelow(i), tryAbove(i)]).filter(Boolean);
    // 絵のある図、文字だけの図、空白から推測した図の順に優先する。上下のどちらにも図があるときは、明らかに近い方にする
    const rank = (h) => (h.graphic ? 2 : h.taken.length ? 1 : 0);
    let [hit, other] = hits;
    if (runSides[i] && hits.some((h) => h.graphic && h.dir === runSides[i])) hit = hits.find((h) => h.dir === runSides[i]);
    else if (other && (rank(other) > rank(hit) || (rank(other) === 2 && rank(hit) === 2 && other.gap < hit.gap * 0.7))) hit = other;
    if (hit && hit.region.y1 - hit.region.y0 > 8) {
      c.region = hit.region;
      c.zoneText = hit.taken.map((k) => out[k]).sort((a, b) => a.top - b.top).flatMap((z) => z.lines.map((l) => l.text));
      hit.taken.forEach((k) => {
        out[k] = null;
      });
    }
  }
  return out.filter((b) => b && !b.attached).map((b) => {
    if (b.type !== 'zone') return b;
    // 絵がなく、数式でもない 1、2 行 (列のように空いた見出しや、短い連絡先など) は、画像にせず文字のまま載せる
    if (!b.graphic && pageOf(b).g && b.lines.length <= 2 && !b.lines.some(mathLine)) {
      return { ...b, type: b.lines[0].size < ctx.bodySize * 0.92 ? 'note' : 'para', text: joinText(b.lines, ctx) };
    }
    const pad = b.graphic ? 3 : L * 0.4;
    const y0 = Math.min(Math.max(above(b, b.top, [b]) + 1, b.top - pad), b.top - 1);
    const y1 = Math.max(Math.min(below(b, b.bottom, [b]) - 1, b.bottom + pad), b.bottom + 1);
    return { ...b, type: 'figure', region: regionFor(y0, y1, b), zoneText: b.lines.map((l) => l.text) };
  });
}

// ---------- 組み立て ----------

function uniqueId(ctx, id) {
  let u = id;
  let n = 2;
  while (ctx.ids.has(u)) u = `${id}-${n++}`;
  ctx.ids.add(u);
  return u;
}

function assemble(rawBlocks, ctx) {
  ctx.taggedHeadings = ctx.tagged && rawBlocks.some((b) => b.lines && b.lines.some((l) => tagRole(ctx, l.elem)?.kind === 'heading'));
  let blocks = classify(rawBlocks, ctx);
  blocks = mergeAcrossBreaks(blocks, ctx);
  blocks = mergeZones(blocks, ctx);
  blocks = attachFloats(blocks, ctx);

  // 題名: 1 ページ目の上半分で、いちばん大きい文字のブロック (見出しと判定されていても、番号のないものは候補にする)
  const meta = { kind: 'pdf', title: '', pages: ctx.numPages };
  const sizeOf = (b) => (b.type === 'heading' ? b.size : b.lines && b.lines.length ? b.lines[0].size : 0);
  const page0 = ctx.data.pages[0];
  const cands = blocks.filter(
    (b) =>
      b.page === 0 &&
      page0 && b.top < page0.h * 0.5 &&
      (b.type === 'heading' ? !b.info.number && !KNOWN_HEAD_RE.test(b.info.text) : b.lines && b.lines.length && b.lines.length <= 4 && b.type !== 'zone'),
  );
  const maxSize = Math.max(0, ...cands.map(sizeOf));
  const titleBlock = maxSize >= ctx.bodySize * 1.25 ? cands.find((b) => sizeOf(b) === maxSize) : null;
  if (titleBlock) {
    meta.title = (titleBlock.type === 'heading' ? titleBlock.text : joinText(titleBlock.lines, ctx)).replace(/[*∗†‡]+$/, '').trim();
    blocks = blocks.filter((b) => b !== titleBlock);
  }
  const infoTitle = ctx.data.info?.title || '';
  if (!meta.title && infoTitle && !/^(untitled|microsoft word|document\d*)\b|\.(docx?|pdf|tex|dvi)$/i.test(infoTitle)) meta.title = infoTitle;

  // 見出しの階層: 番号の深さ → しおり・タグの階層 → 文字の大きさの順位
  const captionOf = (c) => {
    const [kind, number] = c.label.split(' ');
    return { label: c.label, text: c.text, id: uniqueId(ctx, `${{ 図: 'figure', 表: 'table' }[kind] || kind.toLowerCase()}-${number}`) };
  };
  // 番号付きの見出しの文字の大きさ → 階層。番号のない見出しは同じ大きさの番号付き見出しに合わせる
  const sizeLevel = new Map();
  blocks.filter((b) => b.type === 'heading' && b.info.depth && !b.info.letter).forEach((b) => {
    const k = round(b.size);
    if (!sizeLevel.has(k) || sizeLevel.get(k) > b.info.depth) sizeLevel.set(k, b.info.depth);
  });
  const guessSizes = [...new Set(blocks.filter((b) => b.type === 'heading' && !b.level && !b.info.depth && !sizeLevel.has(round(b.size))).map((b) => round(b.size)))].sort((a, b) => b - a);
  const result = [];
  let seenNumbered = false;
  for (const b of blocks) {
    switch (b.type) {
      case 'heading': {
        const { info } = b;
        let level = b.level || info.depth || (KNOWN_HEAD_RE.test(info.text) ? 1 : sizeLevel.get(round(b.size))) || guessSizes.indexOf(round(b.size)) + 1 || 1;
        if (info.depth && !b.level) level = info.depth;
        if (info.number && /^\d/.test(info.number)) seenNumbered = true;
        level = Math.max(1, Math.min(level, 5));
        let id;
        let number = info.number;
        if (info.appendix || (info.letter && seenNumbered && !ctx.romanSections)) {
          id = `appendix-${info.number}`;
          number = number ? `Appendix ${number}` : '';
          if (info.letter && !info.appendix) number = info.number;
        } else if (number && /^\d/.test(number)) id = `section-${number}`;
        else if (number && info.roman) id = `section-${romanToInt(number)}`;
        else id = `name-${slug(info.text)}`;
        result.push({ type: 'heading', level, number, text: info.text, id: uniqueId(ctx, id), indent: 0 });
        break;
      }
      case 'caption': {
        const caption = captionOf(b);
        if (b.region) result.push({ type: 'figure', region: b.region, caption, alt: (b.zoneText || []).join('\n') });
        else result.push({ type: 'para', text: b.raw, center: true, id: caption.id });
        break;
      }
      case 'figure':
        result.push({ type: 'figure', region: b.region, caption: null, alt: (b.zoneText || []).join('\n') });
        break;
      case 'table':
        result.push({ type: 'table', header: b.header, rows: b.rows, indent: 0, caption: b.captionBlock ? captionOf(b.captionBlock) : null });
        break;
      case 'code': {
        const prev = result[result.length - 1];
        if (prev && prev.type === 'pre' && !prev.caption && b.mergeable) prev.lines.push('', ...b.codeLines);
        else result.push({ type: 'pre', kind: 'code', lines: b.codeLines, indent: 0, caption: b.captionBlock ? captionOf(b.captionBlock) : null });
        break;
      }
      case 'note':
        result.push({ type: 'para', text: b.text, note: true, indent: 0 });
        break;
      case 'lines':
        result.push({ type: 'lines', lines: b.textLines, center: b.center, indent: 0 });
        break;
      case 'ref': {
        const prev = result[result.length - 1];
        const entry = { tag: b.tag, text: b.text };
        if (b.tag) ctx.refTags.add(b.tag);
        if (prev && prev.type === 'refs' && !!prev.items[0].tag === !!b.tag) prev.items.push(entry);
        else result.push({ type: 'refs', items: [entry], indent: 0 });
        break;
      }
      case 'item': {
        const prev = result[result.length - 1];
        const m = BULLET_RE.exec(b.text) || ENUM_RE.exec(b.text);
        const marker = m ? m[1] : '';
        const ordered = !!(m && ENUM_RE.test(b.text) && !BULLET_RE.test(b.text));
        const lead = m ? b.text.slice(m[0].length) : b.text;
        const it = { marker, lead, children: [], contentIndent: 0 };
        if (prev && prev.type === 'list' && prev.ordered === ordered) prev.items.push(it);
        else result.push({ type: 'list', ordered, items: [it], indent: 0 });
        break;
      }
      default:
        if (b.type === 'para' && b.text) result.push({ type: 'para', text: b.text, center: !!b.center, indent: 0 });
    }
  }
  // 参考文献のタグがない場合 (著者名・年の形式) は箇条書きにする
  const finalBlocks = result.map((b) => (b.type === 'refs' && !b.items[0].tag ? { type: 'list', ordered: false, items: b.items.map((it) => ({ marker: '', lead: it.text, children: [] })), indent: 0, refs: true } : b));
  const toc = buildToc(finalBlocks);
  return {
    meta,
    blocks: finalBlocks,
    toc,
    refTags: [...ctx.refTags],
    ids: [...ctx.ids],
    headerLines: [],
    titleLines: [],
  };
}

function romanToInt(s) {
  const v = { I: 1, V: 5, X: 10, L: 50 };
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = v[s[i]];
    const d = v[s[i + 1]] || 0;
    n += c < d ? -c : c;
  }
  return n;
}

function buildToc(blocks) {
  const root = { children: [] };
  const stack = [{ level: 0, node: root }];
  for (const b of blocks) {
    if (b.type !== 'heading') continue;
    const node = { id: b.id, number: b.number, text: b.text, level: b.level, children: [] };
    while (stack.length > 1 && stack[stack.length - 1].level >= b.level) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ level: b.level, node });
  }
  return root.children;
}

// 解析結果を確認用のテキストにする (scripts/pdf-extract.mjs --text とテストで使う)
export function docToText(doc) {
  const out = [`# ${doc.meta.title}`, ''];
  const walk = (blocks, indent = '') => {
    for (const b of blocks) {
      switch (b.type) {
        case 'heading':
          out.push(`${indent}${'#'.repeat(b.level + 1)} ${b.number ? `${b.number} ` : ''}${b.text}  {#${b.id}}`);
          break;
        case 'para':
          out.push(`${indent}${b.note ? '[note] ' : ''}${b.center ? '[center] ' : ''}${b.text}`);
          break;
        case 'lines':
          out.push(...b.lines.map((l) => `${indent}| ${l}`));
          break;
        case 'pre':
          out.push(`${indent}\`\`\``, ...b.lines.map((l) => indent + l), `${indent}\`\`\``);
          break;
        case 'list':
          b.items.forEach((it) => out.push(`${indent}${b.ordered ? `${it.marker} ` : '- '}${it.lead}`));
          break;
        case 'refs':
          b.items.forEach((it) => out.push(`${indent}[${it.tag}] ${it.text}`));
          break;
        case 'table':
          [...b.header, ...b.rows].forEach((r) => out.push(`${indent}|| ${r.join(' | ')}`));
          break;
        case 'figure':
          out.push(`${indent}[figure p${b.region.page + 1} ${[b.region.x0, b.region.y0, b.region.x1, b.region.y1].map((v) => Math.round(v)).join(',')}]${b.caption ? ` ${b.caption.label}: ${b.caption.text}` : ''}`);
          break;
        default:
          break;
      }
      out.push('');
    }
  };
  walk(doc.blocks);
  return out.join('\n');
}

// 行の組み立てまでの途中結果 (調査用)
function debugPages(data) {
  const ctx = makeContext(data, {});
  const prepared = data.pages.map((p, i) => preparePage(p, i, ctx));
  decideGutters(prepared, ctx);
  const pages = prepared.map((pp) => buildPageLines(pp, ctx));
  removeRunningLines(pages, ctx);
  computeGeometry(pages, ctx);
  matchOutline(pages, ctx);
  return pages;
}

export const _internal = { buildRows, findGutter, makeLine, orderLines, headingInfo, joinText, splitRefs, debugPages };
