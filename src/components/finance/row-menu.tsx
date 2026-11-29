"use client";

import { Ellipsis } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** The ⋯ menu of a list row: a <details> popover that closes on Escape or a click outside. */
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function close(event: Event) {
      const menu = ref.current;
      if (!menu?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        menu.open = false;
        menu.querySelector("summary")?.focus();
        return;
      }
      if (!menu.contains(event.target as Node)) menu.open = false;
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  return (
    <details ref={ref} className="row-menu">
      <summary aria-label={label} title={label}><Ellipsis aria-hidden="true" size={16} /></summary>
      <div className="row-menu__panel">{children}</div>
    </details>
  );
}
