"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/data";
import { flashQuery } from "@/lib/flash";
import { MAX_PASSWORD, MIN_PASSWORD, PASS_COOKIE, PASS_DAYS, checkPassword, hashPassword, makePass, newSessionKey, scrambleIp } from "@/lib/library/gate";
import { byTitle, parseBulk, parseLink, type Parsed } from "@/lib/library/links";
import { fetchMeta, fetchMetaMany } from "@/lib/library/meta";
import { UUID, loadSettings } from "@/lib/library/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Everything that changes the library.
//
// Getting in (the password) is open to anyone, because the people typing it are not signed in. Every other
// action is the owner's alone. Folders and videos are written through the owner's own signed-in database
// access, so the database is what decides they are the owner. The checks here only make the refusal polite.
// The password row has no database rule for anyone, so it is written by the server after the owner check.

const HOME = "/library";
const MAX_BULK = 200;
const WRONG_TRIES = 8;          // per visitor
const WRONG_TRIES_ALL = 80;     // from everyone together
const TRY_WINDOW_MIN = 15;

const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);

/** Where to go after an action. Only ever a page of the library, with any old message taken off. */
function back(fd: FormData, key = "back"): string {
  const raw = String(fd.get(key) ?? "");
  if (!/^\/library(?:\/[A-Za-z0-9/-]*)?(?:\?[^#]*)?$/.test(raw) || raw.includes("//")) return HOME;
  const [path, query = ""] = raw.split("?");
  const sp = new URLSearchParams(query);
  for (const k of ["ok", "error", "sig"]) sp.delete(k);
  const q = sp.toString();
  return q ? `${path}?${q}` : path;
}
const withFlash = (path: string, kind: "ok" | "error", message: string) => `${path}${path.includes("?") ? "&" : "?"}${flashQuery(kind, message)}`;
function fail(path: string, message: string): never {
  redirect(withFlash(path, "error", message));
}
function done(path: string, message: string): never {
  revalidatePath(HOME, "layout");
  redirect(withFlash(path, "ok", message));
}

async function requireOwner() {
  const me = await getMe();
  if (!me) redirect("/login?next=/library");
  if (me.role !== "owner") redirect(HOME);
  return me;
}

// =====================================================================
// Getting in and out
// =====================================================================

export async function libraryUnlock(fd: FormData) {
  const to = back(fd, "next");
  const password = String(fd.get("password") ?? "").trim();
  const settings = await loadSettings();
  if (!settings) fail(to, "The library is not set up yet.");
  if (!settings.password_hash) fail(to, "The library is not open yet.");
  if (!password) fail(to, "Type the password.");

  const h = await headers();
  const ip = h.get("x-real-ip") ?? (h.get("x-forwarded-for") ?? "").split(",")[0].trim() ?? "";
  const ipHash = scrambleIp(settings.session_key, ip || "unknown");
  const admin = createAdminClient();
  const since = new Date(Date.now() - TRY_WINDOW_MIN * 60000).toISOString();
  const [mine, all] = await Promise.all([
    admin.from("library_attempts").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since),
    admin.from("library_attempts").select("id", { count: "exact", head: true }).gte("created_at", since),
  ]);
  if ((mine.count ?? 0) >= WRONG_TRIES || (all.count ?? 0) >= WRONG_TRIES_ALL) {
    fail(to, `Too many wrong tries. Wait ${TRY_WINDOW_MIN} minutes and try again.`);
  }

  if (!checkPassword(password, settings.password_hash)) {
    await admin.from("library_attempts").insert({ ip_hash: ipHash });
    // old tries are of no use to anyone: clear them out as we go
    await admin.from("library_attempts").delete().lt("created_at", new Date(Date.now() - 86400000).toISOString());
    fail(to, "That is not the password.");
  }

  (await cookies()).set(PASS_COOKIE, makePass(settings.session_key), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: HOME, maxAge: PASS_DAYS * 86400,
  });
  redirect(to);
}

/** Locks this browser again. The owner stays in, because they are signed in. */
export async function libraryLock() {
  (await cookies()).set(PASS_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: HOME, maxAge: 0 });
  redirect(HOME);
}

// =====================================================================
// The password (owner)
// =====================================================================

export async function librarySetPassword(fd: FormData) {
  const me = await requireOwner();
  const password = String(fd.get("password") ?? "").trim();
  if (password.length < MIN_PASSWORD) fail(HOME, `The password needs at least ${MIN_PASSWORD} characters.`);
  if (password.length > MAX_PASSWORD) fail(HOME, "That password is too long.");
  const now = new Date().toISOString();
  const { data, error } = await createAdminClient().from("library_settings")
    .update({ password_hash: hashPassword(password), password_set_at: now, session_key: newSessionKey(), updated_by: me.id, updated_at: now })
    .eq("id", true).select("id");
  if (error || !data?.length) fail(HOME, "Could not save the password.");
  done(HOME, "Password saved. Anyone who was already in has to type the new one.");
}

