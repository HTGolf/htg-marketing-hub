import Link from "next/link";
import { ArrowRightIcon, FilmIcon, ImageIcon } from "@/components/ui/icons";
import type { LibraryAsset } from "@/lib/library";

/** Home: the newest few assets in the Higgsfield library. */
export function LibraryTile({ assets }: { assets: LibraryAsset[] | null }) {
  return (
    <section aria-labelledby="library-h" className="card mt-4 p-5 sm:p-6" data-testid="home-library">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id="library-h" className="panel-title">
          Higgsfield library
        </h2>
        <Link href="/library" className="link-arrow">
          Open library
          <ArrowRightIcon size={15} />
        </Link>
      </div>
      {assets === null ? (
        <p className="text-sm text-muted">The library is unavailable right now.</p>
      ) : assets.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing yet. AI examples made on items land here, and you can{" "}
          <Link href="/library" className="btn-link">
            add files or Higgsfield links
          </Link>
          .
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {assets.map((a) => (
            <li key={a.ref} className="min-w-0">
              <Link
                href="/library"
                className="relative block aspect-square overflow-hidden rounded-md border border-line bg-panel transition-colors duration-200 hover:border-line-strong"
                title={a.title}
              >
                {a.url ? (
                  a.kind === "video" ? (
                    <video src={`${a.url}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URLs from private storage
                    <img src={a.url} alt={a.title} loading="lazy" className="h-full w-full object-cover" />
                  )
                ) : (
                  <span className="grid h-full w-full place-items-center text-muted">
                    <ImageIcon size={18} />
                  </span>
                )}
                {a.kind === "video" ? (
                  <span className="absolute right-1.5 bottom-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white">
                    <FilmIcon size={12} />
                    <span className="sr-only">Video</span>
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
