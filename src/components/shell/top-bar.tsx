"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { signOut } from "@/app/login/actions";
import {
  AgentIcon,
  InstagramIcon,
  PlusIcon,
  SettingsIcon,
  SignOutIcon,
  SparkIcon,
  UserIcon,
} from "@/components/ui/icons";
import { Mark } from "./wordmark";

const SECTIONS: { prefix: string; label: string }[] = [
  { prefix: "/studio/competitors", label: "Competitor research" },
  { prefix: "/studio", label: "Video studio" },
  { prefix: "/items/new", label: "New item" },
  { prefix: "/items/", label: "Shoot plan" },
  { prefix: "/items", label: "Items" },
  { prefix: "/calendar", label: "Calendar" },
  { prefix: "/assistant", label: "Assistant" },
  { prefix: "/products", label: "Products" },
  { prefix: "/seo", label: "SEO" },
  { prefix: "/instagram", label: "Instagram" },
  { prefix: "/email", label: "Email" },
  { prefix: "/agents", label: "Agents" },
  { prefix: "/brand", label: "Brand vision" },
  { prefix: "/settings", label: "Settings" },
];

function Crumb() {
  const pathname = usePathname();
  const here = pathname === "/" ? "Home" : (SECTIONS.find((s) => pathname.startsWith(s.prefix))?.label ?? "");
  const underItems = pathname.startsWith("/items/");
  return (
    <p className="hidden min-w-0 items-center gap-2 text-[0.84375rem] whitespace-nowrap text-muted lg:flex">
      <span>Harry Taylor Golf</span>
      <span aria-hidden className="text-faint">
        /
      </span>
      {underItems ? (
        <>
          <Link href="/items" className="rounded-sm hover:text-fg">
            Items
          </Link>
          <span aria-hidden className="text-faint">
            /
          </span>
        </>
      ) : null}
      <span className="truncate font-semibold text-fg">{here}</span>
    </p>
  );
}

const noSubscribe = () => () => {};

/**
 * "Ask the assistant or search": a command field. Cmd/Ctrl+K focuses it from anywhere; submitting opens the
 * Assistant with the text ready to send as a new chat.
 */
