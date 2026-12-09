import Link from "next/link";
import { Frame, LockScreen, sourceOf } from "@/components/library/Frame";
import { AddVideos, EditVideo, FolderSettings, MoveVideo } from "@/components/library/Manage";
import { Thumb } from "@/components/library/Thumb";
import { Continue, Progress, WatchedMark } from "@/components/library/Watched";
import { runtime } from "@/lib/library/links";
import { getFolder, libraryAccess, listFolderNames, listVideos } from "@/lib/library/server";

// Adding a long list asks Loom about every link, which can take a while.
export const maxDuration = 60;

/** One folder: its videos in order, with a tick on the ones this browser has watched. */
export default async function LibraryFolder({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const here = `/library/f/${id}`;
  const access = await libraryAccess();
  if (!access.ok) return <LockScreen access={access} next={here} error={sp.error} />;

  const folder = await getFolder(id);
  if (!folder) {
    return (
      <Frame access={access} ok={sp.ok} error={sp.error}>
        <h1 className="text-3xl font-medium">That folder is gone</h1>
        <p className="mt-3 text-sm text-ink-2">It may have been deleted or renamed. <Link href="/library" className="text-ink underline underline-offset-4">Back to the library</Link></p>
      </Frame>
    );
  }
  const [videos, folders] = await Promise.all([listVideos(id), access.owner ? listFolderNames() : Promise.resolve([])]);
  const ids = videos.map((v) => v.id);
  // only say how long the folder runs when every video's length is known: half a number is worse than none
  const seconds = videos.every((v) => v.seconds) ? videos.reduce((n, v) => n + (v.seconds ?? 0), 0) : 0;

  return (
    <Frame access={access} ok={sp.ok} error={sp.error}>
      <Link href="/library" className="text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline">Library</Link>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-medium">{folder.name}</h1>
          {folder.note && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2">{folder.note}</p>}
          <div className="mt-2 text-[13px] text-ink-3">
            {[`${videos.length} ${videos.length === 1 ? "video" : "videos"}`, runtime(seconds)].filter(Boolean).join(" · ")}
          </div>
        </div>
        <Continue ids={ids} />
      </div>
      {videos.length > 0 && <Progress ids={ids} className="mt-5 max-w-md" />}

      {access.owner && <div className="mt-6"><AddVideos folderId={folder.id} empty={videos.length === 0} /></div>}

      {videos.length === 0 ? (
        !access.owner && <p className="mt-6 text-sm text-ink-2">No videos in this folder yet.</p>
      ) : (
        <ol className="mt-6 border-t border-line">
          {videos.map((v, i) => (
            <li key={v.id} id={`v-${v.id}`} className="scroll-mt-20 border-b border-line py-3">
              <div className="flex items-center gap-3">
                <span className="num hidden w-6 shrink-0 text-right text-[13px] text-ink-3 sm:block">{i + 1}</span>
                <WatchedMark id={v.id} />
                <Link href={`/library/v/${v.id}`} className="group flex min-w-0 flex-1 items-center gap-3">
                  <Thumb src={v.thumb_url} className="w-24 sm:w-32" />
                  <div className="min-w-0">
                    <div className="line-clamp-2 font-medium leading-snug transition-colors group-hover:text-accent">{v.title}</div>
                    <div className="mt-0.5 truncate text-[13px] text-ink-3">{[runtime(v.seconds), sourceOf(v.url)].filter(Boolean).join(" · ")}</div>
                  </div>
                </Link>
                {access.owner && videos.length > 1 && <MoveVideo id={v.id} folderId={folder.id} first={i === 0} last={i === videos.length - 1} />}
              </div>
              {access.owner && (
                <details className="mt-1 sm:ml-9">
                  <summary className="inline-block cursor-pointer text-[13px] text-ink-3 transition-colors hover:text-ink">Edit</summary>
                  <EditVideo video={v} folders={folders} back={here} />
                </details>
              )}
            </li>
          ))}
        </ol>
      )}

      {access.owner && <FolderSettings folder={folder} count={videos.length} />}
    </Frame>
  );
}
