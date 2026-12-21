"use client";
import { useState } from "react";
import type { Guide } from "@/lib/email/guides";
import { shop, links } from "@/lib/email/shop";
import { photo } from "@/lib/email/photos";

/* eslint-disable @next/next/no-img-element */
export function FieldGuide({ guide: g, start }: { guide: Guide; start: number }) {
  const [choice, setChoice] = useState(start);
  const [, heading, advice, target] = g.choices[choice];
  const dark = { background: g.ink, color: g.paper };
  const light = { background: g.paper, color: g.ink };
  const display = { fontFamily: "'Oswald Variable',sans-serif" };
  return (
    <main style={light} className="min-h-screen">
      <div className="mx-auto grid max-w-[1260px] lg:grid-cols-2">
        <div>
          <img
            width={1200}
            height={1304}
            className="mx-auto h-auto w-full max-lg:max-w-[520px] lg:sticky lg:top-0"
            alt={photo(g.hero).name}
            src={photo(g.hero).url}
          />
        </div>
        <div className="px-6 py-8 sm:p-12 lg:py-16">
          <p className="mb-4 text-xs font-bold uppercase tracking-[.2em]">HTG &nbsp; / &nbsp; Field guide</p>
          <h1 className="text-4xl font-bold uppercase sm:text-6xl" style={display}>
            {g.question}
          </h1>
          <p className="mt-4">{g.prompt}</p>
          <div className="my-6 grid gap-2">
            {g.choices.map(([label], i) => (
              <button
                key={label}
                onClick={() => setChoice(i)}
                aria-pressed={choice === i}
                style={choice === i ? dark : light}
                className="flex cursor-pointer justify-between rounded-xl border-2 px-5 py-3 text-left font-bold hover:underline"
              >
                {label}
                <span aria-hidden>{choice === i ? "✓" : "+"}</span>
              </button>
            ))}
          </div>
          <section className="rounded-2xl bg-white p-6" aria-live="polite">
            <h2 style={display} className="text-3xl font-bold uppercase">
              {heading}
            </h2>
            <p className="mt-3 leading-relaxed">{advice}</p>
            <a className="mt-5 inline-block rounded-full px-6 py-3 font-bold" style={dark} href={shop(target)}>
              {links[target][0]} →
            </a>
          </section>
          <details className="my-6 border-y py-5">
            <summary className="cursor-pointer font-bold">{g.lesson}</summary>
            <p className="pt-3">{g.advice}</p>
          </details>
          <h2 style={display} className="mb-4 text-4xl font-bold uppercase">
            {g.close}
          </h2>
          <p className="whitespace-pre-line">{g.summary}</p>
          <a className="mt-5 inline-block rounded-full px-7 py-4 font-bold" style={dark} href={shop(g.target)}>
            {links[g.target][0]} →
          </a>
        </div>
      </div>
    </main>
  );
}
