"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AppNotification } from "@/lib/types";
import type { NotificationRow } from "@/lib/supabase/schema";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import * as notificationsRepo from "@/lib/supabase/repositories/notifications";

export type NotificationFilter = "all" | "unread";

type Change = (rows: AppNotification[]) => AppNotification[];
interface UseNotificationsResult {
  error: string | null;
  notifications: AppNotification[];
  unreadCount: number;
  filter: NotificationFilter;
  setFilter: (filter: NotificationFilter) => void;
  hasMore: boolean;
  isLoadingMore: boolean;
  refresh: () => void;
  loadMore: () => void;
  markRead: (ids: string[]) => void;
  markAllRead: () => void;
  remove: (ids: string[]) => void;
  removeAllRead: () => void;
}

// "모두 읽음"은 행마다 UPDATE 이벤트를 보내므로, 개수 재조회는 이벤트 묶음 끝에 한 번만 한다.
const COUNT_REFRESH_DELAY_MS = 300;

/**
 * 로그인 사용자의 알림함. 첫 페이지를 불러오고 "더 보기"로 오래된 것을 잇는다.
 * 새 알림(INSERT)은 Realtime으로 받아 맨 위에 붙이고(onArrive로 OS 알림을 띄울 기회를 준다),
 * 다른 탭에서 읽음 처리한 것(UPDATE)도 따라 반영한다. 안 읽은 개수는 불러온 페이지와
 * 무관하게 정확해야 하므로 서버에 개수만 따로 묻는다. Supabase 모드의 로그인 사용자 전용이다.
 */
