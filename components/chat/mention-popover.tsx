/** 목업 모드(Supabase 미설정) 전용 더미 멤버. Supabase 모드에서는 절대 재사용하지 않는다. */
export const MOCK_TEAM_MEMBERS = ["김도윤", "박지훈", "이서연", "정하늘", "최민아", "오세훈"];

export interface MentionMember {
  id: string;
  name: string;
}

/** 목업 모드의 멘션 후보 — 데모에는 사용자 id가 없어 이름을 id로 쓴다. */
export const MOCK_MENTION_MEMBERS: MentionMember[] = MOCK_TEAM_MEMBERS.map((name) => ({ id: name, name }));

/** 본문에서 "@이름"을 찾는 정규식(긴 이름부터 맞춰 "@김도"가 "@김도윤"을 가로채지 않게). 이름이 없으면 null. */
export function buildMentionPattern(names: string[]): RegExp | null {
  if (names.length === 0) return null;
  const escaped = [...names].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp("(?<![\\p{L}\\p{N}_])@(?:" + escaped.join("|") + ")(?![\\p{L}\\p{N}_])", "gu");
}

export type PickedMention = MentionMember & { start: number };

// 수정 범위에 걸친 선택은 해제하고, 앞쪽 텍스트가 바뀐 경우에만 위치를 옮긴다.
export function moveMentions(prev: string, next: string, selected: PickedMention[], picked?: PickedMention) {
  let left = 0;
  while (left < prev.length && prev[left] === next[left]) left++;
  let right = 0;
  while (right < Math.min(prev.length, next.length) - left &&
    prev[prev.length - right - 1] === next[next.length - right - 1]) right++;
  const result = selected.flatMap(m => {
    if (m.start + 1 + m.name.length <= left) return [m];
    if (m.start >= prev.length - right) return [{ ...m, start: m.start + next.length - prev.length }];
    return [];
  });
  if (picked) return [...result.filter(m => m.start !== picked.start), picked];
  return result;
}

export function extractMentionedIds(text: string, selected: PickedMention[]): string[] {
  const valid = selected.filter(({ start, name }) => {
    const token = "@" + name;
    return text.startsWith(token, start) && !/[\p{L}\p{N}_]$/u.test(text.slice(0, start)) &&
      !/^[\p{L}\p{N}_]/u.test(text.slice(start + token.length));
  });
  return [...new Set(valid.map(m => m.id))];
}
