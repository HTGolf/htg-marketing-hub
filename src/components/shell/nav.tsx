"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandIcon, CalendarIcon, ChatIcon, HomeIcon, ItemsIcon, SettingsIcon } from "@/components/ui/icons";

// Phones show five tabs; Settings lives in the account menu there (see the app layout).
const NAV = [
  { href: "/", label: "Home", Icon: HomeIcon, phone: true },
  { href: "/items", label: "Items", Icon: ItemsIcon, phone: true },
  { href: "/calendar", label: "Calendar", Icon: CalendarIcon, phone: true },
  { href: "/assistant", label: "Assistant", Icon: ChatIcon, phone: true },
  { href: "/brand", label: "Brand", Icon: BrandIcon, phone: true },
  { href: "/settings", label: "Settings", Icon: SettingsIcon, phone: false },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Desktop sidebar navigation. */
export function SidebarNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5">
      {NAV.map(({ href, label, Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`group relative flex items-center gap-3 rounded-md px-3 py-2 text-[0.9375rem] transition-colors ${
              active ? "bg-paper font-semibold text-ink shadow-[0_1px_0_var(--line)]" : "text-muted hover:bg-paper/70 hover:text-ink"
            }`}
          >
            <span
              aria-hidden
              className={`absolute top-2 bottom-2 left-0 w-[2px] rounded-full ${active ? "bg-brand" : "bg-transparent"}`}
            />
            <Icon className={active ? "text-brand" : "text-muted group-hover:text-ink"} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Mobile bottom tab bar. */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {NAV.filter((n) => n.phone).map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-col items-center gap-1 pt-2.5 pb-2 text-[0.6875rem] font-medium ${
                active ? "text-ink" : "text-muted"
              }`}
            >
              <span aria-hidden className={`absolute top-0 h-[2px] w-8 rounded-full ${active ? "bg-brand" : ""}`} />
              <Icon size={22} className={active ? "text-brand" : ""} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
