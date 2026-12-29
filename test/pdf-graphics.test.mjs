import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readGraphics } from '../src/pdf-graphics.js';
import { extractPdf } from '../src/pdf-extract.js';
import { layoutPdf, docToText } from '../src/pdf-layout.js';

// ---------- 描画命令 → 絵の位置 ----------

const NAMES = [
  'save', 'restore', 'transform', 'setLineWidth', 'setGState', 'setFillRGBColor', 'setStrokeRGBColor', 'setFont', 'showText',
  'clip', 'constructPath', 'fill', 'stroke', 'endPath', 'paintImageXObject', 'paintFormXObjectBegin', 'paintFormXObjectEnd',
];
const OPS = Object.fromEntries(NAMES.map((n, i) => [n, i + 1]));
const VP = { width: 612, height: 792, transform: [1, 0, 0, -1, 0, 792] };
const list = (...ops) => ({ fnArray: ops.map(([n]) => OPS[n]), argsArray: ops.map(([, a]) => a ?? null) });
const path = (kind, x0, y0, x1, y1) => ['constructPath', [OPS[kind], [null], new Float32Array([x0, y0, x1, y1])]];

test('readGraphics: paths, images and forms become boxes measured from the top of the page', () => {
  const { boxes } = readGraphics(
    list(
      path('fill', 100, 692, 200, 742),
      ['save'],
      ['transform', [50, 0, 0, 40, 300, 600]],
      ['paintImageXObject', ['img', 50, 40]],
      ['restore'],
      ['paintFormXObjectBegin', [[1, 0, 0, 1, 100, 100], [0, 0, 200, 150]]],
      path('fill', 10, 10, 20, 20),
      path('fill', 30, 30, 40, 40),
      ['paintFormXObjectEnd'],
    ),
    OPS,
    VP,
  );
  assert.deepEqual(boxes, [
    { x0: 100, y0: 50, x1: 200, y1: 100, k: 'p' },
    { x0: 300, y0: 152, x1: 350, y1: 192, k: 'i' },
    // 取り込んだ図は、中の絵の数に関係なく全体で 1 つ
    { x0: 100, y0: 542, x1: 300, y1: 692, k: 'f' },
  ]);
});

test('readGraphics: invisible drawing (white, transparent, clipped away) is ignored', () => {
  const { boxes } = readGraphics(
    list(
      ['setFillRGBColor', ['#ffffff']],
      path('fill', 0, 0, 100, 100),
      ['setFillRGBColor', ['#000000']],
      ['setGState', [[['ca', 0]]]],
      path('fill', 0, 0, 100, 100),
      ['setGState', [[['ca', 1]]]],
      ['save'],
      ['clip'],
      path('endPath', 0, 0, 50, 50),
      path('fill', 200, 200, 300, 300),
      ['restore'],
      path('endPath', 200, 200, 300, 300),
    ),
    OPS,
    VP,
  );
  assert.deepEqual(boxes, []);
});

test('extractPdf: text cropped out of an included figure is not extracted', async () => {
  const text = (str, x, y, fontName) => ({ str, transform: [10, 0, 0, 10, x, y], width: 60, height: 10, fontName });
  const page = {
    getViewport: () => VP,
    getTextContent: async () => ({
      items: [text('Body text', 72, 700, 'f1'), text('Inside label', 150, 200, 'f2'), text('Cropped label', 150, 500, 'f2')],
      styles: {},
    }),
    getStructTree: async () => null,
    getOperatorList: async () =>
      list(
        ['setFont', ['f1', 10]],
        ['showText', [[]]],
        ['paintFormXObjectBegin', [[1, 0, 0, 1, 100, 100], [0, 0, 200, 150]]],
        path('fill', 10, 10, 20, 20),
        ['setFont', ['f2', 10]],
        ['showText', [[]]],
        ['paintFormXObjectEnd'],
      ),
    cleanup() {},
  };
  const pdf = { numPages: 1, getPage: async () => page, getOutline: async () => null, getMetadata: async () => null };
  const data = await extractPdf(pdf, { OPS });
  assert.deepEqual(data.pages[0].items.map((it) => it.s), ['Body text', 'Inside label']);
  assert.equal(data.pages[0].g.length, 1);
  await assert.rejects(extractPdf(pdf), TypeError);
});

// ---------- 絵の位置 → 図の範囲 ----------

const item = (s, x, y, w, h = 10, f = 0) => ({ s, x, y, w, h, f });
const box = (x0, y0, x1, y1, k = 'p') => ({ x0, y0, x1, y1, k });
const WORDS = 'ordinary words of the running text that fill the whole line up to its end';
const lines = (from, n, x = 72, w = 468, tag = 'L') => Array.from({ length: n }, (_, i) => item(`${tag}${i} ${w < 300 ? WORDS.slice(0, 44) : WORDS}`, x, from + i * 12, w));
const columns = (from, n) => [...lines(from, n, 54, 240, 'left'), ...lines(from, n, 318, 240, 'right')];
const layout = (pages, extra = {}) =>
  layoutPdf({
    numPages: pages.length,
    info: { title: '', author: '' },
    fonts: [{ id: 'f1', family: 'serif' }, { id: 'f2', family: 'sans-serif' }],
    elems: [],
    outline: [],
    pages: pages.map((p) => ({ w: 612, h: 792, g: [], ...p })),
    ...extra,
  });
