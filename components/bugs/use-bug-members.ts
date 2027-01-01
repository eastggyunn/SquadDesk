"use client";

import { MOCK_MENTION_MEMBERS } from "@/components/chat/mention-popover";
import { useProjectMembersWithStatus } from "@/lib/supabase/hooks/use-project-members";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const demo = [{ id: "me", name: "나", role: "PM" }, ...MOCK_MENTION_MEMBERS.map(m => ({ ...m, role: "Team" }))];

export function useBugMembers(projectId: string | null) {
  const { members: projectMembers, error } = useProjectMembersWithStatus(projectId);
  const members = isSupabaseConfigured() ? projectMembers : demo;
  const options = members.map(member => ({
    ...member,
    label: members.some(m => m.name === member.name && m.id !== member.id)
      ? [member.name, member.role, member.id.slice(-6)].join(" · ") : member.name,
  }));
  return { members: options, error };
}
