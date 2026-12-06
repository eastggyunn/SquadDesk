/**
 * 시간대 라이브 배경의 색 — 하루를 몇 개의 장면(밤·새벽·낮·노을·저녁)으로 나누고,
 * 지금 시각이 두 장면 사이 어디쯤인지에 따라 색을 섞는다. 그래서 낮에서 밤으로 "점점" 어두워진다.
 * 라이트·다크 테마는 같은 흐름을 따르되 밝기만 다르다(라이트는 밤에도 패널 글자가 읽히는 정도까지만 어두워진다).
 */

type Rgba = readonly [number, number, number, number];

interface SkyScene {
  /** 하루 중 시각(0~24). */
  hour: number;
  /** 왼쪽 위·오른쪽 위·아래 가운데 색 번짐. */
  blobs: readonly [Rgba, Rgba, Rgba];
  /** 바탕 세로 그라데이션(위 → 아래). */
  top: Rgba;
  bottom: Rgba;
}

const hex = (value: string, alpha = 1): Rgba => {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
};

const LIGHT_NIGHT: Omit<SkyScene, "hour"> = {
  blobs: [[120, 130, 205, 0.55], [150, 125, 200, 0.45], [90, 140, 175, 0.45]],
  top: hex("#d6d8e1"),
  bottom: hex("#c6c9d4"),
};
const LIGHT_DUSK: Omit<SkyScene, "hour"> = {
  blobs: [[135, 135, 215, 0.65], [175, 125, 195, 0.55], [95, 155, 185, 0.5]],
  top: hex("#dfe0e7"),
  bottom: hex("#cfd1da"),
};
const DARK_NIGHT: Omit<SkyScene, "hour"> = {
  blobs: [[40, 50, 125, 0.34], [70, 50, 125, 0.24], [20, 80, 105, 0.22]],
  top: hex("#111217"),
  bottom: hex("#07080a"),
};
const DARK_DUSK: Omit<SkyScene, "hour"> = {
  blobs: [[60, 62, 155, 0.36], [110, 60, 140, 0.28], [30, 100, 120, 0.25]],
  top: hex("#15161b"),
  bottom: hex("#0a0a0d"),
};

/** 낮 — 하늘색·분홍·민트(기존 고정 바탕과 같은 색). 10시~16시 동안 그대로 유지한다. */
const LIGHT_DAY: Omit<SkyScene, "hour"> = {
  blobs: [[140, 180, 250, 0.85], [250, 180, 210, 0.75], [150, 225, 200, 0.8]],
  top: hex("#ecedef"),
  bottom: hex("#dedfe3"),
};
const DARK_DAY: Omit<SkyScene, "hour"> = {
  blobs: [[70, 105, 210, 0.42], [170, 90, 160, 0.3], [40, 160, 140, 0.3]],
  top: hex("#1b1c20"),
  bottom: hex("#0d0e10"),
};

const LIGHT_SCENES: SkyScene[] = [
  { hour: 0, ...LIGHT_NIGHT },
  { hour: 5, ...LIGHT_NIGHT },
  // 새벽 — 복숭아·분홍·라벤더
  { hour: 7, blobs: [[250, 190, 170, 0.8], [240, 170, 200, 0.7], [190, 180, 240, 0.7]], top: hex("#eeeaea"), bottom: hex("#e2dde0") },
  { hour: 10, ...LIGHT_DAY },
  { hour: 16, ...LIGHT_DAY },
  // 노을 — 살구·산호·보라
  { hour: 18.5, blobs: [[250, 170, 120, 0.85], [240, 140, 170, 0.75], [170, 150, 230, 0.7]], top: hex("#ece6e2"), bottom: hex("#ddd6d6") },
  { hour: 21, ...LIGHT_DUSK },
  { hour: 24, ...LIGHT_NIGHT },
];

const DARK_SCENES: SkyScene[] = [
  { hour: 0, ...DARK_NIGHT },
  { hour: 5, ...DARK_NIGHT },
  { hour: 7, blobs: [[170, 100, 90, 0.35], [150, 80, 120, 0.3], [80, 90, 170, 0.3]], top: hex("#1b1a1d"), bottom: hex("#0d0d10") },
  { hour: 10, ...DARK_DAY },
  { hour: 16, ...DARK_DAY },
  { hour: 18.5, blobs: [[200, 110, 60, 0.38], [170, 70, 110, 0.32], [90, 80, 180, 0.3]], top: hex("#1d1a1a"), bottom: hex("#0e0d0e") },
  { hour: 21, ...DARK_DUSK },
  { hour: 24, ...DARK_NIGHT },
];

const mix = (a: Rgba, b: Rgba, t: number) => a.map((value, index) => value + (b[index] - value) * t) as unknown as Rgba;
const css = ([r, g, b, a]: Rgba) => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${a.toFixed(3)})`;

/** 지금 시각(소수 시간)에 맞는 배경 색을 CSS 변수 값으로 돌려준다. */
export function skyColors(hour: number, isLight: boolean): Record<string, string> {
  const scenes = isLight ? LIGHT_SCENES : DARK_SCENES;
  const h = ((hour % 24) + 24) % 24;
  const nextIndex = scenes.findIndex((scene) => scene.hour > h);
  const to = scenes[nextIndex];
  const from = scenes[nextIndex - 1];
  // 장면 사이를 부드럽게(시작·끝이 완만한 곡선으로) 넘어간다.
  const linear = (h - from.hour) / (to.hour - from.hour);
  const t = linear * linear * (3 - 2 * linear);
  return {
    "--sky-a": css(mix(from.blobs[0], to.blobs[0], t)),
    "--sky-b": css(mix(from.blobs[1], to.blobs[1], t)),
    "--sky-c": css(mix(from.blobs[2], to.blobs[2], t)),
    "--sky-top": css(mix(from.top, to.top, t)),
    "--sky-bottom": css(mix(from.bottom, to.bottom, t)),
  };
}
