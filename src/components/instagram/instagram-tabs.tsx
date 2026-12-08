import Link from "next/link";

const SECTIONS = [
  { href: "/instagram", label: "Posts" },
  { href: "/instagram/plan", label: "Plan" },
  { href: "/instagram/inbox", label: "Inbox" },
] as const;

const INBOX_VIEWS = [
  { href: "/instagram/inbox", label: "Messages" },
  { href: "/instagram/inbox/comments", label: "Comments" },
] as const;

/** Posts, Plan and Inbox, at the top of the Instagram pages. */
export function InstagramTabs({ current }: { current: (typeof SECTIONS)[number]["href"] }) {
  return (
    <nav aria-label="Instagram sections" className="-mx-4 mb-7 overflow-x-auto px-4 sm:mx-0 sm:px-0" data-testid="ig-tabs">
      <div className="seg">
        {SECTIONS.map((t) => (
          <Link key={t.href} href={t.href} className="seg-item" aria-current={t.href === current ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** Messages and Comments, inside the inbox. */
export function InboxTabs({ current }: { current: (typeof INBOX_VIEWS)[number]["href"] }) {
  return (
    <nav aria-label="Inbox views" className="overflow-x-auto" data-testid="inbox-tabs">
      <div className="seg">
        {INBOX_VIEWS.map((t) => (
          <Link key={t.href} href={t.href} className="seg-item" aria-current={t.href === current ? "page" : undefined}>
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
