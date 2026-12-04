import Link from "next/link";

const TABS = [
  { href: "/seo", label: "Site audit" },
  { href: "/seo/competitors", label: "Competitors" },
  { href: "/seo/search", label: "Search and AI" },
  { href: "/seo/press", label: "Press and backlinks" },
] as const;

/** Section tabs for the SEO area. `current` is the tab's href. */
export function SeoTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="SEO sections" className="-mx-4 mb-7 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="seg">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} className="seg-item" aria-current={t.href === current ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** "Not set up" panel shared by the SEO pages. */
export function SeoSetup({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="empty-state" data-testid={testId}>
      <p className="empty-title">{title}</p>
      <div className="empty-text space-y-2">{children}</div>
    </div>
  );
}
