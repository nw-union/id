// にゅーチャンのアニメーションで使う絵のデータ。1 文字 = 1 ドット（または 1 マス）

// 月（三日月）。y のところが黄色いドット
export const MOON_ART = [
  "....yyyy....",
  "..yyyyy.....",
  ".yyyyy......",
  ".yyyy.......",
  "yyyy........",
  "yyyy........",
  "yyyy........",
  "yyyy........",
  ".yyyy.......",
  ".yyyyy......",
  "..yyyyy.....",
  "....yyyy....",
];

// 「NWU」のロゴ。昔のパソコンの起動画面のような、$ と線の文字で組んだ大きな文字
export const LOGO_ART = [
  " /$$   /$$   /$$      /$$   /$$   /$$",
  "| $$$ | $$  | $$  /$ | $$  | $$  | $$",
  "| $$$$| $$  | $$ /$$$| $$  | $$  | $$",
  "| $$ $$ $$  | $$/$$ $$ $$  | $$  | $$",
  "| $$  $$$$  | $$$$_  $$$$  | $$  | $$",
  "| $$\\  $$$  | $$$/ \\  $$$  | $$  | $$",
  "| $$ \\  $$  | $$/   \\  $$  |  $$$$$$/",
  "|__/  \\__/  |__/     \\__/   \\______/ ",
];
export const LOGO_COLS = LOGO_ART[0].length;
export const LOGO_ROWS = LOGO_ART.length;
// 各行の、左端の文字から右端の文字までの範囲（背景の文字を出さない範囲）
export const LOGO_SPAN = LOGO_ART.map(
  (r) => [r.search(/\S/), r.trimEnd().length - 1] as const,
);
// タップするたびに順に変わる、ロゴの色
export const LOGO_COLORS = [
  "#d8d2c8",
  "#4fb6cc",
  "#e8b83a",
  "#d6602f",
  "#e0958c",
  "#7cc28a",
];

// ドットの色。ここにない文字（.）は透明
export const PALETTE: Record<string, string> = {
  r: "#c85c53",
  d: "#7f3736",
  w: "#eee5d6",
  p: "#2a1a1b",
  o: "#4a1f20",
  n: "#e0958c",
  m: "#6a2728",
  t: "#e0958c",
  f: "#fdfbf7",
  y: "#f2d889",
};

// 赤い猫のおばけ。左半分だけ書いて、左右反転して全体を作る
const HEAD = [
  "..r..........",
  "..rr.........",
  "..rdr........",
  "..rddr.......",
  "..rdddr......",
  "..rdddrrrrrrr",
  "..rddrrrrrrrr",
  "..rrrrrrrrrrr",
  "..rrrrrrrrrrr",
  ".rrrroooorrrr",
  ".rrrowwwworrr",
  ".rrowwppwworr",
  ".rrowwppwworr",
  ".rrrowwwworrr",
  ".rrrroooorrrr",
  ".oorrrrrrrrrn",
  ".rrrrrrrrrrrr",
];
const EYES_ROW = 9; // HEAD のうち、目の部分（6 行）が始まる行
const EYES_SHUT = [
  ".rrrrrrrrrrrr",
  ".rrrrrrrrrrrr",
  ".rrrrrrrrrrrr",
  ".rroooooorrrr",
  ".rrrrrrrrrrrr",
  ".rrrrrrrrrrrr",
];
const MOUTH_OPEN = [
  ".orrrrrrooooo",
  ".rrrrrrofmfmm",
  ".rrrrrrommmmm",
  "rrrrrrrommmmm",
  "rrrrrrromtttt",
  "rrrrrrrottftt",
  ".rrrrrrrooooo",
];
const MOUTH_SHUT = [
  ".orrrrrrrrrrr",
  ".rrrrrrrroooo",
  ".rrrrrrrrrfrr",
  "rrrrrrrrrrrrr",
  "rrrrrrrrrrrrr",
  "rrrrrrrrrrrrr",
  ".rrrrrrrrrrrr",
];
const BODY = [
  ".rrrrrrrrrrrr",
  "..rrrrrrrrrrr",
  "..rrrrrrrrrrr",
  "..rrrrrrrrrrr",
  "..rrrrrrrrrrr",
  "..rr.rrrrrrrr",
  "..r...rrr.rrr",
  ".......r...r.",
];
const FEET_STEP = ["..r.rrr.rrr.r", "....r...r...."];

export type CatPose = {
  talk: boolean; // 口を開ける
  shut: boolean; // 目を閉じる
  step: boolean; // 歩いて足を出す
  lookRight: boolean; // 右を見る
};

const mirror = (half: string) => half + [...half].reverse().join("");

// 姿勢ごとの絵は 16 通りしかないので、一度作ったものを使い回す
const catCache = new Map<string, string[]>();
export function catSprite(pose: CatPose): string[] {
  const key = `${+pose.talk}${+pose.shut}${+pose.step}${+pose.lookRight}`;
  let rows = catCache.get(key);
  if (!rows) {
    const head = HEAD.slice();
    if (pose.shut) head.splice(EYES_ROW, EYES_SHUT.length, ...EYES_SHUT);
    const body = pose.step ? [...BODY.slice(0, -2), ...FEET_STEP] : BODY;
    rows = [...head, ...(pose.talk ? MOUTH_OPEN : MOUTH_SHUT), ...body].map(
      mirror,
    );
    if (pose.lookRight) rows = rows.map((l) => l.replace(/wwppww/g, "wwwppw"));
    catCache.set(key, rows);
  }
  return rows;
}
