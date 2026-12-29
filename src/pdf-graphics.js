// PDF.js の描画命令の一覧 (getOperatorList) から、ページに描かれた絵 (線・塗り・画像・取り込んだ図) の位置を取り出す。
// 図の中の文字だけを見ると、1 枚の図がラベルごとの断片に分かれてしまうので、図の範囲は絵の位置から決める (pdf-layout.js)。
// DOM に依存しないので、ブラウザでも Node でも動く。

const r1 = (v) => Math.round(v * 10) / 10;
const IDENTITY = [1, 0, 0, 1, 0, 0];
const mul = (a, b) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

// 行列 m で移した長方形 [x0, y0, x1, y1] を囲む長方形
function transformBox(m, [x0, y0, x1, y1]) {
  const xs = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[1] * x + m[3] * y + m[5]));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const intersect = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

// 1 ページの絵の数の上限。点を何万個も打ったグラフなどは、触れ合うものを先にまとめる
const MAX_BOXES = 1500;

// 返り値: { boxes, clips }  座標はページ上端からの距離 (pt)。
//   boxes: [{ x0, y0, x1, y1, k }]
//     k は 'p' (線・塗り)、'i' (画像)、'f' (取り込んだ図。LaTeX の \includegraphics で入れた PDF など)
//   clips: Map<フォント名, [x0, y0, x1, y1][]>  そのフォントの文字が見える範囲 (切り抜きの外の文字は表示されない)
export function readGraphics(list, OPS, vp) {
  const page = [0, 0, vp.width, vp.height];
  const boxes = [];
  const stack = [];
  const forms = [];
  let st = { m: vp.transform, clip: page, fill: '#000000', stroke: '#000000', fa: 1, sa: 1, lw: 1, font: '' };
  let pendingClip = false;
  const clips = new Map();

  const push = (box, k) => {
    const b = intersect(box, st.clip);
    // 太さのない線も位置は残す
    if (!(b[2] >= b[0] && b[3] >= b[1])) return;
    boxes.push({ x0: r1(b[0]), y0: r1(b[1]), x1: r1(b[2]), y1: r1(b[3]), k });
  };
  const unit = (m) => push(transformBox(m, [0, 0, 1, 1]), 'i');
  const visible = (color, alpha) => alpha > 0 && color !== '#ffffff' && color !== 'transparent';
  const save = () => stack.push({ ...st });
  const restore = () => {
    if (stack.length) st = stack.pop();
  };

  const FILLS = new Set([OPS.fill, OPS.eoFill]);
  const STROKES = new Set([OPS.stroke, OPS.closeStroke]);
  const BOTH = new Set([OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

  const { fnArray, argsArray } = list;
  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save:
        save();
        break;
      case OPS.restore:
        restore();
        break;
      case OPS.transform:
        st.m = mul(st.m, a);
        break;
      case OPS.setLineWidth:
        st.lw = a[0];
        break;
      case OPS.setGState:
        for (const [key, value] of a[0] || []) {
          if (key === 'ca') st.fa = value;
          else if (key === 'CA') st.sa = value;
          else if (key === 'LW') st.lw = value;
          else if (key === 'Font') st.font = value[0];
        }
        break;
      case OPS.setFillRGBColor:
        st.fill = a[0];
        break;
      case OPS.setStrokeRGBColor:
        st.stroke = a[0];
        break;
      case OPS.setFillTransparent:
        st.fill = 'transparent';
        break;
      case OPS.setStrokeTransparent:
        st.stroke = 'transparent';
        break;
      case OPS.setFillColorN:
        st.fill = 'pattern';
        break;
      case OPS.setStrokeColorN:
        st.stroke = 'pattern';
        break;
      case OPS.clip:
      case OPS.eoClip:
        pendingClip = true;
        break;
      case OPS.constructPath: {
        const [op, , mm] = a;
        const ok = mm && mm.length === 4 && [...mm].every(Number.isFinite) && mm[2] >= mm[0] && mm[3] >= mm[1];
        const box = ok ? transformBox(st.m, mm) : null;
        const stroked = (STROKES.has(op) || BOTH.has(op)) && visible(st.stroke, st.sa);
        const filled = (FILLS.has(op) || BOTH.has(op)) && visible(st.fill, st.fa);
        if (box && (stroked || filled)) {
          // 線は太さの分だけ広い (太い線で帯や棒を描く PDF がある)
          const pad = stroked ? (st.lw * Math.sqrt(Math.abs(st.m[0] * st.m[3] - st.m[1] * st.m[2]))) / 2 : 0;
          const w = box[2] - box[0];
          const h = box[3] - box[1];
          const px = h < w * 0.05 ? 0 : pad;
          const py = w < h * 0.05 ? 0 : pad;
          push([box[0] - px, box[1] - py, box[2] + px, box[3] + py], 'p');
        }
        if (pendingClip) {
          st.clip = box ? intersect(st.clip, box) : [0, 0, -1, -1];
          pendingClip = false;
        }
        break;
      }
      case OPS.setFont:
        st.font = a[0];
        break;
      case OPS.showText:
      case OPS.showSpacedText:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText: {
        if (!clips.has(st.font)) clips.set(st.font, []);
        const seen = clips.get(st.font);
        if (!seen.some((c) => c.every((v, k) => v === st.clip[k]))) seen.push(st.clip);
        break;
      }
      case OPS.shadingFill:
        push(st.clip, 'p');
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
      case OPS.paintSolidColorImageMask:
        unit(st.m);
        break;
      case OPS.paintImageXObjectRepeat: {
        const [, sx, sy, pos] = a;
        for (let k = 0; k + 1 < pos.length; k += 2) unit(mul(st.m, [sx, 0, 0, sy, pos[k], pos[k + 1]]));
        break;
      }
      case OPS.paintImageMaskXObjectRepeat: {
        const [, sx, kx, ky, sy, pos] = a;
        for (let k = 0; k + 1 < pos.length; k += 2) unit(mul(st.m, [sx, kx, ky, sy, pos[k], pos[k + 1]]));
        break;
      }
      case OPS.paintInlineImageXObjectGroup:
        for (const e of a[1] || []) unit(mul(st.m, e.transform || IDENTITY));
        break;
      case OPS.paintImageMaskXObjectGroup:
        for (const e of a[0] || []) unit(mul(st.m, e.transform || IDENTITY));
        break;
      case OPS.beginGroup: {
        save();
        const g = a[0] || {};
        if (g.bbox) st.clip = intersect(st.clip, transformBox(g.matrix ? mul(st.m, g.matrix) : st.m, g.bbox));
        break;
      }
      case OPS.endGroup:
        restore();
        break;
      case OPS.paintFormXObjectBegin: {
        save();
        const [matrix, bbox] = a;
        if (matrix) st.m = mul(st.m, matrix);
        if (bbox) st.clip = intersect(st.clip, transformBox(st.m, bbox));
        forms.push({ from: boxes.length, clip: st.clip });
        break;
      }
      case OPS.paintFormXObjectEnd: {
        const f = forms.pop();
        restore();
        // 絵を含む取り込みは、全体で 1 枚の図とみなす。ページ全体を取り込んだものは、中の絵を 1 つずつ残す
        if (f && boxes.length > f.from && area(f.clip) < area(page) * 0.75) {
          boxes.length = f.from;
          boxes.push({ x0: r1(f.clip[0]), y0: r1(f.clip[1]), x1: r1(f.clip[2]), y1: r1(f.clip[3]), k: 'f' });
        }
        break;
      }
      default:
        break;
    }
  }

  const seen = new Set();
  const unique = boxes.filter((b) => {
    const key = `${b.x0},${b.y0},${b.x1},${b.y1},${b.k}`;
    return !seen.has(key) && seen.add(key);
  });
  return { boxes: unique.length > MAX_BOXES ? coalesce(unique) : unique, clips };
}

function coalesce(boxes) {
  const out = [];
  for (const b of boxes) {
    const hit = out.find((o) => o.k === b.k && b.x0 <= o.x1 + 1 && b.x1 >= o.x0 - 1 && b.y0 <= o.y1 + 1 && b.y1 >= o.y0 - 1);
    if (hit) {
      hit.x0 = Math.min(hit.x0, b.x0);
      hit.y0 = Math.min(hit.y0, b.y0);
      hit.x1 = Math.max(hit.x1, b.x1);
      hit.y1 = Math.max(hit.y1, b.y1);
    } else out.push({ ...b });
  }
  return out;
}
