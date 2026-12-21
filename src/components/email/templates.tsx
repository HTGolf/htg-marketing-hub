"use client";

import { useState, useRef, useEffect } from "react";
import {
  catalog,
  campaign,
  categories,
  destination,
  retail,
  withProduct,
  type Target,
  type Design,
  type Offer,
} from "@/lib/email/catalog";
import { template } from "@/lib/email/design";
import { renderEmail, https, type Draft } from "@/lib/email/model";
import { photo } from "@/lib/email/photos";
import { guidePath } from "@/lib/email/guides";
import { CloseIcon, ArrowLeftIcon, ArrowRightIcon, SearchIcon, PlusIcon } from "@/components/ui/icons";
import ui from "./templates.module.css";

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'\-.]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const library = catalog.filter((d) => d.base !== "Blank");
const picks = [
  ...catalog.filter((d) => d.guide).map((d) => d.name),
  "The wedge set",
  "The glove launch",
  "Divot tool feature",
  "Christmas gift guide",
  "Father’s Day",
  "Black Friday",
  "Percentage off",
  "Free shipping",
  "Magnetic towel",
  "The shop is open",
  "Summer heat",
  "Wedge bundle",
];
const ordered = [
  ...picks.map((name) => library.find((d) => d.name === name)!),
  ...library.filter((d) => !picks.includes(d.name)),
];
const filters = ["All", ...categories, "Favorites"];
function Cover({ design: d }: { design: Design }) {
  if (d.guide)
    return (
      <span className={ui.cover} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo(d.photo).url} alt="" className="h-full w-full object-cover object-top" />
      </span>
    );
  const dark = d.style === "night" || d.style === "poster";
  return (
    <span
      aria-hidden
      className={ui.cover}
      data-layout={d.style}
      style={{ color: dark ? "white" : "#101010", background: dark ? "#0a0a0a" : "#f4f2ee" }}
    >
      <span className={ui.ribbon}>{d.name}</span>
      <span className={ui.logo}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo("logo").url} alt="" />
      </span>
      <span className={ui.head}>{d.headline}</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img loading="lazy" className={ui.picture} src={photo(d.photo).url} alt="" />
      <span className={ui.caption}>{d.body}</span>
    </span>
  );
}
const productNames = {
  Shop: "Full shop",
  Wedges: "Three-wedge set",
  Gloves: "Glove 3-pack",
  Tool: "Divot tool",
  Towel: "Magnetic towel",
  Gap: "52° gap wedge",
  Sand: "56° sand wedge",
  Lob: "60° lob wedge",
};
function Customize({ d, use, replace }: { d: Design; use: (draft: Draft) => void; replace: boolean }) {
  const required = d.category === "Deals";
  const [occasion, setOccasion] = useState("");
  const custom = d.name === "Custom holiday";
  const [target, setTarget] = useState<Target>(d.target);
  const selected =
    custom && occasion.trim() ? { ...d, name: occasion.trim(), subject: occasion.trim() + " · " + d.headline } : d;
  const product = withProduct(selected, target);
  const [promo, setPromo] = useState(required);
  const [deal, setDeal] = useState<Offer>({ offer: "", code: "", terms: "", destination: destination(d) });
  const active = promo && !!deal.offer.trim();
  const draft = campaign(product, active ? deal : undefined);
  const mail = renderEmail(draft, "Business mailing address", "", "Alex");
  const valid =
    (!custom || !!occasion.trim()) && (!promo || (active && !!https(deal.destination) && !!deal.terms.trim()));
  const [phone, mobile] = useState(false);
  const update = (name: keyof Offer, text: string) => setDeal((data) => ({ ...data, [name]: text }));
  return (
    <div className={ui.custom}>
      <div className={ui.options}>
        <p className={ui.type}>{d.category}</p>
        <h3>{d.name}</h3>
        {d.guide && (
          <div className="text-sm">
            Editable email with linked choices. The public guide stays separate from your draft.
            <a className="btn-secondary btn-sm mt-2" href={guidePath(d.guide)} target="_blank" rel="noopener">
              Try interactive guide ↗
            </a>
          </div>
        )}
        <div>
          <div className="label">Subject line</div>
          <strong>{draft.subject}</strong>
          <p className="mt-1 text-xs text-muted">{draft.preheader}</p>
        </div>
        {custom && (
          <label>
            Holiday name
            <input
              className="field mt-1"
              value={occasion}
              maxLength={48}
              onChange={(e) => setOccasion(e.target.value)}
              placeholder="Name your occasion"
            />
          </label>
        )}
        {(custom || (required && d.target === "Shop")) && (
          <label>
            Featured product
            <select
              className="field mt-1"
              value={target}
              onChange={(e) => {
                const pick = e.target.value as Target;
                setTarget(pick);
                update("destination", destination(withProduct(d, pick)));
              }}
            >
              {(Object.keys(retail) as (keyof typeof productNames)[]).map((k) => (
                <option key={k} value={k}>
                  {productNames[k]}
                </option>
              ))}
            </select>
          </label>
        )}
        {!d.base && d.style !== "letter" && !required && (
          <label className="flex cursor-pointer items-center gap-2 font-semibold">
            <input type="checkbox" checked={promo} onChange={(e) => setPromo(e.target.checked)} />
            Add an offer
          </label>
        )}
        {promo && (
          <>
            <label>
              Offer
              <input
                className="field mt-1"
                maxLength={74}
                value={deal.offer}
                onChange={(e) => update("offer", e.target.value)}
                placeholder="e.g. 15% off wedges"
              />
            </label>
            <label>
              Discount code (optional)
              <input
                className="field mt-1"
                maxLength={32}
                value={deal.code}
                onChange={(e) => update("code", e.target.value)}
                placeholder="Enter your Shopify code"
              />
            </label>
            <label>
              Terms and end date
              <textarea
                className="field mt-1"
                rows={2}
                maxLength={240}
                value={deal.terms}
                onChange={(e) => update("terms", e.target.value)}
                placeholder="Eligible items, exclusions and cutoff time"
              />
            </label>
            <label>
              Offer link
              <input
                className="field mt-1"
                type="url"
                value={deal.destination}
                maxLength={2000}
                onChange={(e) => update("destination", e.target.value)}
              />
            </label>
            <p className="text-xs text-muted">
              {!https(deal.destination)
                ? "Use a valid HTTPS link."
                : "Use an active Shopify offer. This only changes the email. Confirm pricing and availability before sending."}
            </p>
          </>
        )}
        <div className={ui.apply}>
          <button className="btn-primary w-full" disabled={!valid} onClick={() => use(draft)}>
            Use template <ArrowRightIcon size={16} />
          </button>
          <p>
            {replace
              ? "Replaces the design and subject. Your audience stays the same. Undo to restore."
              : d.base === "Welcome"
                ? "Starts a welcome draft for future Shopify signups."
                : "Starts a new editable draft."}
          </p>
        </div>
      </div>
      <div className={ui.preview}>
        <div className="flex items-center justify-center gap-1">
          {["Desktop", "Mobile"].map((label, i) => (
            <button key={label} aria-pressed={phone === !!i} onClick={() => mobile(!!i)}>
              {label}
            </button>
          ))}
        </div>
        <iframe
          className={ui.frame}
          title="Template preview"
          sandbox=""
          srcDoc={mail.html}
          style={{ maxWidth: phone ? 375 : 600 }}
        />
      </div>
    </div>
  );
}

