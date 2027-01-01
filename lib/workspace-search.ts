export const searchKinds = ["task", "bug", "document", "build", "channel", "member"] as const;
export type SearchKind = typeof searchKinds[number];
export type SearchRow = {kind: SearchKind; id: string; label: string; hint: string};
export const pageSize = 5;

export type SearchPage = { entries: SearchRow[]; more: boolean; offset: number };
export type SearchPages = Partial<Record<SearchKind, SearchPage>>;

export function mergeSearchPage(current: SearchPages, rows: SearchRow[], only?: SearchKind): SearchPages {
  const next = {...current};
  for (const kind of only ? [only] : searchKinds) {
    const batch = rows.filter(row => row.kind === kind);
    const prior = only ? current[kind] : undefined;
    const entries = [...(prior?.entries ?? []), ...batch.slice(0, pageSize)];
    next[kind] = {
      entries: Array.from(new Map(entries.map(row => [row.id, row])).values()),
      more: batch.length > pageSize,
      offset: (prior?.offset ?? 0) + Math.min(batch.length, pageSize),
    };
  }
  return next;
}
