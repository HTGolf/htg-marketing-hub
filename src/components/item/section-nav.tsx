"use client";

import { useEffect, useState } from "react";

export const SECTION_LINKS = [
  { id: "concept", label: "Concept" },
  { id: "locations", label: "Locations" },
  { id: "shot-list", label: "Shot list" },
  { id: "brand-check", label: "Brand check" },
] as const;

/** Sticky in-page navigation; highlights the section currently in view. */
export function SectionNav({ title }: { title: string }) {
  const [active, setActive] = useState<string | null>(null);
  const [showTitle, setShowTitle] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // The active section is the last one whose top has passed under the sticky bars.
      const line = window.innerWidth >= 1024 ? 140 : 190;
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
      className="sticky top-14 z-20 -mx-4 mt-10 border-b border-line bg-paper/95 px-4 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-12 lg:px-12"
    >
      <div className="flex items-center gap-6">
        {showTitle ? (
          <p className="hidden max-w-[18rem] truncate font-serif text-[1.0625rem] text-ink lg:block">{title}</p>
        ) : null}
        <ul className="grid flex-1 grid-cols-4 sm:flex sm:flex-none sm:gap-7">
          {SECTION_LINKS.map((l) => (
            <li key={l.id}>
              <a
                href={`#${l.id}`}
                aria-current={active === l.id ? "location" : undefined}
                className={`relative block py-3.5 text-center text-[0.8125rem] whitespace-nowrap transition-colors sm:text-left sm:text-sm ${
                  active === l.id ? "font-semibold text-ink" : "text-muted hover:text-ink"
                }`}
              >
                {l.label}
                <span
                  aria-hidden
                  className={`absolute inset-x-1 -bottom-px h-[2px] rounded-full sm:inset-x-0 ${active === l.id ? "bg-brand" : "bg-transparent"}`}
                />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