export function TemplateGallery({
  choose,
  close,
  replace,
  storageKey,
}: {
  choose: (draft: Draft) => void;
  close: () => void;
  replace: boolean;
  storageKey: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, search] = useState("");
  const [filter, select] = useState("All");
  const [active, view] = useState<Design>();
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const a = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(a) ? a : [];
    } catch {
      return [];
    }
  });
  const [note, setNote] = useState("");
  function star(name: string) {
    const next = favorites.includes(name) ? favorites.filter((x) => x !== name) : [...favorites, name];
    setFavorites(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setNote("Favorites will last until this window closes.");
    }
  }
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const results = ordered.filter((d) => {
    const matches = filter === "All" || filter === d.category || (filter === "Favorites" && favorites.includes(d.name));
    const extra =
      d.name === "Buy one, get one"
        ? "bogo 2 for 1"
        : d.name === "Custom holiday"
          ? "other holiday custom event"
          : d.name.includes("July 4")
            ? "4th of july fourth of july"
            : d.name === "Percentage off"
              ? "percent % sale"
              : d.name.includes("VIP")
                ? "loyalty"
                : "";
    const terms = normalize([d.name, d.category, d.target, d.subject, d.body, d.headline, d.detail, extra].join(" "));
    return (
      matches &&
      normalize(q)
        .split(" ")
        .every((word) => terms.includes(word))
    );
  });
  return (
    <dialog
      ref={dialog}
      className={ui.dialog}
      aria-label="Template library"
      onCancel={(e) => {
        e.preventDefault();
        if (active) view(undefined);
        else close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <header className={ui.top}>
        {active ? (
          <button className="btn-secondary btn-sm" onClick={() => view(undefined)}>
            <ArrowLeftIcon size={15} />
            All templates
          </button>
        ) : (
          <>
            <h2>
              Template library <span>{library.length}</span>
            </h2>
            <button onClick={() => choose(template("Blank"))} className="btn-secondary btn-sm">
              <PlusIcon size={14} />
              Start blank
            </button>
          </>
        )}
        <button className="btn-quiet btn-icon" aria-label="Close templates" onClick={close}>
          <CloseIcon size={18} />
        </button>
      </header>
      <div hidden={!!active} className={ui.browse}>
        <div className={ui.filters}>
          <label className={ui.search}>
            <SearchIcon size={18} />
            <input
              type="search"
              aria-label="Search templates"
              placeholder="Search by holiday, product or deal"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className={ui.chips}>
            {filters.map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => select(f)}>
                {f}
              </button>
            ))}
          </div>
        </div>
        <div key={filter + q} className={ui.scroll}>
          <div className={ui.meta}>
            {results.length === library.length ? "Featured designs" : results.length + " matching designs"}{" "}
            <span>{note || "★ Favorites are saved in this browser"}</span>
          </div>
          <div className={ui.grid}>
            {results.map((d) => (
              <div key={d.name} className={ui.card}>
                <button aria-label={d.name} onClick={() => view(d)} className={ui.open}>
                  <Cover design={d} />
                  <span className={ui.name}>{d.name}</span>
                  <span className={ui.category}>{d.category}</span>
                </button>
                <button
                  aria-label={"Favorite " + d.name}
                  title="Favorite"
                  aria-pressed={favorites.includes(d.name)}
                  className={ui.star}
                  onClick={() => star(d.name)}
                >
                  {favorites.includes(d.name) ? "★" : "☆"}
                </button>
              </div>
            ))}
          </div>
          {!results.length && (
            <div className="py-12 text-center">
              <p className="mb-4 text-sm">
                {filter === "Favorites" && !favorites.length
                  ? "Star a design to keep it here."
                  : "No matches. Try a product or a shorter holiday name."}
              </p>
              <button
                className="btn-secondary"
                onClick={() => {
                  select("All");
                  search("");
                }}
              >
                Show all templates
              </button>
            </div>
          )}
        </div>
      </div>
      {active && <Customize d={active} use={choose} replace={replace} />}
    </dialog>
  );
}
