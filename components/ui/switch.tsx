"use client";

// 누르는 동안(비활성 제외) 손잡이가 옆으로 늘어난다. 켜진 상태에선 늘어난 만큼 왼쪽으로 당겨 트랙 안에 머문다.
const SIZES = {
  sm: { track: "h-5 w-9", thumb: "h-4 w-4 group-enabled:group-active:w-5", on: "translate-x-4 group-enabled:group-active:translate-x-3" },
  md: { track: "h-6 w-11", thumb: "h-5 w-5 group-enabled:group-active:w-6", on: "translate-x-5 group-enabled:group-active:translate-x-4" },
} as const;

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  size?: keyof typeof SIZES;
}

/** 켜기/끄기 토글(role="switch"). 버그 툴바·알림 설정이 같은 모양을 쓴다. */
export function Switch({ checked, onChange, label, disabled, size = "md" }: SwitchProps) {
  const sizes = SIZES[size];
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`group relative inline-flex ${sizes.track} shrink-0 rounded-full border-2 border-transparent transition-colors disabled:opacity-40 ${
        checked ? "bg-cyan-500" : "bg-[#717680]"
      }`}
    >
      <span
        className={`pointer-events-none inline-block ${sizes.thumb} transform rounded-full shadow transition-[transform,width] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          // 모노톤 강조라 켜진 트랙이 다크에선 흰색이다 — 손잡이를 바탕색으로 뒤집어 묻히지 않게 한다.
          checked ? `${sizes.on} bg-zinc-950` : "translate-x-0 bg-white"
        }`}
      />
    </button>
  );
}
