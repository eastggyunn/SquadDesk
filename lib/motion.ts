import type { Transition } from "framer-motion";

/**
 * 앱 전체 모션 프리셋 — 시간+곡선 대신 스프링을 쓴다(iOS 방식).
 * 스프링은 도중에 목표가 바뀌어도 현재 속도를 이어받아 끊기지 않는다.
 * visualDuration = 눈에 보이는 도착 시간, bounce = 튕김. 모든 프리셋이 0이다 — 넘쳤다 돌아오는 움직임 없이 감속만 한다.
 * 새 모션은 여기서 고르고, 값을 화면마다 따로 만들지 않는다.
 */
export const SPRING = {
  /** 서랍 — 오른쪽에서 짧게(24px) 들어오며 나타난다. 협업툴이라 공간 이동 연출은 쓰지 않는다. */
  sheet: { type: "spring", visualDuration: 0.2, bounce: 0 },
  /** 가운데 모달 — 거의 보이지 않게(98%→100%) 또렷해진다. 쓰임은 MODAL_MOTION. */
  modal: { type: "spring", visualDuration: 0.18, bounce: 0 },
  /** 팝오버·달력·드롭다운 — 누른 버튼 쪽에서 빠르게 펼쳐진다. */
  popover: { type: "spring", visualDuration: 0.16, bounce: 0 },
  /** 높이·너비가 바뀌는 접기/펼치기 — 주변 레이아웃이 함께 움직인다. */
  collapse: { type: "spring", visualDuration: 0.3, bounce: 0 },
  /** 닫힘 — 열림보다 짧게 사라진다. */
  exit: { type: "spring", visualDuration: 0.22, bounce: 0 },
} as const satisfies Record<string, Transition>;

/**
 * 사이드바 접기/펼치기 — DesignBookmark "Sidebar collapse"의 스프링(stiffness·damping)을 그대로 옮겼다.
 * 위 SPRING들과 달리 살짝 넘쳤다 자리 잡는다(감쇠비 0.7~0.75). 사용자가 이 움직임을 골랐다.
 */
export const SIDEBAR_SPRING = {
  /** 접기 버튼 화살표가 뒤집히는 회전. */
  arrow: { type: "spring", stiffness: 300, damping: 22 },
  /** 선택된 메뉴 뒤 배경이 새 항목으로 따라가는 움직임. */
  highlight: { type: "spring", stiffness: 380, damping: 28 },
} as const satisfies Record<string, Transition>;

/**
 * 사이드 패널 열고 닫기 — 너비를 매 프레임 바꾸지 않고, 자리는 한 번에 바꾼 뒤 본문 판을 transform으로 옮긴다(FLIP).
 * 화면 너비만 한 큰 판이 254px를 움직이므로 출발이 너무 빠른 곡선(0.23,1,0.32,1)은 첫 몇 프레임에 크게 건너뛰어
 * 겹쳐 보였다 — 출발이 부드러운 iOS 서랍 곡선(DEPTH_CSS_TRANSITION과 같은 곡선)을 0.3초로 쓴다.
 */
export const PANEL_MS = 300;
export const PANEL_CSS_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** 접기 버튼으로 펼칠 때 패널 줄 하나가 10px 미끄러지며 또렷해지는 시간. */
export const PANEL_ROW_MS = 260;

/** 접기 버튼으로 패널을 펼칠 때 줄마다 들어오는 시차(초) — 첫 줄 0.06초 뒤, 그다음부터 0.04초씩. */
export const SIDEBAR_ROW_STAGGER = { start: 0.06, step: 0.04 } as const;

/** 레일·패널 아이콘에 마우스를 올리면 살짝 커지며 기울었다 돌아온다(DROPDOWN_SPRING.check로 톡 튄다). */
export const RAIL_ICON_HOVER = {
  on: { scale: 1.14, rotate: -6 },
  off: { scale: 1, rotate: 0 },
} as const;

/**
 * 검색 버튼(CommandSearch) — DesignBookmark "Command button"의 값을 그대로 옮겼다.
 * press: 누르거나 단축키를 누르는 동안 0.97로 눌림(약 200ms, 넘치지 않음).
 * open: 알약이 검색창으로 늘어나는 스프링(원본 bounce 30 → damping 34 - 6).
 * swap: 버튼 글자 ↔ 입력창이 흐려지며 바뀌는 전환.
 */
export const COMMAND_SPRING = {
  press: { stiffness: 520, damping: 34, mass: 0.6 },
  open: { type: "spring", stiffness: 300, damping: 28 },
  swap: { duration: 0.18, ease: [0.23, 1, 0.32, 1] },
} as const;

/**
 * 드롭다운(Select·Combobox 목록) — DesignBookmark "Spring dropdown"을 영상으로 보고 맞췄다.
 * reveal: 목록이 위에서부터 펼쳐지는 스프링(살짝 넘침). check: 고른 줄의 체크가 톡 튀어나옴.
 */
export const DROPDOWN_SPRING = {
  reveal: { type: "spring", stiffness: 420, damping: 30 },
  check: { type: "spring", stiffness: 520, damping: 16 },
  chevron: SIDEBAR_SPRING.arrow,
} as const;

/**
 * 떠 있는 목록·팝오버의 등장 — 기준 요소 쪽 가장자리(edge)에서부터 잘라 낸 영역을 넓혀 "펼쳐지게" 한다.
 * 글자가 찌그러지지 않고, 다 펼치면 clip을 풀어 그림자가 잘리지 않는다. 닫힐 때는 그 자리에서 짧게 사라진다.
 * Select·Combobox·멘션 목록·날짜 선택이 쓴다.
 */
