// にゅーチャンのアニメーション。黒い背景に文字がちらつきながら雲・地面・ベンチを形づくり、
// 赤い猫のおばけがベンチでしゃべって眠り、右へ歩いて次のベンチに座るのを繰り返す
import {
  catSprite,
  LOGO_ART,
  LOGO_COLORS,
  LOGO_COLS,
  LOGO_ROWS,
  LOGO_SPAN,
  MOON_ART,
  PALETTE,
} from "./art";

const BG = "#1a1a1e";
// 全体の大きさ。1 より小さいと、文字・ロゴ・月・にゅーチャンがまとめて小さくなる
// （画面の CSS の px を SCALE で割った大きさの画面として描き、縮めて表示する）
export const SCALE = 0.85;
const GLYPHS = "-–—=≡<>·•■0123456789";
const MONO = "ui-monospace,Menlo,Consolas,monospace";
const MOON_RADIUS = 34; // 月のまわりで雲を出さない半径（px）

// 背景の文字の色。明るさ 138〜209 の 72 段階を先に作っておく
const SHADES = 72;
const GRAY = Array.from({ length: SHADES }, (_, i) => {
  const l = 138 + i;
  return `rgb(${l},${l - 5},${l - 11})`;
});
const LAMP_LIGHT = Array.from({ length: SHADES }, (_, i) => {
  const l = 138 + i;
  return `rgb(${l + 28},${l},${l - 48})`;
});

// 1 周の流れ（秒）: しゃべる → 眠る → 飛び降りる → 右へ歩く → 次のベンチに飛び乗る
const T_TALK = 4;
const T_SLEEP = 5;
const T_SIT = T_TALK + T_SLEEP;
const T_HOP = 0.6;
const SPEED = 9; // 歩く速さ（マス / 秒）

// 枯れ木の枝: [向き（-1 左 / 1 右）, 幹のどの高さから伸びるか]
const BRANCHES = [
  [-1, 0],
  [1, 0],
  [-1, 4],
  [1, 3],
] as const;

// 背景のマスのうち、景色が流れても変わらないもの
const MASK_LOGO = 1;
const MASK_MOON = 2;

// ゆっくり動く雲の濃さ（-1〜1）
function noise(cx: number, cy: number, t: number) {
  return (
    (Math.sin(cx * 0.11 + t * 0.6 + cy * 0.3) +
      Math.sin(cx * 0.047 - cy * 0.55 - t * 0.35) +
      Math.sin(cx * 0.023 + cy * 0.9 + t * 0.2)) /
    3
  );
}

