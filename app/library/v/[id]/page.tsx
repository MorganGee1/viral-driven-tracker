import Link from "next/link";
import { Frame, LockScreen, Player, sourceOf } from "@/components/library/Frame";
import { EditVideo } from "@/components/library/Manage";
import { DoneNext, WatchedMark } from "@/components/library/Watched";
import { parseLink, runtime } from "@/lib/library/links";
import { getFolder, getVideo, libraryAccess, listFolderNames, listVideos } from "@/lib/library/server";

export const maxDuration = 30;

/** One video: the player, what comes before and after it, and the rest of its folder down the side. */
export default async function LibraryVideo({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const here = `/library/v/${id}`;
  const access = await libraryAccess();
  if (!access.ok) return <LockScreen access={access} next={here} error={sp.error} />;

  const video = await getVideo(id);
  if (!video) {
    return (
      <Frame access={access} ok={sp.ok} error={sp.error}>
        <h1 className="text-3xl font-medium">That video is gone</h1>
        <p className="mt-3 text-sm text-ink-2">It may have been taken out of the library. <Link href="/library" className="text-ink underline underline-offset-4">Back to the library</Link></p>
      </Frame>
    );
  }
  const [folder, videos, folders] = await Promise.all([
    getFolder(video.folder_id), listVideos(video.folder_id), access.owner ? listFolderNames() : Promise.resolve([]),
  ]);
  const at = videos.findIndex((v) => v.id === video.id);
  const prev = at > 0 ? videos[at - 1] : null;
  const next = at >= 0 && at < videos.length - 1 ? videos[at + 1] : null;
  const link = parseLink(video.url);
  const folderHref = `/library/f/${video.folder_id}`;

  return (
    <Frame access={access} ok={sp.ok} error={sp.error}>
      <Link href={folderHref} className="text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline">{folder?.name ?? "Library"}</Link>
      <div className="mt-3 grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <Player url={video.url} title={video.title} />
          <h1 className="mt-5 text-2xl font-medium leading-snug md:text-[28px] md:leading-9">{video.title}</h1>
          <div className="mt-1.5 text-[13px] text-ink-3">
            {[at >= 0 ? `${at + 1} of ${videos.length}` : "", runtime(video.seconds), sourceOf(video.url)].filter(Boolean).join(" · ")}
            {link && link.source !== "link" && <> · <a href={link.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-ink">Open on its own page</a></>}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <DoneNext id={video.id} nextHref={next ? `/library/v/${next.id}` : null} />
            {prev && <Link href={`/library/v/${prev.id}`} className="text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline">Previous video</Link>}
          </div>
          {video.note && <p className="mt-6 max-w-2xl whitespace-pre-line border-t border-line pt-5 text-[15px] leading-relaxed text-ink-2">{video.note}</p>}
          {access.owner && (
            <details className="mt-8 border-t border-line pt-4">
              <summary className="inline-block cursor-pointer text-[13px] text-ink-3 transition-colors hover:text-ink">Edit this video</summary>
              <EditVideo video={video} folders={folders} back={here} />
            </details>
          )}
        </div>

        <aside aria-label="In this folder" className="min-w-0">
          <div className="label">In this folder</div>
          <ol className="mt-2 border-t border-line lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto">
            {videos.map((v, i) => {
              const on = v.id === video.id;
              return (
                <li key={v.id} className="border-b border-line">
                  <Link href={`/library/v/${v.id}`} aria-current={on ? "page" : undefined}
                    className={`flex items-center gap-3 px-2 py-2.5 text-sm transition-colors ${on ? "bg-panel-2 text-ink" : "text-ink-2 hover:bg-panel hover:text-ink"}`}>
                    <WatchedMark id={v.id} />
                    <span className="min-w-0 flex-1">
                      <span className={`line-clamp-2 leading-snug ${on ? "font-medium" : ""}`}>{i + 1}. {v.title}</span>
                      {v.seconds ? <span className="num mt-0.5 block text-xs text-ink-3">{runtime(v.seconds)}</span> : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </Frame>
  );
}
