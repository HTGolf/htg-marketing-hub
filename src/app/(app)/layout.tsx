import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { SidebarNav, TabBar } from "@/components/shell/nav";
import { Wordmark } from "@/components/shell/wordmark";
import { PlusIcon, SettingsIcon, SignOutIcon, UserIcon } from "@/components/ui/icons";
import { ToastProvider } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email ?? "";

  return (
    <ToastProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-ink px-3 py-2 text-sm text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface lg:flex">
        <div className="px-6 pt-7 pb-8">
          <Link href="/" aria-label="Marketing Hub home" className="inline-block rounded-sm">
            <Wordmark />
          </Link>
        </div>
        <div className="px-3">
          <SidebarNav />
        </div>
        <div className="mt-6 px-6">
          <Link href="/items/new" className="btn-dark btn-sm w-full">
            <PlusIcon size={16} />
            New item
          </Link>
        </div>
        <div className="mt-auto border-t border-line px-6 py-5">
          <p className="eyebrow">Signed in</p>
          <p className="mt-1 truncate text-sm text-ink-2" title={email}>
            {email}
          </p>
          <form action={signOut} className="mt-3">
            <button className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink">
              <SignOutIcon size={16} />
              Sign out
            </button>
          </form>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-paper/95 px-4 backdrop-blur lg:hidden">
        <Link href="/" aria-label="Marketing Hub home" className="rounded-sm">
          <Wordmark size="sm" />
        </Link>
        <details className="group relative">
          <summary
            className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full border border-line text-ink-2 [&::-webkit-details-marker]:hidden"
            aria-label="Account"
          >
            <UserIcon size={18} />
          </summary>
          <div className="absolute top-11 right-0 w-64 rounded-lg border border-line bg-paper p-4 shadow-[0_16px_40px_-16px_rgb(0_0_0/0.25)]">
            <p className="eyebrow">Signed in</p>
            <p className="mt-1 truncate text-sm text-ink-2">{email}</p>
            {/* A full page load, so the menu closes behind it. */}
            <a href="/settings" className="mt-3 flex items-center gap-2 border-t border-line pt-3 text-sm font-medium text-ink">
              <SettingsIcon size={16} />
              Settings
            </a>
            <form action={signOut} className="mt-3 border-t border-line pt-3">
              <button className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                <SignOutIcon size={16} />
                Sign out
              </button>
            </form>
          </div>
        </details>
      </header>

      <div className="lg:pl-64">
        <main
          id="main"
          className="mx-auto w-full max-w-6xl px-4 pt-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-12 lg:pt-12 lg:pb-16"
        >
          {children}
        </main>
      </div>

      <TabBar />
    </ToastProvider>
  );
}