/** Takes the password away: nobody but the owner gets in until a new one is set. */
export async function libraryClose() {
  const me = await requireOwner();
  const now = new Date().toISOString();
  const { data, error } = await createAdminClient().from("library_settings")
    .update({ password_hash: null, password_set_at: null, session_key: newSessionKey(), updated_by: me.id, updated_at: now })
    .eq("id", true).select("id");
  if (error || !data?.length) fail(HOME, "Could not close the library.");
  done(HOME, "The library is closed. Only you can open it until you set a new password.");
}

// =====================================================================
// Folders (owner)
// =====================================================================

type Db = Awaited<ReturnType<typeof createClient>>;

/** One more than the highest place in use, so a new thing lands at the end. */
async function nextPlace(db: Db, table: "library_folders" | "library_videos", folderId?: string): Promise<number> {
  let q = db.from(table).select("position").order("position", { ascending: false }).limit(1);
  if (folderId) q = q.eq("folder_id", folderId);
  const { data } = await q;
  return Number((data?.[0] as { position?: number } | undefined)?.position ?? 0) + 1;
}

export async function folderCreate(fd: FormData) {
  const me = await requireOwner();
  const name = str(fd, "name", 120);
  if (!name) fail(HOME, "Give the folder a name.");
  const db = await createClient();
  const { data, error } = await db.from("library_folders")
    .insert({ name, note: str(fd, "note", 600), position: await nextPlace(db, "library_folders"), created_by: me.id })
    .select("id").single();
  if (error || !data) fail(HOME, "Could not make the folder.");
  done(`${HOME}/f/${data.id}`, "Folder made. Paste your Loom links below.");
}

export async function folderUpdate(fd: FormData) {
  await requireOwner();
  const id = str(fd, "id");
  const to = UUID.test(id) ? `${HOME}/f/${id}` : HOME;
  const name = str(fd, "name", 120);
  if (!UUID.test(id)) fail(HOME, "Which folder?");
  if (!name) fail(to, "The folder needs a name.");
  const db = await createClient();
  const { data, error } = await db.from("library_folders").update({ name, note: str(fd, "note", 600) }).eq("id", id).select("id");
  if (error || !data?.length) fail(to, "Could not save the folder.");
  done(to, "Folder saved.");
}

export async function folderDelete(fd: FormData) {
  await requireOwner();
  const id = str(fd, "id");
  if (!UUID.test(id)) fail(HOME, "Which folder?");
  if (str(fd, "sure") !== "yes") fail(`${HOME}/f/${id}`, "Tick the box to confirm, then delete.");
  const db = await createClient();
  const { data, error } = await db.from("library_folders").delete().eq("id", id).select("name");
  if (error || !data?.length) fail(`${HOME}/f/${id}`, "Could not delete the folder.");
  done(HOME, `Deleted "${(data[0] as { name: string }).name}". The films themselves are still on Loom.`);
}

/** Swaps one id with its neighbour (or sends it to an end) in an ordered list. Null when nothing would move. */
function shifted(ids: string[], id: string, dir: string): string[] | null {
  const at = ids.indexOf(id);
  if (at < 0) return null;
  const to = dir === "up" ? at - 1 : dir === "down" ? at + 1 : dir === "top" ? 0 : dir === "bottom" ? ids.length - 1 : -1;
  if (to < 0 || to >= ids.length || to === at) return null;
  const out = [...ids];
  out.splice(at, 1);
  out.splice(to, 0, id);
  return out;
}

export async function folderMove(fd: FormData) {
  await requireOwner();
  const id = str(fd, "id");
  if (!UUID.test(id)) fail(HOME, "Which folder?");
  const db = await createClient();
  const { data } = await db.from("library_folders").select("id").order("position").order("created_at").limit(500);
  const order = shifted((data ?? []).map((r) => r.id as string), id, str(fd, "dir"));
  if (!order) redirect(HOME);
  const { error } = await db.rpc("library_order_folders", { p_ids: order });
  if (error) fail(HOME, "Could not move the folder.");
  revalidatePath(HOME, "layout");
  redirect(HOME);
}

// =====================================================================
// Videos (owner)
// =====================================================================

async function folderUrls(db: Db, folderId: string): Promise<Set<string>> {
  const { data } = await db.from("library_videos").select("url").eq("folder_id", folderId).limit(1000);
  return new Set((data ?? []).map((r) => r.url as string));
}

/**
 * Adds whatever was pasted: one link or a whole list, one per line, each with or without a title in front.
 * Titles that were left off, the still picture and the running time are asked from the host.
 */
