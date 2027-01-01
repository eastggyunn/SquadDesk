"use client";

import { leaveSession, onAuthPage, watchSession } from "@/lib/supabase/session-boundary";
import { createContext, useContext, useLayoutEffect, useRef, useEffect, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { unlockRecovery } from "@/lib/recovery/store";
import { signAvatar } from "@/lib/supabase/repositories/users";
import type { Assignee } from "@/lib/types";
import type { ProfileInfo, ProjectSummary } from "@/lib/supabase/current-user";

export interface CurrentUserContextValue {
  id: string | null;
  email: string | null;
  /** 익명 로그인한 게스트 체험 사용자인지. 게스트에게 막힌 기능(GitHub 연결 등)의 안내에 쓴다. */
  isGuest: boolean;
  assignee: Assignee;
  profile: ProfileInfo;
  projects: ProjectSummary[];
}

/** 인증이 없거나 Supabase가 아직 설정되지 않은 경우의 기본값 — 기존 목업 동작과 동일하다. */
const GUEST_VALUE: CurrentUserContextValue = {
  id: null,
  email: null,
  isGuest: false,
  assignee: { name: "나", role: "PM" },
  profile: { avatarUrl: null, avatarPath: null, statusMessage: null, jobRoles: [] },
  projects: [],
};

const CurrentUserContext = createContext<CurrentUserContextValue>(GUEST_VALUE);

export function CurrentUserProvider({
  value,
  children,
}: {
  value: CurrentUserContextValue | null;
  children: React.ReactNode;
}) {
  const initialId = useRef(value?.id);
  const previous = useRef(value?.projects ?? []);
  const invalid = initialId.current !== value?.id ||
    previous.current.some(project => !value?.projects.some(p => p.id === project.id));

  useLayoutEffect(() => {
    if (invalid) return leaveSession(value?.id ? "/" : "/login");
    previous.current = value?.projects ?? [];
    if (value?.id) unlockRecovery(value.id, value.projects.filter(p => !p.isArchived).map(p => p.id));
    else if (!isSupabaseConfigured()) unlockRecovery("demo", ["demo"]);
    if (value?.id) return watchSession(value.id, value.projects.map(p => p.id));
  }, [value, invalid]);

  const path = value?.profile.avatarPath;
  const [renewed, setRenewed] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path || invalid) return;
    setRenewed(null);
    let active = true, busy = false;
    let due = value?.profile.avatarUrl ? Date.now() + 50 * 60_000 : 0;
    async function renew() {
      if (busy || Date.now() < due) return;
      busy = true;
      try {
        const url = await signAvatar(getBrowserSupabaseClient(), path!);
        if (active && url) {
          setRenewed({ path: path!, url });
          due = Date.now() + 50 * 60_000;
        }
      } catch { /* 일시적 오류는 다음 분에 재시도 */ }
      finally { busy = false; }
    }
    void renew();
    const timer = setInterval(renew, 60_000);
    window.addEventListener("focus", renew);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", renew); };
  }, [path, invalid, value?.profile.avatarUrl]);

  if (invalid) return null;
  const current = value && renewed && renewed.path === path
    ? { ...value, profile: { ...value.profile, avatarUrl: renewed.url } } : value;
  return <CurrentUserContext.Provider key={value?.id} value={current ?? GUEST_VALUE}>{children}</CurrentUserContext.Provider>;
}

export function AuthPageBoundary() {
  useLayoutEffect(onAuthPage, []);
  return null;
}

/** 로그인한 사용자의 표시용 이름/역할/소속 프로젝트. 목업 화면에서 고정 문자열 "나"를 대체할 때 사용한다. */
export function useCurrentUser(): CurrentUserContextValue {
  return useContext(CurrentUserContext);
}
