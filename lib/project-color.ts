const PROJECT_COLORS = ["bg-blue-400", "bg-amber-400", "bg-emerald-400", "bg-rose-400", "bg-violet-400"];

/** 프로젝트마다 고정된 색 — id에서 뽑아 새로고침해도 바뀌지 않는다. 레일 아이콘·홈 카드·설정 화면이 같이 쓴다. */
export function getProjectColor(id: string) {
  let hash = 0;
  for (const char of id) hash = (hash + char.charCodeAt(0)) % PROJECT_COLORS.length;
  return PROJECT_COLORS[hash];
}
