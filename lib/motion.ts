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

/** 서랍·모달 닫힘 — 열림보다 짧게, 그 자리에서 사라진다. */
export const OVERLAY_EXIT = { duration: 0.12, ease: "easeOut" } as const satisfies Transition;

/** 가운데 모달 패널의 등장·퇴장. 모든 모달이 이 값을 그대로 펼쳐 쓴다({...MODAL_MOTION}). */
export const MODAL_MOTION = {
  initial: { opacity: 0, scale: 0.98 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.98, transition: OVERLAY_EXIT },
  transition: SPRING.modal,
} as const;

/** 배경 딤처럼 투명도만 바뀌는 요소. */
export const FADE = { duration: 0.2, ease: "easeOut" } as const satisfies Transition;

/**
 * 뒤 화면 깊이 효과(DepthContainer) 전용 CSS 전환. 화면 전체를 움직이므로 GPU에서 도는
 * CSS transition을 쓴다. 곡선은 iOS 시트 곡선 — 튕김 없는 스프링과 같은 느낌이다.
 */
export const DEPTH_CSS_TRANSITION = "transform 450ms cubic-bezier(0.32, 0.72, 0, 1)";
