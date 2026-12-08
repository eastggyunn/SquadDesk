import { ChatWorkspace } from "@/components/chat/chat-workspace";

/** ?channel=<id> — 채팅 멘션 알림에서 들어올 때 열 채널. */
export default async function ChatPage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  return <ChatWorkspace deepLinkChannelId={(await searchParams).channel ?? null} />;
}
