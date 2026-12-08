"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

interface PresenceMeta {
  name: string;
  /** 지금 입력 중인 채팅 채널 id. 입력 중이 아니면 null. */
  typingIn: string | null;
}

export interface ChatPresence {
  /** 프로젝트 채팅에 접속해 있는 사용자 id. */
  onlineIds: Set<string>;
  /** 이 채널에서 입력 중인 다른 사람 이름. */
  typingNames: string[];
  setTyping: (typing: boolean) => void;
}

const EMPTY: Set<string> = new Set();

/**
 * Supabase Realtime Presence로 접속·입력 중 상태를 나눈다 — DB에 아무것도 쓰지 않는다.
 * 프로젝트마다 한 채널에 모이고, 입력 중은 어느 채팅 채널에서인지 함께 싣는다.
 */
export function useChatPresence(
  projectId: string | null,
  channelId: string | null,
  userId: string,
  name: string
): ChatPresence {
  const [peers, setPeers] = useState<Map<string, PresenceMeta>>(new Map());
  const realtimeRef = useRef<RealtimeChannel | null>(null);
  const typingRef = useRef(false);
  // 구독은 프로젝트·사용자 단위다 — 채팅 채널이나 이름이 바뀌어도 다시 잇지 않고 track만 다시 한다.
  const metaRef = useRef({ name, channelId });
  metaRef.current = { name, channelId };

  useEffect(() => {
    if (!projectId || !userId) return;
    const supabase = getBrowserSupabaseClient();
    const realtime = supabase.channel(`chat-presence-${projectId}`, { config: { private: true, presence: { key: userId } } });

    realtime
      .on("presence", { event: "sync" }, () => {
        const state = realtime.presenceState<PresenceMeta>();
        // 같은 사람이 탭을 여러 개 열면 메타가 여러 개다 — 하나라도 입력 중이면 입력 중으로 본다.
        setPeers(
          new Map(
            Object.entries(state).map(([id, metas]) => [
              id,
              { name: metas[0]?.name ?? "", typingIn: metas.find((meta) => meta.typingIn)?.typingIn ?? null },
            ])
          )
        );
      })
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        realtimeRef.current = realtime;
        realtime.track({ name: metaRef.current.name, typingIn: null } satisfies PresenceMeta);
      });

    return () => {
      realtimeRef.current = null;
      supabase.removeChannel(realtime);
      setPeers(new Map());
    };
  }, [projectId, userId]);

  // 채널을 옮기거나 이름이 바뀌면 입력 중을 내린 채로 다시 알린다.
  useEffect(() => {
    typingRef.current = false;
    realtimeRef.current?.track({ name, typingIn: null } satisfies PresenceMeta);
  }, [name, channelId]);

  // 상태가 바뀔 때만 다시 알린다 — 글자마다 track하면 Realtime 메시지가 넘친다.
  const setTyping = useCallback((typing: boolean) => {
    if (typingRef.current === typing || !realtimeRef.current) return;
    typingRef.current = typing;
    const { name: currentName, channelId: currentChannelId } = metaRef.current;
    realtimeRef.current.track({ name: currentName, typingIn: typing ? currentChannelId : null } satisfies PresenceMeta);
  }, []);

  const onlineIds = useMemo(() => (peers.size > 0 ? new Set(peers.keys()) : EMPTY), [peers]);
  const typingNames = useMemo(
    () =>
      [...peers.entries()]
        .filter(([id, meta]) => id !== userId && channelId !== null && meta.typingIn === channelId)
        .map(([, meta]) => meta.name),
    [peers, userId, channelId]
  );

  return { onlineIds, typingNames, setTyping };
}
