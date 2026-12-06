/**
 * 화면을 옮길 때 데이터 훅이 빈 목록·"불러오는 중"에서 다시 시작하지 않도록, 프로젝트별 마지막 조회 결과를
 * 메모리에 둔다(stale-while-revalidate). 훅은 이 값을 먼저 보여 주고 로딩 표시 없이 새로 읽는다.
 * 로그아웃 때 clearProjectCaches()로 모두 비운다 — 같은 탭의 다음 계정이 이전 데이터를 잠깐이라도 보지 않게.
 */
const caches = new Set<Map<string, unknown>>();

export function createProjectCache<T>(): Map<string, T> {
  const cache = new Map<string, T>();
  caches.add(cache as Map<string, unknown>);
  return cache;
}

export function clearProjectCaches() {
  caches.forEach((cache) => cache.clear());
}
