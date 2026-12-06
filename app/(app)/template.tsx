/**
 * 메뉴를 옮길 때마다 새로 붙는 화면 감싸개 — 레이아웃과 달리 화면마다 다시 그려져 CSS 등장(animate-content-in)이
 * 매번 처음부터 돈다. JS 애니메이션 없이 합성만 써서 화면 전환이 가볍다.
 */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="animate-content-in">{children}</div>;
}