export async function videoAddMany(fd: FormData) {
  const me = await requireOwner();
  const folderId = str(fd, "folder_id");
  if (!UUID.test(folderId)) fail(HOME, "Which folder?");
  const to = `${HOME}/f/${folderId}`;
  const { rows, skipped } = parseBulk(String(fd.get("text") ?? "").slice(0, 200000));
  if (!rows.length) fail(to, "No links found. Paste one link per line.");
  if (rows.length > MAX_BULK) fail(to, `That is ${rows.length} links. Paste up to ${MAX_BULK} at a time.`);

  const db = await createClient();
  const have = await folderUrls(db, folderId);
  const fresh: { title: string; link: Parsed }[] = [];
  let doubles = 0;
  for (const r of rows) {
    if (have.has(r.link.url)) { doubles++; continue; }
    have.add(r.link.url);
    fresh.push({ title: r.title, link: r.link });
  }
  if (!fresh.length) fail(to, "Every one of those is already in this folder.");

  const metas = await fetchMetaMany(fresh.map((f) => f.link));
  let place = await nextPlace(db, "library_videos", folderId);
  const { error } = await db.from("library_videos").insert(fresh.map((f, i) => ({
    folder_id: folderId, title: f.title || metas[i].title || `Video ${place}`, url: f.link.url,
    thumb_url: metas[i].thumb, seconds: metas[i].seconds, note: "", position: place++, created_by: me.id,
  })));
  if (error) fail(to, "Could not add those videos.");

  const parts = [`Added ${fresh.length} ${fresh.length === 1 ? "video" : "videos"}.`];
  if (doubles) parts.push(`${doubles} already here, left alone.`);
  if (skipped.length) parts.push(`No link on ${skipped.length === 1 ? "line" : "lines"} ${skipped.slice(0, 12).join(", ")}${skipped.length > 12 ? " and more" : ""}.`);
  done(to, parts.join(" "));
}

export async function videoUpdate(fd: FormData) {
  await requireOwner();
  const id = str(fd, "id");
  const to = back(fd);
  if (!UUID.test(id)) fail(to, "Which video?");
  const title = str(fd, "title", 200);
  if (!title) fail(to, "The video needs a title.");
  const link = parseLink(str(fd, "link", 2000));
  if (!link) fail(to, "That does not look like a link.");
  const db = await createClient();
  const { data: now } = await db.from("library_videos").select("url, folder_id").eq("id", id).maybeSingle();
  if (!now) fail(to, "That video is gone.");
  const change: Record<string, unknown> = { title, note: str(fd, "note", 4000) };
  if (link.url !== now.url) {
    const meta = await fetchMeta(link);
    Object.assign(change, { url: link.url, thumb_url: meta.thumb, seconds: meta.seconds });
  }
  const folderId = str(fd, "folder_id");
  if (UUID.test(folderId) && folderId !== now.folder_id) {
    Object.assign(change, { folder_id: folderId, position: await nextPlace(db, "library_videos", folderId) });
  }
  const { data, error } = await db.from("library_videos").update(change).eq("id", id).select("id");
  if (error || !data?.length) fail(to, "Could not save the video.");
  done(to, change.folder_id ? "Saved and moved to the other folder." : "Saved.");
}

export async function videoDelete(fd: FormData) {
  await requireOwner();
  const id = str(fd, "id");
  if (!UUID.test(id)) fail(HOME, "Which video?");
  const db = await createClient();
  const { data, error } = await db.from("library_videos").delete().eq("id", id).select("title, folder_id");
  if (error || !data?.length) fail(back(fd), "Could not remove the video.");
  const gone = data[0] as { title: string; folder_id: string };
  done(`${HOME}/f/${gone.folder_id}`, `Removed "${gone.title}" from the library. The film is still on its host.`);
}

export async function videoMove(fd: FormData) {
  await requireOwner();
  const id = str(fd, "id");
  const folderId = str(fd, "folder_id");
  if (!UUID.test(id) || !UUID.test(folderId)) fail(HOME, "Which video?");
  const to = `${HOME}/f/${folderId}`;
  const db = await createClient();
  const { data } = await db.from("library_videos").select("id").eq("folder_id", folderId).order("position").order("created_at").order("id").limit(1000);
  const order = shifted((data ?? []).map((r) => r.id as string), id, str(fd, "dir"));
  if (!order) redirect(to);
  const { error } = await db.rpc("library_order_videos", { p_folder: folderId, p_ids: order });
  if (error) fail(to, "Could not move the video.");
  revalidatePath(HOME, "layout");
  redirect(`${to}#v-${id}`);
}

/** Puts a folder's videos in title order, numbers read as numbers ("Module 2" before "Module 10"). */
export async function folderSort(fd: FormData) {
  await requireOwner();
  const folderId = str(fd, "folder_id");
  if (!UUID.test(folderId)) fail(HOME, "Which folder?");
  const to = `${HOME}/f/${folderId}`;
  const db = await createClient();
  const { data } = await db.from("library_videos").select("id, title").eq("folder_id", folderId).limit(1000);
  const rows = (data ?? []) as { id: string; title: string }[];
  if (rows.length < 2) redirect(to);
  const { error } = await db.rpc("library_order_videos", { p_folder: folderId, p_ids: byTitle(rows).map((r) => r.id) });
  if (error) fail(to, "Could not sort the folder.");
  done(to, "Sorted by title.");
}