// 座標から決まる乱数（0〜1）。同じ場所には同じ文字が出るので、流しても景色が崩れない
function hash(a: number, b: number, k = 0) {
  const n = Math.sin(a * 127.1 + b * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

// しゃべっている区間（0.6 秒しゃべって 0.6 秒休む）
const isTalking = (ts: number) =>
  ts % 1200 < 700 && Math.floor(ts / 130) % 2 === 0;

type Thing = { type: "bench" | "lamp" | "tree"; left: number; w: number };
type State = "sit" | "sleep" | "down" | "walk" | "up";

// 画面の大きさで決まる値。リサイズのときだけ計算する
type Layout = ReturnType<typeof computeLayout>;
function computeLayout() {
  const W = innerWidth / SCALE;
  const H = innerHeight / SCALE;
  const narrow = innerWidth < 600;
  const cw = narrow ? 7 : 9; // 文字のマスの幅
  const ch = narrow ? 12 : 15; // 文字のマスの高さ
  const cols = Math.ceil(W / cw);
  const rows = Math.ceil(H / ch);
  const benchW = Math.min(cols - 6, Math.max(20, Math.round(cols * 0.17)));
  const px = Math.max(3, Math.round(cw * 0.6)); // にゅーチャンの 1 ドット

  // 月は遠いので流れない。ロゴに重ならないよう、ロゴより上に置く
  const moon = { x: Math.round(W * 0.78), y: 72 };

  // ロゴは、画面の高さの 25% のところに真ん中を置く。ただし月より下、画面の上端より下に収める
  const s = Math.max(1, Math.min(1.25, (W * 0.8) / (LOGO_COLS * cw)));
  const lw = cw * s;
  const lh = ch * s;
  const logoW = LOGO_COLS * lw;
  const logoX = Math.round(W / 2 - logoW / 2);
  const minTop = logoX + logoW > moon.x - MOON_RADIUS ? 110 : 16;
  const logoY = Math.max(minTop, Math.round(H * 0.25 - (LOGO_ROWS * lh) / 2));

  return {
    W,
    H,
    // この画面の 1px が、canvas の何ピクセルになるか（高解像度の画面では 2 倍）
    dpr: Math.min(2, devicePixelRatio || 1) * SCALE,
    cw,
    ch,
    cols,
    rows,
    benchW,
    period: cols + benchW + 20, // ベンチの間隔（マス）
    groundRow: Math.round(rows * 0.88),
    seatRow: Math.round(rows * 0.82),
    px,
    moon,
    moonPx: Math.max(3, Math.round(px * 0.9)),
    logo: { s, lw, lh, x: logoX, y: logoY, bottom: logoY + LOGO_ROWS * lh },
  };
}

// ロゴと月のマス。背景の文字を出さない（または減らす）
function computeMask(l: Layout) {
  const mask = new Uint8Array(l.cols * l.rows);
  for (let cy = 0; cy < l.rows; cy++) {
    for (let cx = 0; cx < l.cols; cx++) {
      const r = Math.floor((cy * l.ch + l.ch / 2 - l.logo.y) / l.logo.lh);
      const c = Math.floor((cx * l.cw + l.cw / 2 - l.logo.x) / l.logo.lw);
      if (r >= 0 && r < LOGO_ROWS) {
        const [a, b] = LOGO_SPAN[r];
        if (c >= a - 1 && c <= b + 1) {
          mask[cy * l.cols + cx] = MASK_LOGO;
          continue;
        }
      }
      const d = Math.hypot(cx * l.cw - l.moon.x, (cy * l.ch - l.moon.y) * 1.2);
      if (d < MOON_RADIUS) mask[cy * l.cols + cx] = MASK_MOON;
    }
  }
  return mask;
}

export type SceneEvents = {
  // ロゴの下端（ボタンを置く位置）が変わった
  onLogoBottom(y: number): void;
  // にゅーチャンの頭の位置が変わった
  onCatTop(y: number): void;
};

export type Scene = {
  bounce(): void; // 跳ねて、ロゴの色を変える
  pause(): void; // にゅーチャンと景色を止める（文字のちらつきは止めない）
  resume(): void; // 止めたところから動かす
  destroy(): void;
};

export function startScene(
  canvas: HTMLCanvasElement,
  events: SceneEvents,
): Scene {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d に対応していません");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let l = computeLayout();
  let mask = computeMask(l);
  let logoColor = 0;
  const logoImage = document.createElement("canvas");

  // ロゴはにじみ（shadowBlur）が重いので、色か大きさが変わったときだけ別の canvas に描いておく
  function renderLogo() {
    const { s, lw, lh } = l.logo;
    const pad = Math.ceil(8 * s);
    logoImage.width = Math.ceil((LOGO_COLS * lw + pad * 2) * l.dpr);
    logoImage.height = Math.ceil((LOGO_ROWS * lh + pad * 2) * l.dpr);
    const g = logoImage.getContext("2d");
    if (!g) return;
    g.setTransform(l.dpr, 0, 0, l.dpr, 0, 0);
    g.font = `${Math.round((l.ch - 2) * s)}px ${MONO}`;
    g.textBaseline = "top";
    g.fillStyle = g.shadowColor = LOGO_COLORS[logoColor];
    g.shadowBlur = 4 * s; // ブラウン管のようににじませる
    // $ が文字の面、/ \ | _ は立体の影なので、暗くして奥に引っ込める
    LOGO_ART.forEach((row, ry) => {
      [...row].forEach((c, rx) => {
        if (c === " ") return;
        g.globalAlpha = c === "$" ? 1 : 0.45;
        g.fillText(c, pad + rx * lw, pad + ry * lh);
      });
    });
  }

  function resize() {
    l = computeLayout();
    mask = computeMask(l);
    canvas.width = l.W * l.dpr;
    canvas.height = l.H * l.dpr;
    ctx?.setTransform(l.dpr, 0, 0, l.dpr, 0, 0);
    renderLogo();
    events.onLogoBottom(l.logo.bottom * SCALE);
  }
  resize();
  addEventListener("resize", resize);

  // 景色の物（マス単位）。ベンチは period マスごとに 1 つ置いてあり、間に街灯と枯れ木がある
  function thingsAt(ox: number): Thing[] {
    const w = l.benchW;
    const P = l.period;
    const base = Math.round((l.cols - w) / 2);
    const gap = P - w;
    const k = Math.floor(ox / P);
    const o = Math.floor(ox);
    const out: Thing[] = [];
    for (let i = k - 1; i <= k + 1; i++) {
      const b = base + i * P - o;
      out.push(
        { type: "bench", left: b, w },
        { type: "lamp", left: b + w + Math.round(gap * 0.3), w: 7 },
        { type: "tree", left: b + w + Math.round(gap * 0.62), w: 15 },
      );
    }
    return out.filter((t) => t.left < l.cols + 8 && t.left + t.w > -8);
  }

  // 物のマスに文字が出る確率。街灯の明かりは黄色くする。物がなければ 0
  let thingLamp = false;
  function thingDensity(o: Thing, cx: number, cy: number): number {
    const u = cx - o.left;
    const g = l.groundRow;
    thingLamp = false;
    if (o.type === "bench") {
      if (u < 0 || u >= o.w) return 0;
      const seat = l.seatRow;
      const back = seat - 5;
      if (cy >= back && cy < back + 4) return (cy - back) % 2 ? 0.35 : 0.75; // 背もたれ
      if (cy >= seat - 1 && cy <= seat) return 0.85; // 座面
      if (cy > seat && cy < g && (u === 2 || u === o.w - 3)) return 0.9; // 脚
      return 0;
    }
    if (o.type === "lamp") {
      const top = g - 18;
      if (cy >= top && cy <= top + 1 && u >= 0 && u < o.w) {
        thingLamp = true; // 笠
        return 0.95;
      }
      if (cy > top + 1 && cy < g && u === 3) return 0.9; // 柱
      const k = cy - top - 2; // 下に広がる明かり
      if (k >= 0 && cy < g && Math.abs(u - 3) < k * 0.45 + 1) {
        thingLamp = true;
        return 0.22 * (1 - k / 18);
      }
      return 0;
    }
    // 枯れ木: 幹と、斜めに伸びる枝
    const mid = 7;
    const trunkTop = g - 7;
    if (cy >= trunkTop && cy < g && (u === mid || u === mid + 1)) return 0.9;
    const h = trunkTop - cy;
    if (h > 0 && h <= 8) {
      for (const [side, start] of BRANCHES) {
        const bx = mid + 0.5 + side * (h - start) * 0.9;
        if (h > start && Math.abs(u - bx) < 0.6) return 0.8;
      }
    }
    return 0;
  }

  // マスに文字が出る確率（p）と、そのマスの世界での列（wx）。遠いものほどゆっくり流れる
  const cell = { p: 0, wx: 0, lamp: false };
  function density(
    cx: number,
    cy: number,
    t: number,
    ox: number,
    things: Thing[],
  ) {
    const y = cy / l.rows;
    const near = cx + Math.floor(ox);
    const m = mask[cy * l.cols + cx];
    cell.lamp = false;
    cell.wx = near;
    if (y > 0.88) {
      cell.p = 0.55 + (y - 0.88) * 4; // 地面
      return;
    }
    if (m === MASK_LOGO) {
      cell.p = 0; // ロゴの後ろは文字を出さない
      return;
    }
    for (const o of things) {
      const p = thingDensity(o, cx, cy);
      if (p > 0) {
        cell.p = p;
        cell.lamp = thingLamp;
        return;
      }
    }
    if (y > 0.84) {
      cell.p = 0.08;
    } else if (m === MASK_MOON) {
      cell.p = 0.01;
      cell.wx = cx;
    } else if (y < 0.32) {
      // 雲の帯（上に寄せる）
      cell.wx = cx + Math.floor(ox * 0.35);
      const band = Math.max(0, 1 - Math.abs(y - 0.14) / 0.17);
      cell.p = Math.max(0, noise(cell.wx, cy, t) + 0.25) * band * 1.3;
    } else {
      cell.p = 0.015; // まばらな星
      cell.wx = cx + Math.floor(ox * 0.15);
    }
  }

  function timeline(ts: number): { state: State; ox: number; f: number } {
    if (reduce) return { state: "sit", ox: 0, f: 0 };
    const P = l.period;
    const T_WALK = P / SPEED;
    const cycle = T_SIT + T_HOP * 2 + T_WALK;
    const sec = ts / 1000;
    const n = Math.floor(sec / cycle);
    const u = sec - n * cycle;
    const o = n * P;
    if (u < T_TALK) return { state: "sit", ox: o, f: 0 };
    if (u < T_SIT) return { state: "sleep", ox: o, f: (u - T_TALK) / T_SLEEP };
    if (u < T_SIT + T_HOP)
      return { state: "down", ox: o, f: (u - T_SIT) / T_HOP };
    if (u < T_SIT + T_HOP + T_WALK)
      return { state: "walk", ox: o + (u - T_SIT - T_HOP) * SPEED, f: 0 };
    return { state: "up", ox: o + P, f: (u - T_SIT - T_HOP - T_WALK) / T_HOP };
  }

  // ドットの端を canvas のピクセルにそろえて描く。縮めて描くとドットの境目が半端な位置になり、
  // すき間の線が見えるため
  function drawSprite(rows: string[], dx: number, dy: number, px: number) {
    if (!ctx) return;
    const edge = (v: number) => Math.round(v * l.dpr);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    rows.forEach((row, yy) => {
      const top = edge(dy + yy * px);
      const h = edge(dy + (yy + 1) * px) - top;
      for (let xx = 0; xx < row.length; xx++) {
        const color = PALETTE[row[xx]];
        if (!color) continue;
        const left = edge(dx + xx * px);
        ctx.fillStyle = color;
        ctx.fillRect(left, top, edge(dx + (xx + 1) * px) - left, h);
      }
    });
    ctx.restore();
  }

  // 止めている間の時間はあとで差し引くので、動かすと止めたところから動き出す
  let paused = false;
  let pauseAt = 0;
  let pausedTotal = 0;
  let rawNow = 0;
  let last = 0;
  let hop = 0;
  let hopV = 0;
  let catTop = Number.NaN;
  let frame = 0;

  function draw(raw: number) {
    if (!ctx) return;
    rawNow = raw;
    const ts = paused ? pauseAt : raw - pausedTotal; // にゅーチャンと景色の時間
    const dt = Math.min(50, ts - last || 16);
    last = ts;
    const t = reduce ? 0 : raw / 1000; // 文字のちらつきは止めている間も続ける

    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, l.W, l.H);

    const tl = timeline(ts);
    const things = thingsAt(tl.ox);
    if (hop || hopV) {
      hop += (hopV * dt) / 16;
      hopV += (0.3 * dt) / 16;
      if (hop >= 0) hop = hopV = 0;
    }

    // にゅーチャンの姿勢と位置
    const { px } = l;
    const sleep = tl.state === "sleep";
    const sit = tl.state === "sit" || sleep;
    const walk = tl.state === "walk";
    const say = !paused && tl.state === "sit" && !reduce && isTalking(ts);
    const blink = !reduce && ts % 3600 < 140;
    // 歩くときは足を出し、座っているときは揺れ、眠っている間はゆっくり息をする
    const bob =
      reduce || paused
        ? 0
        : walk
          ? Math.floor(ts / 150) % 2
          : sleep
            ? Math.floor(ts / 900) % 2
            : sit
              ? Math.floor(ts / 400) % 2
              : 0;
    // 止めている間は、正面を向いて口を開ける
    const sprite = paused
      ? catSprite({ talk: true, shut: false, step: false, lookRight: false })
      : catSprite({
          talk: say,
          shut: sleep || blink,
          step: walk && Math.floor(ts / 150) % 2 === 1,
          lookRight: !sit,
        });
    const dw = sprite[0].length * px;
    const dh = sprite.length * px;
    const ySeat = (l.seatRow - 1) * l.ch - dh + px * 2;
    const yGround = l.groundRow * l.ch - dh + px * 2;
    let yBase = sit ? ySeat : walk ? yGround : 0;
    if (tl.state === "down" || tl.state === "up") {
      const [a, b] = tl.state === "down" ? [ySeat, yGround] : [yGround, ySeat];
      yBase = a + (b - a) * tl.f - Math.sin(Math.PI * tl.f) * px * 8;
    }
    const dx = Math.round(l.W / 2 - dw / 2);
    const dy = Math.round(yBase + hop * px + bob * px);
    if (dy !== catTop) {
      catTop = dy;
      events.onCatTop(dy * SCALE);
    }

    // 背景の文字。それぞれ自分の間隔で入れ替わって、ちらつく
    ctx.font = `${l.ch - 2}px ${MONO}`;
    ctx.textBaseline = "top";
    for (let cy = 0; cy < l.rows; cy++) {
      for (let cx = 0; cx < l.cols; cx++) {
        density(cx, cy, t, tl.ox, things);
        if (cell.p <= 0) continue;
        const X = cx * l.cw;
        const Y = cy * l.ch;
        // にゅーチャンのドットに重なる文字だけ消す（周りに黒い縁を作らない）
        const sx = Math.floor((X + l.cw / 2 - dx) / px);
        const sy = Math.floor((Y + l.ch / 2 - dy) / px);
        if (PALETTE[sprite[sy]?.[sx]]) continue;
        const { wx } = cell;
        const sv =
          (hash(wx, cy) + Math.floor(t * 0.15 + hash(wx, cy, 2) * 10) * 0.618) %
          1;
        if (sv >= cell.p) continue;
        const gi =
          (Math.floor(hash(wx, cy, 1) * GLYPHS.length) +
            Math.floor(t * 1.2 + hash(wx, cy, 3) * 10)) %
          GLYPHS.length;
        const shade = ((sv * 500) | 0) % SHADES;
        ctx.fillStyle = cell.lamp ? LAMP_LIGHT[shade] : GRAY[shade];
        ctx.fillText(GLYPHS[gi], X, Y);
      }
    }

    // ロゴ・月・にゅーチャン
    const pad = Math.ceil(8 * l.logo.s);
    ctx.drawImage(
      logoImage,
      l.logo.x - pad,
      l.logo.y - pad,
      logoImage.width / l.dpr,
      logoImage.height / l.dpr,
    );
    const half = (MOON_ART.length / 2) * l.moonPx;
    drawSprite(MOON_ART, l.moon.x - half, l.moon.y - half, l.moonPx);
    drawSprite(sprite, dx, dy, px);

    // しゃべった声が文字になって流れていく
    if (say) {
      const k = (ts % 700) / 700;
      ctx.fillStyle = `rgba(224,149,140,${1 - k})`;
      ctx.fillText(")", dx + dw + px + k * px * 10, dy + px * 19 - k * px * 3);
      ctx.fillText("(", dx - px * 2 - k * px * 10, dy + px * 19 - k * px * 3);
    }
    // 寝息の z が頭の上に浮かんでいく
    if (sleep && !reduce && !paused) {
      for (let i = 0; i < 3; i++) {
        const k = (ts / 1800 + i / 3) % 1;
        ctx.fillStyle = `rgba(212,206,196,${Math.sin(Math.PI * k)})`;
        ctx.font = `${l.ch - 4 + Math.round(k * 6)}px ${MONO}`;
        ctx.fillText(
          i % 2 ? "Z" : "z",
          dx + dw * 0.8 + k * px * 8,
          dy - px * 2 - k * px * 12,
        );
      }
    }
    frame = requestAnimationFrame(draw);
  }
  frame = requestAnimationFrame(draw);

  return {
    bounce() {
      if (!hop) {
        hopV = -3;
        hop = -0.1;
      }
      logoColor = (logoColor + 1) % LOGO_COLORS.length;
      renderLogo();
    },
    pause() {
      if (paused) return;
      paused = true;
      pauseAt = rawNow - pausedTotal;
    },
    resume() {
      if (!paused) return;
      paused = false;
      pausedTotal = rawNow - pauseAt;
    },
    destroy() {
      cancelAnimationFrame(frame);
      removeEventListener("resize", resize);
    },
  };
}
