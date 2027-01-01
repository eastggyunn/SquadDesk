"use client";

import { useLayoutEffect, type RefObject } from "react";
import { useMobileNavStore } from "@/lib/store/mobile-nav-store";

type Scope = { root: HTMLElement; opener: HTMLElement | null; kind: "modal" | "drawer" | "popover" };
const scopes: Scope[] = [];
const blocked = new Set<HTMLElement>();
const controls = "button, a[href], input, textarea, select, [tabindex], [contenteditable=true]";
let previousOverflow: string | undefined;

function updateBackground() {
  for (const element of blocked) {
    if (element.matches("[data-modal-root]:not([data-modal-open]), [data-nav-drawer][role=dialog]:not([data-open])")) continue;
    element.inert = false;
  }
  blocked.clear();
  const dialog = scopes.findLast(scope => scope.kind !== "popover");
  if (!dialog) {
    if (previousOverflow !== undefined) document.documentElement.style.overflow = previousOverflow;
    previousOverflow = undefined;
    return;
  }
  previousOverflow ??= document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  const surfaces = document.querySelectorAll<HTMLElement>("#app-main, [data-nav-drawer], [data-mobile-tabs], [data-modal-root][data-modal-open]");
  for (const element of surfaces) {
    if (element.inert || element.contains(dialog.root) || dialog.root.contains(element)) continue;
    element.inert = true;
    blocked.add(element);
  }
}

function candidates(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(controls)).filter(el =>
    el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") &&
    el.getClientRects().length && getComputedStyle(el).visibility !== "hidden"
  );
}

export function isTopScope(root: HTMLElement | null) {
  return scopes.at(-1)?.root === root;
}

export function useFocusScope(ref: RefObject<HTMLElement | null>, open: boolean, kind: Scope["kind"], trigger?: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const root = ref.current;
    const active = trigger?.current ?? document.activeElement;
    const scope: Scope = { root, kind, opener: active instanceof HTMLElement ? active : null };
    scopes.push(scope);
    if (kind === "modal") useMobileNavStore.getState().setDrawerOpen(false);
    updateBackground();

    function focusFirst() {
      const first = root.querySelector<HTMLElement>("[data-initial-focus]") ?? candidates(root)[0];
      (first ?? root).focus({ preventScroll: true });
    }
    function contain(event: FocusEvent) {
      if (!isTopScope(root) || !(event.target instanceof Element)) return;
      if (root.contains(event.target) || event.target.closest('[role="listbox"]')) return;
      focusFirst();
    }
    function cycle(event: KeyboardEvent) {
      if (event.key !== "Tab" || !isTopScope(root) || event.defaultPrevented) return;
      const items = candidates(root);
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
        event.preventDefault();
        items.at(event.shiftKey ? -1 : 0)?.focus();
      }
    }
    if (!root.contains(document.activeElement)) focusFirst();
    document.addEventListener("keydown", cycle);
    document.addEventListener("focusin", contain);
    return () => {
      document.removeEventListener("keydown", cycle);
      document.removeEventListener("focusin", contain);
      const index = scopes.indexOf(scope);
      const next = scopes[index + 1];
      if (next && (root.contains(next.opener) || next.opener === document.body || !next.opener?.isConnected)) next.opener = scope.opener;
      scopes.splice(index, 1);
      updateBackground();
      if (next) return;
      // React가 이전 포커스를 복구한 다음 현재 남아 있는 창으로 한 번만 복귀한다.
      const parent = scopes.at(-1);
      queueMicrotask(() => {
        if (scopes.at(-1) !== parent) return;
        const target = scope.opener;
        if (target?.isConnected && target !== document.body && !target.closest("[inert]") && !target.matches(":disabled")) {
          target.focus({ preventScroll: true });
        } else if (parent) {
          candidates(parent.root)[0]?.focus({ preventScroll: true });
        }
      });
    };
  }, [open, ref, kind, trigger]);
}
