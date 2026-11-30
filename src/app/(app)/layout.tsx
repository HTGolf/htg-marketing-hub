import Link from "next/link";
import { signOut } from "@/app/login/actions";
import { RailNav, RailTip, TabBar } from "@/components/shell/nav";
import { TopBar } from "@/components/shell/top-bar";
import { Mark } from "@/components/shell/wordmark";
import { SignOutIcon } from "@/components/ui/icons";
import { ToastProvider } from "@/components/ui/toast";
import { createClient } from "@/lib/supabase/server";

function initials(email: string) {
  const name = email.split("@")[0] ?? "";
  const parts = name.split(/[._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "·";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email ?? "";

  return (
    <ToastProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-surface-3 px-3 py-2 text-sm text-fg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Desktop icon rail */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col items-center border-r border-line bg-gradient-to-b from-surface to-canvas py-[18px] lg:flex">
        <Link href="/" aria-label="Marketing Hub home" className="mb-[18px] rounded-[12px]">
          <Mark />
        </Link>
        <RailNav />
        <div className="mt-auto flex flex-col items-center gap-3">
          <form action={signOut}>
            <button className="group relative grid h-[46px] w-[46px] place-items-center rounded-[13px] text-muted transition-colors duration-200 hover:bg-panel-2 hover:text-fg">
              <SignOutIcon size={19} />
              <RailTip>Sign out</RailTip>
            </button>
          </form>
          <span
            className="grid h-[34px] w-[34px] place-items-center rounded-full border border-line-strong bg-gradient-to-br from-surface-3 to-surface text-[0.75rem] font-semibold text-fg-2"
            title={email}
          >
            <span aria-hidden>{initials(email)}</span>
            <span className="sr-only">Signed in as {email}</span>
          </span>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[76px]">
        <TopBar email={email} />
        <main
          id="main"
          className="mx-auto w-full max-w-[1320px] px-4 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-10 lg:pt-9 lg:pb-24"
        >
          {children}
        </main>
      </div>

      <TabBar />
    </ToastProvider>
  );
}
