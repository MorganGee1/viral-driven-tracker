import { CopyButton } from "@/components/app/CopyButton";
import {
  folderCreate, folderDelete, folderMove, folderSort, folderUpdate,
  libraryClose, librarySetPassword, videoAddMany, videoDelete, videoMove, videoUpdate,
} from "@/lib/library/actions";
import { MIN_PASSWORD } from "@/lib/library/gate";
import type { Access, FolderRow, Video } from "@/lib/library/server";
import { fmtDay } from "@/lib/util";

/**
 * Everything on a library page that only the owner sees. These only draw the forms: lib/library/actions.ts
 * checks the person is the owner before anything changes, and the database checks again.
 */

const arrow = "flex h-8 w-8 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-panel-2 hover:text-ink disabled:pointer-events-none disabled:opacity-25";

/**
 * Up and down for one row of a list. `first` and `last` grey out the way that goes nowhere.
 * Each arrow is its own small form with the direction written into it: a button's own name and value do
 * not travel with a form that is sent this way, so the direction cannot ride on the button.
 */
export function MoveVideo({ id, folderId, first, last }: { id: string; folderId: string; first: boolean; last: boolean }) {
  const one = (dir: "up" | "down", off: boolean, label: string) => (
    <form action={videoMove}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="folder_id" value={folderId} />
      <input type="hidden" name="dir" value={dir} />
      <button disabled={off} aria-label={label} title={label} className={arrow}>{dir === "up" ? "↑" : "↓"}</button>
    </form>
  );
  return <div className="flex shrink-0 items-center">{one("up", first, "Move up")}{one("down", last, "Move down")}</div>;
}

export function MoveFolder({ id, first, last }: { id: string; first: boolean; last: boolean }) {
  const one = (dir: "up" | "down", off: boolean, label: string) => (
    <form action={folderMove}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="dir" value={dir} />
      <button disabled={off} aria-label={label} title={label} className={arrow}>{dir === "up" ? "↑" : "↓"}</button>
    </form>
  );
  return <div className="flex shrink-0 items-center">{one("up", first, "Move earlier")}{one("down", last, "Move later")}</div>;
}

/** The box at the top of a folder: paste links, get videos. */
export function AddVideos({ folderId, empty }: { folderId: string; empty: boolean }) {
  return (
    <form action={videoAddMany} className="card p-5">
      <input type="hidden" name="folder_id" value={folderId} />
      <label htmlFor="add-links" className="text-base font-medium">{empty ? "Paste your Loom links" : "Add more videos"}</label>
      <p className="mt-1 text-sm leading-relaxed text-ink-2">
        One link per line, up to 200 at a time. Each one takes its name, picture and length from Loom.
        Want your own name on one? Put it in front of the link.
      </p>
      <textarea id="add-links" name="text" required rows={empty ? 6 : 4} spellCheck={false}
        placeholder={"https://www.loom.com/share/…\nModule 2: Hooks | https://www.loom.com/share/…"}
        className="input mt-3 font-mono text-[13px] leading-6" />
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button className="btn-primary">Add videos</button>
        <p className="min-w-0 flex-1 text-[13px] leading-5 text-ink-3">
          In Loom, set each video so anyone with the link can view it. A video kept to your workspace only plays for you.
        </p>
      </div>
    </form>
  );
}

