import Link from "next/link";
import { Frame, LockScreen, sourceOf } from "@/components/library/Frame";
import { MoveFolder, OwnerPanel } from "@/components/library/Manage";
import { Thumb } from "@/components/library/Thumb";
import { Progress, WatchedMark } from "@/components/library/Watched";
import { runtime } from "@/lib/library/links";
import { libraryAccess, listFolders, searchVideos } from "@/lib/library/server";
import { getOrigin } from "@/lib/origin";
import { num } from "@/lib/util";

export const maxDuration = 30;

/** The front of the library: every folder, how far through each one this browser is, and the search. */
export default async function LibraryHome({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  const access = await libraryAccess();
  if (!access.ok) return <LockScreen access={access} next="/library" error={sp.error} />;

  const q = (sp.q ?? "").trim().slice(0, 80);
  const [folders, hits] = await Promise.all([listFolders(), q.length >= 2 ? searchVideos(q) : Promise.resolve(null)]);
  const total = folders.reduce((n, f) => n + f.ids.length, 0);

  return (
    <Frame access={access} q={q} ok={sp.ok} error={sp.error}>
      {hits ? (
        <>
          <div className="label">Search</div>
          <h1 className="mt-1 text-3xl font-medium">{hits.length ? `${hits.length} for "${q}"` : `Nothing for "${q}"`}</h1>
          <p className="mt-2 text-sm text-ink-2">
            {hits.length === 60 ? "Showing the first 60. " : ""}Search looks at video titles. <Link href="/library" className="text-ink underline underline-offset-4">Back to all folders</Link>
          </p>
          <ul className="mt-6 border-t border-line">
            {hits.map((v) => (
              <li key={v.id} className="border-b border-line">
                <Link href={`/library/v/${v.id}`} className="group flex items-center gap-3 py-3">
                  <WatchedMark id={v.id} />
                  <Thumb src={v.thumb_url} className="w-24 sm:w-32" />
                  <div className="min-w-0">
                    <div className="truncate font-medium transition-colors group-hover:text-accent">{v.title}</div>
                    <div className="mt-0.5 truncate text-[13px] text-ink-3">{[v.folder_name, runtime(v.seconds), sourceOf(v.url)].filter(Boolean).join(" · ")}</div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="label">{total ? `${num(total)} ${total === 1 ? "video" : "videos"} in ${folders.length} ${folders.length === 1 ? "folder" : "folders"}` : "Private library"}</div>
          <h1 className="mt-1 text-3xl font-medium">Library</h1>

          {folders.length === 0 ? (
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-ink-2">
              {access.owner ? "Nothing in here yet. Make a folder below, then paste your Loom links into it." : "Nothing has been added yet. Check back soon."}
            </p>
          ) : (
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {folders.map((f, i) => (
                <div key={f.id} className="card relative flex flex-col p-5 transition-colors hover:bg-panel-2">
                  <div className="flex items-start gap-2">
                    <h2 className="min-w-0 flex-1 text-lg font-medium leading-snug">
                      {/* the whole tile is the link */}
                      <Link href={`/library/f/${f.id}`} className="after:absolute after:inset-0 after:rounded-xl">{f.name}</Link>
                    </h2>
                    {access.owner && folders.length > 1 && <div className="relative z-10 -mr-2 -mt-1.5"><MoveFolder id={f.id} first={i === 0} last={i === folders.length - 1} /></div>}
                  </div>
                  {f.note && <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-ink-2">{f.note}</p>}
                  <div className="mt-auto pt-5">
                    {f.ids.length ? <Progress ids={f.ids} /> : <div className="text-[13px] text-ink-3">No videos yet</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {access.owner && <OwnerPanel access={access} address={`${await getOrigin()}/library`} hasFolders={folders.length > 0} />}
    </Frame>
  );
}
