"use client";

import { useEffect, useState } from "react";

export const SECTION_LINKS = [
  { id: "improve", label: "How to improve" },
  { id: "references", label: "References" },
  { id: "concept", label: "Concept" },
  { id: "locations", label: "Locations" },
  { id: "shot-list", label: "Shot list" },
  { id: "brand-check", label: "Brand check" },
] as const;

/** Sticky in-page navigation; highlights the section currently in view. */
export function SectionNav({ title, flagged = false }: { title: string; flagged?: boolean }) {
  const [active, setActive] = useState<string | null>(null);
  const [showTitle, setShowTitle] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // The active section is the last one whose top has passed under the sticky bars.
      const line = window.innerWidth >= 1024 ? 170 : 150;
      const tops = SECTION_LINKS.map((l) => ({
        id: l.id,
        top: document.getElementById(l.id)?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
      })).sort((a, b) => a.top - b.top);
      // Sections are compared by where they sit on the page, not by link order.
      let current: string | null = null;
      for (const t of tops) if (t.top <= line) current = t.id;
      // At the very bottom, the lowest section counts as active even if it is short.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = tops[tops.length - 1]?.id ?? current;
      }
      setActive(current);
      const title = document.getElementById("item-title");
      setShowTitle(title ? title.getBoundingClientRect().bottom < 0 : false);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <nav
      aria-label="Sections"
      className="glass-bar sticky top-14 z-20 -mx-4 mt-10 border-b border-line px-4 py-2.5 sm:-mx-6 sm:px-6 lg:top-16 lg:-mx-10 lg:px-10"
    >
      <div className="flex items-center gap-5">
        {showTitle ? (
          <p className="hidden max-w-[18rem] animate-fade-in truncate text-[0.9375rem] font-semibold tracking-[-0.015em] text-fg lg:block">
            {title}
          </p>
        ) : null}
        <ul className="seg flex w-full justify-between overflow-x-auto [scrollbar-width:none] sm:w-auto sm:justify-start">
          {SECTION_LINKS.map((l, i) => (
            <li key={l.id} className="flex-1 sm:flex-none">
              <a
                href={`#${l.id}`}
                aria-current={active === l.id ? "location" : undefined}
                data-no={String(i + 1).padStart(2, "0")}
                className="seg-item w-full px-2 text-[0.8125rem] sm:px-4 sm:text-sm sm:before:mr-0.5 sm:before:font-mono sm:before:text-[0.6875rem] sm:before:text-faint sm:before:content-[attr(data-no)] aria-[current=location]:before:text-brand-hi"
              >
                {l.label}
                {l.id === "brand-check" && flagged ? (
                  <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
