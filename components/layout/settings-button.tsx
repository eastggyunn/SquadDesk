"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Gauge, Monitor, Moon, Settings, Sparkles, Sun, Sunset, UserRound } from "lucide-react";
import { useTheme } from "@/lib/hooks/use-theme";
import type { ThemePreference } from "@/lib/theme";
import { useFullMotion, useGlass, useLiveBackdropSetting } from "@/lib/hooks/use-glass";
import { AnchoredPopover } from "@/components/ui/anchored-popover";
import { StackPanel, type StackPage } from "@/components/ui/stack-panel";
import { Tooltip } from "@/components/ui/tooltip";
import { motionActive } from "@/lib/motion";

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "시스템 설정 따르기", icon: Monitor },
  { value: "light", label: "라이트", icon: Sun },
  { value: "dark", label: "다크", icon: Moon },
];

/**
 * 레일 아래(프로필 위) 설정 버튼 — 누르면 옆으로 설정 패널(StackPanel)이 열린다.
 * 화면 테마, 글래스 효과, 시간대 배경을 여기서 바꾸고, 로그인했으면 프로필·알림 설정으로 갈 수 있다.
 */
export function SettingsButton({ isSignedIn }: { isSignedIn: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const gear = useRef<HTMLSpanElement>(null);
  const gearAnimation = useRef<Animation | undefined>(undefined);
  const router = useRouter();
  const { preference, changeTheme } = useTheme();
  const glass = useGlass();
  const liveBackdrop = useLiveBackdropSetting();
  const fullMotion = useFullMotion();
  const themeLabel = THEME_OPTIONS.find((option) => option.value === preference)?.label ?? "";

  const pages: Record<string, StackPage> = {
    settings: {
      title: "설정",
      sections: [
        {
          title: "화면",
          rows: [
            { id: "theme", label: "테마", detail: themeLabel, to: "theme", icon: <Sun className="h-4 w-4" /> },
            {
              id: "glass",
              label: "글래스 효과",
              icon: <Sparkles className="h-4 w-4" />,
              checked: glass.isEnabled,
              onSelect: () => glass.change(!glass.isEnabled),
            },
            {
              id: "live",
              label: "시간대 배경",
              icon: <Sunset className="h-4 w-4" />,
              checked: liveBackdrop.isEnabled,
              onSelect: () => liveBackdrop.change(!liveBackdrop.isEnabled),
            },
            {
              id: "motion",
              label: fullMotion.systemReduced ? "앱에서 줄이기" : "애니메이션 줄이기",
              icon: <Gauge className="h-4 w-4" />,
              checked: !fullMotion.userEnabled,
              onSelect: () => fullMotion.change(!fullMotion.userEnabled),
            },
          ],
          footer: fullMotion.systemReduced ? "시스템에서 애니메이션 줄이기 적용 중입니다. 위 스위치는 앱 자체 설정입니다." : "글래스 효과·시간대 배경을 끄거나 애니메이션을 줄이면 화면이 더 가벼워져요.",
        },
        ...(isSignedIn
          ? [
              {
                title: "계정",
                rows: [
                  {
                    id: "profile",
                    label: "프로필·알림 설정",
                    icon: <UserRound className="h-4 w-4" />,
                    onSelect: () => {
                      setIsOpen(false);
                      router.push("/profile");
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    },
    theme: {
      title: "테마",
      sections: [
        {
          rows: THEME_OPTIONS.map(({ value, label, icon: Icon }) => ({
            id: value,
            label,
            icon: <Icon className="h-4 w-4" />,
            selected: preference === value,
            onSelect: () => changeTheme(value),
          })),
          footer: "시스템 설정 따르기는 기기의 라이트·다크 설정을 그대로 써요.",
        },
      ],
    },
  };

  return (
    <>
      <Tooltip label="설정">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            gearAnimation.current?.cancel();
            if (motionActive()) {
              gearAnimation.current = gear.current?.animate([
                { transform: "rotate(0deg)" },
                { transform: isOpen ? "rotate(-65deg)" : "rotate(65deg)", offset: 0.55 },
                { transform: "rotate(0deg)" },
              ], { duration: 360, easing: "cubic-bezier(.22, .7, .3, 1)" });
            }
            setIsOpen(!isOpen);
          }}
          aria-label="설정"
          aria-expanded={isOpen}
          className={`motion-icon-button flex h-11 w-11 items-center justify-center rounded-xl transition-[color,background-color,transform] ${
            isOpen ? "bg-rail-active text-rail-fg" : "text-rail-icon hover:text-rail-fg"
          }`}
        >
          <span ref={gear} className="flex"><Settings className="h-5 w-5" /></span>
        </button>
      </Tooltip>

      <AnchoredPopover
        open={isOpen}
        onClose={() => setIsOpen(false)}
        anchorRef={triggerRef}
        placement="right"
        align="end"
        widthClassName="w-80"
        padded={false}
        settings
      >
        <StackPanel pages={pages} root="settings" />
      </AnchoredPopover>
    </>
  );
}
