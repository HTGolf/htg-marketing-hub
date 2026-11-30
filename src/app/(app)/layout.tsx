import Link from "next/link";
import { signOut } from "@/app/login/actions";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/items", label: "Items" },
  { href: "/brand", label: "Brand" },
  { href: "/settings", label: "Settings" },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-10 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="flex items-center gap-2">
            <span className="h-5 w-1 bg-brand" aria-hidden />
            <span className="text-sm font-bold tracking-wide">
              HTG <span className="text-brand">Marketing Hub</span>
            </span>
          </Link>
          <form action={signOut}>
            <button className="text-xs font-semibold text-muted hover:text-ink">Sign out</button>
          </form>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3 pb-2" aria-label="Main">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface"
            >
              {n.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
    </>
  );
}
