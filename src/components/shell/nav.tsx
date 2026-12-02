"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AgentIcon, BrandIcon, CalendarIcon, ChatIcon, GlobeIcon, HomeIcon, ImageIcon, InstagramIcon, ItemsIcon, PlusIcon, SettingsIcon } from "@/components/ui/icons";

// Phones show six tabs; Instagram, Agents, the Higgsfield library and Settings live in the account menu there (see the top bar).
export const NAV = [
  { href: "/", label: "Home", Icon: HomeIcon, phone: true },
  { href: "/items", label: "Items", Icon: ItemsIcon, phone: true },
  { href: "/calendar", label: "Calendar", Icon: CalendarIcon, phone: true },
  { href: "/assistant", label: "Assistant", Icon: ChatIcon, phone: true },
  { href: "/seo", label: "SEO", Icon: GlobeIcon, phone: true },
  { href: "/instagram", label: "Instagram", Icon: InstagramIcon, phone: false },
  { href: "/agents", label: "Agents", Icon: AgentIcon, phone: false },
  { href: "/library", label: "Higgsfield library", Icon: ImageIcon, phone: false },
  { href: "/brand", label: "Brand", Icon: BrandIcon, phone: true },
  { href: "/settings", label: "Settings", Icon: SettingsIcon, phone: false },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Tooltip for an icon-only rail control. It is the control's text content, so it is also the accessible name;
 * it shows on hover and on keyboard focus.
 */
export function RailTip({ children }: { children: React.ReactNode }) {
  return (
    <span className="pointer-events-none absolute top-1/2 left-[calc(100%+12px)] z-50 -translate-x-1 -translate-y-1/2 rounded-sm border border-line-strong bg-surface-3 px-2.5 py-1.5 text-[0.78125rem] font-medium whitespace-nowrap text-fg opacity-0 shadow-pop transition-[opacity,transform] duration-200 ease-studio group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
      {children}
    </span>
  );
}

const railButton =
  "group relative grid h-[46px] w-[46px] place-items-center rounded-[13px] transition-[background-color,color,box-shadow] duration-200 ease-studio";

/** Desktop icon rail. */
export function RailNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col items-center gap-1.5">
      {NAV.map(({ href, label, Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`${railButton} ${
              active
                ? "bg-panel-hi text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]"
                : "text-muted hover:bg-panel-2 hover:text-fg"
            }`}
          >
            {active ? (
              <span
                aria-hidden
                className="absolute top-[13px] bottom-[13px] -left-[15px] w-[3px] rounded-r-[3px] bg-brand shadow-[0_0_12px_var(--brand-glow)]"
              />
            ) : null}
            <Icon size={20} />
            <RailTip>{label}</RailTip>
          </Link>
        );
      })}
      <Link
        href="/items/new"
        className={`${railButton} mt-3 bg-brand text-on-brand shadow-brand hover:bg-brand-hover`}
      >
        <PlusIcon size={20} />
        <RailTip>New item</RailTip>
      </Link>
    </nav>
  );
}

/** Phone tab bar: a floating dock above the home indicator. */
export function TabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="glass-dock fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 rounded-xl border border-line-strong p-1.5 shadow-[0_20px_40px_-10px_rgb(0_0_0/0.9)] lg:hidden"
    >
      <div className="mx-auto grid h-[52px] max-w-lg grid-cols-6 gap-0.5">
        {NAV.filter((n) => n.phone).map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-[3px] rounded-[16px] text-[0.625rem] font-medium transition-colors duration-200 ${
                active ? "bg-panel-hi text-fg" : "text-muted hover:text-fg"
              }`}
            >
              <Icon size={22} className={active ? "text-brand-hi drop-shadow-[0_0_6px_var(--brand-glow)]" : ""} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