function CommandField() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(-1);
  const destinations = [{ prefix: "/", label: "Home" }, ...SECTIONS.filter((s) => s.prefix !== "/items/")]
    .filter((s) => (s.label + " " + s.prefix).toLowerCase().includes(value.trim().toLowerCase()))
    .sort(
      (a, b) =>
        Number(b.prefix.slice(1) === value.trim().toLowerCase()) -
        Number(a.prefix.slice(1) === value.trim().toLowerCase()),
    )
    .slice(0, 6);
  function close() {
    setOpen(false);
    setSelected(-1);
  }
  // The shortcut hint names the right key: ⌘ on Apple devices, Ctrl elsewhere (⌘ while rendering on the server).
  const mac = useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => true,
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form
      role="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
      className="group/cmd relative mx-auto flex h-10 min-w-0 flex-1 cursor-text items-center gap-2.5 rounded-[12px] border border-line bg-panel pr-2 pl-3.5 shadow-[inset_0_1px_0_var(--edge)] transition-[border-color,background-color,box-shadow] duration-200 hover:border-line-strong hover:bg-panel-2 focus-within:border-bad-line focus-within:shadow-[0_0_0_4px_var(--brand-wash)] lg:max-w-[560px]"
      onClick={() => input.current?.focus()}
      onSubmit={(e) => {
        e.preventDefault();
        const target = open && selected >= 0 ? destinations[selected] : undefined;
        close();
        if (target) {
          setValue("");
          input.current?.blur();
          router.push(target.prefix);
          return;
        }
        const text = value.trim();
        if (!text) return;
        setValue("");
        input.current?.blur();
        router.push(`/assistant?q=${encodeURIComponent(text)}`);
      }}
    >
      <SparkIcon size={16} className="shrink-0 text-brand-hi" />
      <label htmlFor="command-field" className="sr-only">
        Ask the assistant or search
      </label>
      <input
        id="command-field"
        ref={input}
        type="text"
        enterKeyHint="go"
        autoComplete="off"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setOpen(true);
          setSelected(-1);
          setValue(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            setSelected((i) =>
              e.key === "ArrowDown" ? Math.min(i + 1, destinations.length - 1) : Math.max(-1, i - 1),
            );
          }
          if (e.key === "Escape") e.currentTarget.blur();
        }}
        placeholder="Ask the assistant or search"
        aria-controls={open ? "hub-pages" : undefined}
        aria-activedescendant={selected >= 0 ? "hub-page-" + selected : undefined}
        aria-keyshortcuts="Meta+K Control+K"
        className="h-full min-w-0 flex-1 bg-transparent text-[0.875rem] text-fg outline-none placeholder:text-muted focus-visible:outline-none"
      />
      {open && destinations.length > 0 && (
        <div className="absolute inset-x-0 top-full mt-2 rounded-lg border border-line-strong bg-surface-2 p-2 shadow-pop">
          <p className="px-3 py-2 text-xs text-muted">
            {value.trim() ? "Enter to ask the assistant · ↓ to choose a page" : "Jump to a page"}
          </p>
          <div id="hub-pages" role="listbox" aria-label="Hub pages">
            {destinations.map(({ prefix, label }, i) => (
              <Link
                key={prefix}
                href={prefix}
                id={"hub-page-" + i}
                role="option"
                aria-selected={i === selected}
                className={
                  "block rounded-md px-3 py-2 text-sm hover:bg-panel-hi " +
                  (selected === i ? "bg-panel-hi text-fg" : "text-fg-2")
                }
                onClick={(e) => {
                  e.stopPropagation();
                  close();
                  setValue("");
                  input.current?.blur();
                }}
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
      )}
      <kbd className="kbd hidden shrink-0 sm:inline-block" aria-hidden>
        {mac ? "⌘" : "Ctrl"} K
      </kbd>
    </form>
  );
}

function AccountMenu({ email }: { email: string }) {
  return (
    <details className="group relative lg:hidden">
      <summary
        className="grid h-10 w-10 cursor-pointer list-none place-items-center rounded-full border border-line-strong bg-panel-2 text-fg-2 transition-colors hover:text-fg [&::-webkit-details-marker]:hidden"
        aria-label="Account"
      >
        <UserIcon size={18} />
      </summary>
      <div className="card-solid absolute top-12 right-0 z-50 w-64 animate-fade-in p-2">
        <div className="px-3 pt-2 pb-3">
          <p className="eyebrow">Signed in</p>
          <p className="mt-1 truncate text-sm text-fg-2">{email}</p>
        </div>
        {/* A full page load, so the menu closes behind it. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full page load closes the menu, like Settings below */}
        <a
          href="/instagram"
          className="flex min-h-11 items-center gap-2.5 rounded-md px-3 text-sm font-medium text-fg hover:bg-panel-2"
        >
          <InstagramIcon size={17} className="text-muted" />
          Instagram
        </a>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full page load closes the menu */}
        <a
          href="/agents"
          className="flex min-h-11 items-center gap-2.5 rounded-md px-3 text-sm font-medium text-fg hover:bg-panel-2"
        >
          <AgentIcon size={17} className="text-muted" />
          Agents
        </a>
        <a
          href="/settings"
          className="flex min-h-11 items-center gap-2.5 rounded-md px-3 text-sm font-medium text-fg hover:bg-panel-2"
        >
          <SettingsIcon size={17} className="text-muted" />
          Settings
        </a>
        <form action={signOut}>
          <button className="flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-sm font-medium text-fg hover:bg-panel-2">
            <SignOutIcon size={17} className="text-muted" />
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}

export function TopBar({ email }: { email: string }) {
  return (
    <header className="glass-bar sticky top-0 z-30 flex h-14 items-center gap-2.5 border-b border-line px-4 sm:px-6 lg:h-16 lg:gap-5 lg:px-8">
      <Link href="/" aria-label="Marketing Hub home" className="rounded-[10px] lg:hidden">
        <Mark size="sm" />
      </Link>
      <div className="hidden min-w-0 flex-1 lg:block lg:max-w-[16rem] xl:max-w-none">
        <Crumb />
      </div>
      <CommandField />
      <div className="hidden flex-1 justify-end lg:flex xl:flex-1">
        <Link href="/items/new" className="btn-primary btn-sm">
          <PlusIcon size={16} />
          New item
        </Link>
      </div>
      <AccountMenu email={email} />
    </header>
  );
}
