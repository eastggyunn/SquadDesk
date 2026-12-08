"use client";

import { useEffect } from "react";

export function LiveBackdrop() {
  useEffect(() => {
    const update = () => {
      const hour = new Date().getHours();
      document.documentElement.dataset.ambientTime =
        hour < 6 || hour >= 20 ? "night" : hour < 10 ? "morning" : hour < 17 ? "day" : "evening";
    };

    update();
    const timer = window.setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);

  return null;
}