export function revealFrom(edge: "top" | "bottom", radius = 12) {
  const hidden = {
    top: `inset(0% 0% 100% 0% round ${radius}px)`,
    bottom: `inset(100% 0% 0% 0% round ${radius}px)`,
  }[edge];
  return {
    initial: { opacity: 0, clipPath: hidden },
    animate: { opacity: 1, clipPath: `inset(0% 0% 0% 0% round ${radius}px)`, transitionEnd: { clipPath: "none" } },
    exit: { opacity: 0, scale: 0.97, transition: SPRING.exit },
    transition: { ...DROPDOWN_SPRING.reveal, opacity: { duration: 0.12, ease: "easeOut" } },
  } as const;
}

/**
 * 목록 항목의 등장 — 제자리에서 짧게 또렷해진다. 메뉴를 열 때마다 줄이 차례로 내려앉으면 산만해 보여
 * 시차·이동 없이 흐려짐만 남겼다.
 */
export const ITEM_FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  transition: { duration: 0.12, ease: "easeOut" },
} as const;

/** 감속 곡선(--ease-out) — 빨리 시작해 부드럽게 멈춘다. */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** 서랍·모달 닫힘 — 열림보다 짧게, 그 자리에서 사라진다. */
export const OVERLAY_EXIT = { duration: 0.12, ease: "easeOut" } as const satisfies Transition;

/** 가운데 모달 패널의 등장·퇴장. 모든 모달이 이 값을 그대로 펼쳐 쓴다({...MODAL_MOTION}). */
export const MODAL_MOTION = {
  initial: { opacity: 0, scale: 0.98 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.98, transition: OVERLAY_EXIT },
  transition: SPRING.modal,
} as const;

/** 버튼 옆에 뜨는 팝업(AnchoredPopover)의 등장·퇴장 — Stack panel 모양, 누른 쪽에서 97%→100%로 또렷해진다. */
export const POPOVER_MOTION = {
  initial: { opacity: 0, scale: 0.97 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, transition: OVERLAY_EXIT },
  transition: SPRING.popover,
} as const;

/** 배경 딤처럼 투명도만 바뀌는 요소. */
export const FADE = { duration: 0.2, ease: "easeOut" } as const satisfies Transition;

/**
 * 뒤 화면 깊이 효과(DepthContainer) 전용 CSS 전환. 화면 전체를 움직이므로 GPU에서 도는
 * CSS transition을 쓴다. 곡선은 iOS 시트 곡선 — 튕김 없는 스프링과 같은 느낌이다.
 */
export const DEPTH_CSS_TRANSITION = "transform 450ms cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * 숫자 굴림(AnimatedNumber)과 진행률 막대 — 값이 바뀔 때만 움직이므로 CSS transition으로 돌린다
 * (자릿수마다 JS 스프링을 띄우지 않는다). 곡선은 빠르게 출발해 길게 멈추는 ease-out.
 */
export const COUNT_CSS_TRANSITION = "transform 350ms cubic-bezier(0.23, 1, 0.32, 1)";
/**
 * 채팅 말풍선 — DesignBookmark "Streaming reply"의 스프링(stiffness·damping)을 그대로 옮겼다.
 * enter: 새 말풍선이 14px 아래에서 올라옴(내 말풍선은 0.92→1로 톡 커짐도 함께).
 * size: 받은 말풍선이 작은 알약에서 내용 크기로 열림. word: 받은 글자가 낱말마다 떠오르며 또렷해짐.
 */
export const CHAT_SPRING = {
  enter: { type: "spring", stiffness: 300, damping: 22 },
  size: { type: "spring", stiffness: 260, damping: 26 },
  word: { type: "spring", stiffness: 340, damping: 26 },
} as const satisfies Record<string, Transition>;

/** 낱말 사이 시차(초). 긴 메시지는 전체가 CHAT_WORD_MAX초 안에 끝나도록 줄인다. */
export const CHAT_WORD_STAGGER = 0.07;
export const CHAT_WORD_MAX = 0.9;

export const PROGRESS_CSS_TRANSITION = "transform 500ms cubic-bezier(0.23, 1, 0.32, 1)";

/** 새 알림이 왔을 때 종이 한 번 흔들리는 키프레임. */
export const BELL_SWING: { rotate: number[]; transition: Transition } = {
  rotate: [0, 14, -10, 6, -3, 0],
  transition: { duration: 0.6, ease: "easeOut" },
};

/**
 * 쌓이는 패널(StackPanel·설정 팝업) — Kokonut UI "Stack panel"의 값을 그대로 옮겼다.
 * push: 다음 화면이 오른쪽에서 밀려 들어옴(iOS와 비슷, 튕김 없음). pop은 같은 스프링을 0.34초로.
 * height: 화면이 바뀌며 패널 높이가 따라 바뀜. parallax: 아래 화면은 위 화면의 0.3만큼만 움직인다.
 */
export const STACK_SPRING = {
  push: { type: "spring", duration: 0.42, bounce: 0 },
  pop: { type: "spring", duration: 0.34, bounce: 0 },
  height: { type: "spring", duration: 0.38, bounce: 0 },
} as const satisfies Record<string, Transition>;
export const STACK_PARALLAX = 0.3;
