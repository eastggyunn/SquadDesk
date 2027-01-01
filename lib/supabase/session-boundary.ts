"use client";

import { clearPersistedStores } from "@/lib/store/clear-persisted-stores";
import { getBrowserSupabaseClient, stopBrowserSession } from "./client";
import { lockRecovery } from "@/lib/recovery/store";

const SESSION_EVENT = "squaddesk:session-change";
let leaving = false;
let explicitExit = false;

export function prepareLogout() {
  explicitExit = true;
  return () => { explicitExit = false; };
}
let guestDestination: string | null = null;

// 서버 로그아웃으로 레이아웃이 먼저 바뀌어도 사용자가 고른 인증 화면으로 보낸다.
export function prepareGuestExit(path: "/signup" | "/login", destination: string) {
  guestDestination = path + "?redirectTo=" + encodeURIComponent(destination);
  return () => { guestDestination = null; };
}
let currentId: string | null = null;

function announce(userId: string | null) {
  try {
    localStorage.setItem(SESSION_EVENT, JSON.stringify({ userId, at: Date.now() }));
    localStorage.removeItem(SESSION_EVENT);
  } catch { /* 저장소가 없으면 인증 이벤트와 포커스 재검사로 확인한다. */ }
}

export function leaveSession(destination: string, notify = false) {
  if (guestDestination && (destination === "/login" || destination === "/")) {
    destination = guestDestination;
    notify = true;
  }
  if (notify || explicitExit) announce(null);
  if (leaving) return;
  leaving = true;
  document.documentElement.style.visibility = "hidden";
  lockRecovery(notify || explicitExit);
  // 만료된 계정의 화면으로 돌아갈 수 없도록 저장 중 이탈 경고도 이 경우에만 해제한다.
  window.addEventListener("beforeunload", e => e.stopImmediatePropagation(), { capture: true, once: true });
  stopBrowserSession();
  clearPersistedStores();
  if (new URL(destination, window.location.href).href === window.location.href) window.location.reload();
  else window.location.replace(destination);
}

export function onAuthPage() {
  // 미들웨어가 클라이언트 라우팅 도중 로그인으로 보낸 경우에도 이전 문서를 버린다.
  if (currentId) leaveSession(window.location.href);
}

export function watchSession(userId: string, projectIds: string[]) {
  if (currentId && currentId !== userId) {
    leaveSession("/");
    return;
  }
  if (!currentId) announce(userId);
  currentId = userId;
  const client = getBrowserSupabaseClient();
  const controller = new AbortController();
  const { signal } = controller;
  let checking = false;
  const check = async () => {
    if (checking || leaving || signal.aborted || document.visibilityState === "hidden") return;
    checking = true;
    try {
      const { data: { user }, error } = await client.auth.getUser();
      if (signal.aborted) return;
      if (error) {
        if (error.status === 401 || error.status === 403 || error.name === "AuthSessionMissingError") {
          leaveSession("/login");
        }
        return;
      }
      if (!user || user.id !== userId) return leaveSession("/");
      if (!projectIds.length) return;
      const result = await client.from("project_members").select("project_id")
        .eq("user_id", userId).abortSignal(signal);
      if (signal.aborted || result.error) return;
      const allowed = new Set(result.data.map(row => row.project_id));
      if (projectIds.some(id => !allowed.has(id))) leaveSession("/");
    } catch {
      // 일시적인 오프라인 상태만으로 로그아웃하지 않는다.
    } finally {
      checking = false;
    }
  };
  const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
    if (signal.aborted) return;
    if (event === "SIGNED_OUT") leaveSession("/login");
    else if (session && session.user.id !== userId) leaveSession("/");
    else if (event === "INITIAL_SESSION" && !session) queueMicrotask(check);
  });
  window.addEventListener("storage", e => {
    if (e.key !== SESSION_EVENT || !e.newValue) return;
    try {
      const { userId: next } = JSON.parse(e.newValue);
      if (next !== userId) {
        lockRecovery(true);
        leaveSession(next ? "/" : "/login");
      }
    } catch { void check(); }
  }, { signal });
  window.addEventListener("focus", check, { signal });
  document.addEventListener("visibilitychange", check, { signal });
  window.addEventListener("pagehide", e => {
    if (e.persisted) document.documentElement.style.visibility = "hidden";
  }, { signal });
  window.addEventListener("pageshow", e => {
    if (e.persisted) leaveSession(window.location.href);
  }, { signal });
  // 권한 회수 신호에는 프로젝트 데이터가 없다. 구독 복구 시에는 놓친 변경도 확인한다.
  const channel = client.channel("membership-" + userId + "-" + crypto.randomUUID(), { config: { private: true } })
    .on("postgres_changes", {
      event: "*", schema: "public", table: "membership_revisions", filter: "user_id=eq." + userId,
    }, () => {
      if (!signal.aborted) leaveSession("/");
    }).subscribe(status => {
      if (status === "SUBSCRIBED") void check();
    });
  const timer = window.setInterval(check, 60_000);
  return () => {
    controller.abort();
    subscription.unsubscribe();
    void client.removeChannel(channel);
    window.clearInterval(timer);
  };
}