export function useNotifications(
  userId: string,
  onArrive?: (notification: AppNotification) => void
): UseNotificationsResult {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Change[]>([]);
  const reloading = useRef(false);
  const rowsRef = useRef(notifications);
  rowsRef.current = notifications;
  const countVersion = useRef(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshVersionRef = useRef(0);
  const onArriveRef = useRef(onArrive);
  onArriveRef.current = onArrive;
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const refreshUnreadCount = useCallback(() => {
    clearTimeout(refreshTimerRef.current);
    const version = ++countVersion.current;
    refreshTimerRef.current = setTimeout(() => {
      notificationsRepo
        .countUnreadNotifications(getBrowserSupabaseClient(), userId)
        .then(n => { if (version === countVersion.current) setUnreadCount(n); })
        .catch(() => {});
    }, COUNT_REFRESH_DELAY_MS);
  }, [userId]);

  const refresh = useCallback(() => {
    setIsLoadingMore(false);
    setRefreshVersion(++refreshVersionRef.current);
    refreshUnreadCount();
  }, [refreshUnreadCount]);

  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const fetchPage = useCallback(
    (before?: AppNotification) => {
      return notificationsRepo.listNotifications(getBrowserSupabaseClient(), userId,
        { before, unreadOnly: filter === "unread" });
    },
    [userId, filter]
  );

  // 기존 꼬리까지 다시 읽은 뒤 한 번에 교체한다. 실패하거나 더 최신 요청이 오면 기존 목록을 유지한다.
  useEffect(() => {
    let ignore = false;
    reloading.current = true;
    const version = refreshVersionRef.current;
    const tail = rowsRef.current.at(-1);
    async function reload() {
      const next = new Map<string, AppNotification>();
      let last: AppNotification | undefined;
      let more: boolean;
      do {
        const page = await fetchPage(last);
        if (ignore || version !== refreshVersionRef.current) return;
        page.forEach(n => next.set(n.id, n));
        last = page.at(-1);
        more = page.length === notificationsRepo.NOTIFICATION_PAGE_SIZE;
      } while (more && last && tail && (last.createdAt > tail.createdAt ||
        (last.createdAt === tail.createdAt && last.id > tail.id)));
      setNotifications([...next.values()]);
      setHasMore(more);
      setError(null);
    }
    void reload().catch(() => {
      if (!ignore && version === refreshVersionRef.current) setError("알림을 불러오지 못했습니다.");
    }).finally(() => { if (!ignore) reloading.current = false; });
    return () => { ignore = true; };
  }, [fetchPage, refreshVersion]);

  useEffect(() => {
    let ignore = false;
    const supabase = getBrowserSupabaseClient();
    refreshUnreadCount();

    const realtimeFilter = `user_id=eq.${userId}`;
    const realtimeChannel = supabase
      .channel(`notifications-${userId}-${crypto.randomUUID()}`, { config: { private: true } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: realtimeFilter }, async (payload) => {
        const version = refreshVersionRef.current;
        refreshUnreadCount();
        try {
          const { data: row } = await supabase.from("notifications").select("*").eq("id", payload.new.id).maybeSingle();
          if (ignore || !row) return;
          const [notification] = await notificationsRepo.enrichNotifications(supabase, [row]);
          if (ignore || version !== refreshVersionRef.current) return;
          setNotifications((prev) =>
            prev.some((item) => item.id === notification.id) ? prev : [notification, ...prev]
          );
          onArriveRef.current?.(notification);
          if (reloading.current) refresh();
        } catch {
          // 다음 새로고침에서 알림함을 동기화한다.
        }
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter: realtimeFilter }, (payload) => {
        if (ignore) return;
        const row = payload.new as NotificationRow;
        setNotifications((prev) =>
          prev.map((item) => (item.id === row.id ? { ...item, isRead: row.read_at !== null } : item))
        );
        if (reloading.current) refresh();
        else refreshUnreadCount();
      })
      .subscribe();

    return () => {
      ignore = true;
      clearTimeout(refreshTimerRef.current);
      supabase.removeChannel(realtimeChannel);
    };
  }, [userId, refreshUnreadCount, refresh]);

  const loadMore = useCallback(() => {
    const last = notifications[notifications.length - 1];
    if (!last || isLoadingMore) return;
    // 이전 페이지 추가를 누른 뒤 늦게 끝난 포커스 갱신이 그 페이지를 지우지 않게 한다.
    const version = ++refreshVersionRef.current;
    setIsLoadingMore(true);
    fetchPage(last)
      .then((rows) => {
        if (version !== refreshVersionRef.current) return;
        setHasMore(rows.length === notificationsRepo.NOTIFICATION_PAGE_SIZE);
        setError(null);
        setNotifications((prev) => [...prev, ...rows.filter((row) => !prev.some((item) => item.id === row.id))]);
      })
      .catch(() => { if (version === refreshVersionRef.current) setError("이전 알림을 불러오지 못했습니다."); })
      .finally(() => { if (version === refreshVersionRef.current) setIsLoadingMore(false); });
  }, [notifications, isLoadingMore, fetchPage]);

  // 조회 결과 위에 진행 중인 변경만 투영해 실패한 요청만 되돌린다.
  const mutate = useCallback((change: Change, request: Promise<void>) => {
    setPending(prev => [...prev, change]);
    request.then(() => {
      setNotifications(change);
      refresh();
    }, () => {
      setError("변경 사항을 저장하지 못했습니다.");
      refreshUnreadCount();
    }).finally(() => setPending(prev => prev.filter(item => item !== change)));
  }, [refresh, refreshUnreadCount]);

  const markRead = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      mutate(
        (prev) => prev.map((item) => (idSet.has(item.id) ? { ...item, isRead: true } : item)),
        notificationsRepo.markNotificationsRead(getBrowserSupabaseClient(), ids)
      );
    },
    [mutate]
  );

  const markAllRead = useCallback(() => {
    mutate(
      (prev) => prev.map((item) => ({ ...item, isRead: true })),
      notificationsRepo.markAllNotificationsRead(getBrowserSupabaseClient(), userId)
    );
  }, [mutate, userId]);

  const remove = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      mutate(
        (prev) => prev.filter((item) => !idSet.has(item.id)),
        notificationsRepo.deleteNotifications(getBrowserSupabaseClient(), ids)
      );
    },
    [mutate]
  );

  const removeAllRead = useCallback(() => {
    mutate(
      (prev) => prev.filter((item) => !item.isRead),
      notificationsRepo.deleteReadNotifications(getBrowserSupabaseClient(), userId)
    );
  }, [mutate, userId]);

  const projected = pending.reduce((rows, change) => change(rows), notifications);
  const unread = projected.filter(row => !row.isRead);
  const delta = notifications.filter(row => !row.isRead).length - unread.length;
  return {
    error,
    notifications: filter === "unread" ? unread : projected,
    unreadCount: Math.max(0, unreadCount - delta),
    filter,
    setFilter(next) {
      if (next === filter) return;
      setNotifications([]);
      setHasMore(false);
      setFilter(next);
      refresh();
    },
    hasMore,
    isLoadingMore,
    refresh,
    loadMore,
    markRead,
    markAllRead,
    remove,
    removeAllRead,
  };
}
