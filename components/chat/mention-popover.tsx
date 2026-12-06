/** 목업 모드(Supabase 미설정) 전용 더미 멤버. Supabase 모드에서는 절대 재사용하지 않는다. */
export const MOCK_TEAM_MEMBERS = ["김도윤", "박지훈", "이서연", "정하늘", "최민아", "오세훈"];

export interface MentionMember {
  id: string;
  name: string;
}

/** 목업 모드의 멘션 후보 — 데모에는 사용자 id가 없어 이름을 id로 쓴다. */
export const MOCK_MENTION_MEMBERS: MentionMember[] = MOCK_TEAM_MEMBERS.map((name) => ({ id: name, name }));

/** 본문에 "@이름"이 남아 있는 멤버만 멘션으로 본다(지운 멘션은 빠진다). DB 트리거가 멤버십을 다시 거른다. */
/** 본문에서 "@이름"을 찾는 정규식(긴 이름부터 맞춰 "@김도"가 "@김도윤"을 가로채지 않게). 이름이 없으면 null. */
export function buildMentionPattern(names: string[]): RegExp | null {
  if (names.length === 0) return null;
  const escaped = [...names].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`@(?:${escaped.join("|")})`, "g");
}

export function extractMentionedIds(content: string, members: MentionMember[]): string[] {
  return members.filter((member) => content.includes(`@${member.name}`)).map((member) => member.id);
}