const figures = (doc) => doc.blocks.filter((b) => b.type === 'figure');
const labelOf = (f) => f.caption?.label;
const holds = (f, [x0, y0, x1, y1]) => f.region.x0 <= x0 && f.region.y0 <= y0 && f.region.x1 >= x1 && f.region.y1 >= y1;
// 2 ページ目を調べる (1 ページ目は表紙・題名として扱われる)
const first = (two) => ({ items: two ? columns(60, 50) : lines(60, 50) });

test('a figure drawn with lines and labels across both columns stays in one piece', () => {
  const label = (s, x, y, w) => item(s, x, y, w, 8, 1);
  const doc = layout([
    first(true),
    {
      g: [box(60, 70, 180, 120), box(60, 150, 180, 200), box(240, 70, 380, 200), box(430, 70, 550, 200), box(180, 95, 240, 96), box(380, 135, 430, 136), box(120, 120, 121, 150)],
      items: [
        label('Query', 90, 95, 30), label('Parser', 90, 175, 30), label('def stats(values):', 250, 90, 90), label('return total / n', 250, 110, 80),
        label('Retriever', 450, 90, 50), label('Generator', 450, 180, 50),
        item('Figure 1: The pipeline from the query to the generated answer, drawn as one', 54, 225, 504), item('picture over both columns.', 54, 237, 120),
        ...columns(270, 35),
      ],
    },
  ]);
  const figs = figures(doc);
  assert.equal(figs.length, 1);
  assert.equal(labelOf(figs[0]), 'Figure 1');
  assert.equal(figs[0].caption.text, 'The pipeline from the query to the generated answer, drawn as one picture over both columns.');
  assert.ok(holds(figs[0], [60, 70, 550, 200]), JSON.stringify(figs[0].region));
  assert.ok(figs[0].region.y1 < 218, 'the caption is not part of the image');
  assert.doesNotMatch(docToText(doc), /Retriever|def stats/, 'labels do not leak into the text');
});

test('a table drawn with horizontal rules is one image, and its neighbour keeps its own caption', () => {
  const row = (y, ...cells) => cells.map((s, i) => item(s, 160 + i * 110, y, 40));
  const doc = layout([
    first(),
    {
      g: [box(150, 100, 460, 101), box(150, 116, 460, 116.5), box(150, 180, 460, 181), box(72, 215, 540, 330, 'f')],
      items: [
        item('Table 1: Results of every model on the benchmark used in this section', 72, 88, 330),
        ...row(112, 'Model', 'Recall', 'Score'), ...row(130, 'Alpha', '10.1', '20.2'), ...row(145, 'Beta', '11.1', '21.2'), ...row(160, 'Gamma', '12.1', '22.2'), ...row(175, 'Delta', '13.1', '23.2'),
        item('Figure 4: Resolution rate for the three models across the repositories', 72, 350, 330),
        ...lines(390, 25),
      ],
    },
  ]);
  const figs = figures(doc);
  assert.deepEqual(figs.map(labelOf), ['Table 1', 'Figure 4']);
  assert.ok(holds(figs[0], [150, 100, 460, 181]) && figs[0].region.y1 < 215);
  assert.ok(holds(figs[1], [72, 215, 540, 330]) && figs[1].region.y0 > 181);
});

test('figures next to each other in a one-column page are paired with their own captions', () => {
  const doc = layout([
    first(),
    {
      g: [box(80, 70, 290, 180, 'f'), box(330, 70, 530, 180, 'f')],
      items: [
        // 左右のキャプションの間隔は語間と同じくらいしかない
        item('Figure 2: Scores of the first system on the', 72, 200, 236), item('Figure 3: Scores of the second system on', 314, 200, 226),
        item('development set.', 72, 212, 70), item('the development set.', 314, 212, 90),
        ...lines(250, 35),
      ],
    },
  ]);
  const figs = figures(doc);
  assert.deepEqual(figs.map(labelOf), ['Figure 2', 'Figure 3']);
  assert.equal(figs[0].caption.text, 'Scores of the first system on the development set.');
  assert.equal(figs[1].caption.text, 'Scores of the second system on the development set.');
  assert.ok(figs[0].region.x1 < 330 && figs[1].region.x0 > 290);
});

test('decoration is not a figure: heading bars, underlines, code background and repeated logos', () => {
  const logo = box(250, 100, 360, 130, 'i');
  const page = (extra = []) => ({ g: [logo, box(72, 740, 540, 741)], items: [...lines(160, 40), ...extra] });
  const doc = layout([
    first(),
    {
      // 黒い帯に白い文字の見出し (2 行) と、リンクの下線、文中のコードの背景色
      g: [logo, box(66, 160, 546, 174), box(66, 174, 546, 188), box(100, 211.5, 180, 212), box(200, 215, 260, 226)],
      items: [item('6 Architecture and Possible Interactions with', 72, 171, 300, 12, 1), item('Existing Guidance', 92, 185, 110, 12, 1), ...lines(210, 35)],
    },
    page(),
    page(),
    page([item('7 Conclusion', 72, 150, 80, 12, 1)]),
  ], {
    outline: [
      { t: 'Architecture and Possible Interactions with Existing Guidance', d: 0, p: 1, y: 160 },
      { t: 'Conclusion', d: 0, p: 4, y: 138 },
    ],
  });
  assert.deepEqual(figures(doc).map((f) => f.region), []);
  assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading').map((h) => h.id), ['section-6', 'section-7']);
});

test('a page whose drawing operators could not be read is still laid out from its text', () => {
  const page = { items: [item('Figure 1: Overview of the system in one image', 200, 300, 210), ...lines(330, 25)] };
  const doc = layout([first(), { ...page, g: undefined }, first()]);
  assert.deepEqual(figures(doc).map(labelOf), ['Figure 1']);
});