/** Title, link, note and folder of one video, plus taking it out of the library. Sits inside an "Edit" fold. */
export function EditVideo({ video, folders, back }: { video: Video; folders: { id: string; name: string }[]; back: string }) {
  return (
    <div className="mt-3 grid gap-4 rounded-xl bg-panel p-4 md:grid-cols-[minmax(0,1fr)_auto]">
      <form action={videoUpdate} className="grid gap-3">
        <input type="hidden" name="id" value={video.id} />
        <input type="hidden" name="back" value={back} />
        <label className="grid gap-1.5"><span className="label">Title</span>
          <input name="title" defaultValue={video.title} required maxLength={200} className="input" /></label>
        <label className="grid gap-1.5"><span className="label">Link</span>
          <input name="link" defaultValue={video.url} required maxLength={2000} spellCheck={false} className="input font-mono text-[13px]" /></label>
        <label className="grid gap-1.5"><span className="label">Notes shown under the video (optional)</span>
          <textarea name="note" defaultValue={video.note} rows={3} maxLength={4000} className="input" /></label>
        {folders.length > 1 && (
          <label className="grid gap-1.5"><span className="label">Folder</span>
            <select name="folder_id" defaultValue={video.folder_id} className="select">
              {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></label>
        )}
        <div><button className="btn-ghost">Save</button></div>
      </form>
      <form action={videoDelete} className="md:self-end">
        <input type="hidden" name="id" value={video.id} />
        <input type="hidden" name="back" value={back} />
        <button className="btn-danger btn-sm">Remove from library</button>
      </form>
    </div>
  );
}

/** Rename, sort and delete, folded away at the bottom of a folder. */
export function FolderSettings({ folder, count }: { folder: FolderRow; count: number }) {
  return (
    <details className="mt-10 border-t border-line pt-5">
      <summary className="cursor-pointer text-sm text-ink-2 transition-colors hover:text-ink">Folder settings</summary>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <form action={folderUpdate} className="card grid gap-3 p-5">
          <input type="hidden" name="id" value={folder.id} />
          <label className="grid gap-1.5"><span className="label">Folder name</span>
            <input name="name" defaultValue={folder.name} required maxLength={120} className="input" /></label>
          <label className="grid gap-1.5"><span className="label">A line about it (optional)</span>
            <input name="note" defaultValue={folder.note} maxLength={600} className="input" /></label>
          <div><button className="btn-ghost">Save</button></div>
        </form>
        <div className="grid content-start gap-4">
          {count > 1 && (
            <form action={folderSort} className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-5">
              <input type="hidden" name="folder_id" value={folder.id} />
              <p className="min-w-0 flex-1 text-sm leading-relaxed text-ink-2">Put the videos in title order. Numbers are read as numbers, so Module 2 comes before Module 10.</p>
              <button className="btn-ghost">Sort by title</button>
            </form>
          )}
          <form action={folderDelete} className="card grid gap-3 p-5">
            <input type="hidden" name="id" value={folder.id} />
            <label className="flex items-start gap-3 text-sm leading-relaxed text-ink-2">
              <input type="checkbox" name="sure" value="yes" required className="mt-1 h-4 w-4 accent-[var(--color-down)]" />
              <span>Delete this folder{count ? ` and the ${count} ${count === 1 ? "video" : "videos"} listed in it` : ""}. The films stay on Loom. Only the library&apos;s list of them goes.</span>
            </label>
            <div><button className="btn-danger">Delete folder</button></div>
          </form>
        </div>
      </div>
    </details>
  );
}

/** The owner's corner of the front page: a new folder, and the password. */
export function OwnerPanel({ access, address, hasFolders }: { access: Access; address: string; hasFolders: boolean }) {
  return (
    <section aria-label="Owner" className="mt-12 border-t border-line pt-8">
      <div className="label">Only you see this part</div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <form action={folderCreate} id="new-folder" className="card grid content-start gap-3 p-5">
          <h2 className="text-base font-medium">{hasFolders ? "New folder" : "Make your first folder"}</h2>
          <p className="-mt-1 text-sm leading-relaxed text-ink-2">One folder per course works well. You paste the Loom links on the next screen.</p>
          <label className="grid gap-1.5"><span className="label">Folder name</span>
            <input name="name" required maxLength={120} placeholder="Copywriting course" className="input" /></label>
          <label className="grid gap-1.5"><span className="label">A line about it (optional)</span>
            <input name="note" maxLength={600} className="input" /></label>
          <div><button className="btn-primary">Make folder</button></div>
        </form>

        <div className="card grid content-start gap-3 p-5">
          <h2 className="text-base font-medium">Password</h2>
          <p className="-mt-1 text-sm leading-relaxed text-ink-2">
            {access.hasPassword
              ? <>Set{access.passwordSetAt ? ` on ${fmtDay(access.passwordSetAt.slice(0, 10), { day: "numeric", month: "short", year: "numeric" })}` : ""}. Anyone with it can watch everything in here, and nothing else on the site. You get in without it because you are signed in.</>
              : <>No password yet, so only you can get in. Set one and send it with the link to whoever should watch.</>}
          </p>
          <form action={librarySetPassword} className="grid gap-3">
            <label className="grid gap-1.5"><span className="label">{access.hasPassword ? "New password" : "Password"} (at least {MIN_PASSWORD} characters)</span>
              <input name="password" type="text" required minLength={MIN_PASSWORD} maxLength={200} autoComplete="off" spellCheck={false} className="input font-mono" /></label>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button className="btn-ghost">{access.hasPassword ? "Change password" : "Save password"}</button>
              {access.hasPassword && <p className="min-w-0 flex-1 text-[13px] leading-5 text-ink-3">Changing it locks out everyone using the old one. It cannot be read back, so keep a copy.</p>}
            </div>
          </form>
          <div className="mt-1 flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-2">{address}</span>
            <CopyButton text={address} label="Copy link" small quiet />
          </div>
          {access.hasPassword && (
            <details>
              <summary className="cursor-pointer text-[13px] text-ink-3 transition-colors hover:text-ink">Close the library</summary>
              <form action={libraryClose} className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <p className="min-w-0 flex-1 text-[13px] leading-5 text-ink-3">Takes the password away. Nobody but you gets in until you set a new one. Nothing is deleted.</p>
                <button className="btn-danger btn-sm">Close it</button>
              </form>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
