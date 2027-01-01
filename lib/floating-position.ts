interface Edges { left: number; top: number; right: number; bottom: number }

export function viewportBounds() {
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const css = getComputedStyle(document.documentElement);
  const inset = (side: string) => Math.max(8, parseFloat(css.getPropertyValue("--safe-" + side)) || 0);
  const tabs = document.querySelector("[data-mobile-tabs]:not([inert])")?.getBoundingClientRect();
  const bottom = top + (viewport?.height ?? window.innerHeight) - inset("bottom");
  // 스크롤을 잠가도 유지하는 스크롤바 자리에는 팝오버가 걸치지 않게 한다.
  const right = Math.min(left + (viewport?.width ?? window.innerWidth), document.body.clientWidth);
  return {
    left: left + inset("left"), top: top + inset("top"),
    right: right - inset("right"),
    bottom: tabs?.height ? Math.min(bottom, tabs.top - 8) : bottom,
  };
}

export function observePosition(anchor: Element, surface: Element | null, update: () => void) {
  const observer = new ResizeObserver(update);
  observer.observe(anchor);
  if (surface) observer.observe(surface);
  const viewport = window.visualViewport;
  const scroll = (event: Event) => {
    if (!(event.target instanceof Node) || !surface?.contains(event.target)) update();
  };
  window.addEventListener("scroll", scroll, true);
  window.addEventListener("resize", update);
  viewport?.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  update();
  return () => {
    observer.disconnect();
    window.removeEventListener("scroll", scroll, true);
    window.removeEventListener("resize", update);
    viewport?.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update);
  };
}

export function placeFloating(
  anchor: Edges, size: { width: number; height: number }, bounds: Edges,
  placement: "top" | "bottom" | "right", align: "start" | "end", gap = 8
) {
  const maxWidth = Math.max(0, bounds.right - bounds.left);
  const width = Math.min(size.width, maxWidth);
  const beside = placement === "right" && anchor.right + gap + width <= bounds.right;
  const above = anchor.top - gap - bounds.top;
  const below = bounds.bottom - anchor.bottom - gap;
  const up = !beside && (placement === "top"
    ? above >= size.height || above > below
    : below < size.height && above > below);
  const available = bounds.bottom - bounds.top;
  const space = up ? above : below;
  const maxHeight = Math.max(0, beside ? available : Math.min(available, Math.max(0, space)));
  const height = Math.min(size.height, maxHeight);
  const end = align === "end";
  const x = beside ? anchor.right + gap : end ? anchor.right - width : anchor.left;
  const y = beside ? end ? anchor.bottom - height : anchor.top : up ? anchor.top - gap - height : anchor.bottom + gap;
  return {
    left: Math.max(bounds.left, Math.min(x, bounds.right - width)),
    top: Math.max(bounds.top, Math.min(y, bounds.bottom - height)),
    maxWidth, maxHeight, up,
    transformOrigin: beside ? (end ? "left bottom" : "left top") : (end ? "right " : "left ") + (up ? "bottom" : "top"),
  };
}
