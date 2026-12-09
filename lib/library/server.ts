import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cache } from "react";
import { getMe, type Profile } from "@/lib/data";
import { PASS_COOKIE, passGood } from "@/lib/library/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseConfigured } from "@/lib/supabase/server";

/**
 * Reading the library. Server only.
 *
 * Two kinds of people open it. The owner is signed in with Discord and runs it. Everyone else typed the
 * library password and is not signed in to anything, so the database has no rule that lets them read a row.
 * That is why every read here goes through the server's own database access, and why every read first asks
 * `libraryAccess()` whether this visitor is allowed in. A page that forgets to check still shows nothing.
 */

export type FolderRow = { id: string; name: string; note: string; position: number; created_at: string };
/** A folder with the ids of the videos in it, which is what a progress bar needs. */
export type Folder = FolderRow & { ids: string[] };
export type Video = {
  id: string; folder_id: string; title: string; url: string; thumb_url: string | null;
  seconds: number | null; note: string; position: number; created_at: string;
};
export type Hit = Video & { folder_name: string };

export type Settings = { password_hash: string | null; password_set_at: string | null; session_key: string };

export type Access = {
  /** False until supabase/2026-12-09-library.sql has been run and the server key is set. */
  installed: boolean;
  /** Signed in as the owner: gets in without the password and can change everything. */
  owner: boolean;
  /** May see the library: the owner, or a browser holding a good pass. */
  ok: boolean;
  /** A password has been set, so people other than the owner can get in. */
  hasPassword: boolean;
  passwordSetAt: string | null;
  me: Profile | null;
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO_COLS = "id, folder_id, title, url, thumb_url, seconds, note, position, created_at";

function admin(): SupabaseClient | null {
  try { return createAdminClient(); } catch { return null; }
}

/** The library's one settings row. Null when the library's tables are not there yet. Never sent to a browser. */
export const loadSettings = cache(async (): Promise<Settings | null> => {
  const db = admin();
  if (!db) return null;
  const { data, error } = await db.from("library_settings").select("password_hash, password_set_at, session_key").eq("id", true).maybeSingle();
  if (error || !data) return null;
  return data as Settings;
});

export const libraryAccess = cache(async (): Promise<Access> => {
  const none: Access = { installed: false, owner: false, ok: false, hasPassword: false, passwordSetAt: null, me: null };
  if (!supabaseConfigured()) return none;
  const [me, settings] = await Promise.all([getMe().catch(() => null), loadSettings()]);
  const owner = me?.role === "owner";
  if (!settings) return { ...none, owner, me };
  const hasPassword = !!settings.password_hash;
  const pass = (await cookies()).get(PASS_COOKIE)?.value;
  const ok = owner || (hasPassword && passGood(pass, settings.session_key));
  return { installed: true, owner, ok, hasPassword, passwordSetAt: settings.password_set_at, me };
});

/** The database, for a visitor who is allowed in. Throws for anyone else, so a read can never leak. */
async function open(): Promise<SupabaseClient> {
  const access = await libraryAccess();
  const db = access.ok ? admin() : null;
  if (!db) throw new Error("The library is locked.");
  return db;
}

export async function listFolders(): Promise<Folder[]> {
  const db = await open();
  const { data, error } = await db.from("library_folders")
    .select("id, name, note, position, created_at").order("position").order("created_at").limit(500);
  if (error) throw new Error(error.message);
  // which videos sit in which folder. The database hands back 1,000 rows a time, so keep asking.
  const ids = new Map<string, string[]>();
  for (let from = 0; from < 50000; from += 1000) {
    const page = await db.from("library_videos").select("id, folder_id").order("id").range(from, from + 999);
    if (page.error) throw new Error(page.error.message);
    for (const v of (page.data ?? []) as { id: string; folder_id: string }[]) {
      const list = ids.get(v.folder_id);
      if (list) list.push(v.id); else ids.set(v.folder_id, [v.id]);
    }
    if (!page.data || page.data.length < 1000) break;
  }
  return ((data ?? []) as FolderRow[]).map((f) => ({ ...f, ids: ids.get(f.id) ?? [] }));
}

export async function getFolder(id: string): Promise<FolderRow | null> {
  if (!UUID.test(id)) return null;
  const db = await open();
  const { data } = await db.from("library_folders").select("id, name, note, position, created_at").eq("id", id).maybeSingle();
  return (data as FolderRow | null) ?? null;
}

/** Every folder's name, for the "move to another folder" list. */
export async function listFolderNames(): Promise<{ id: string; name: string }[]> {
  const db = await open();
  const { data } = await db.from("library_folders").select("id, name").order("position").order("created_at").limit(500);
  return (data ?? []) as { id: string; name: string }[];
}

export async function listVideos(folderId: string): Promise<Video[]> {
  if (!UUID.test(folderId)) return [];
  const db = await open();
  const { data, error } = await db.from("library_videos").select(VIDEO_COLS)
    .eq("folder_id", folderId).order("position").order("created_at").order("id").limit(1000);
  if (error) throw new Error(error.message);
  return (data ?? []) as Video[];
}

export async function getVideo(id: string): Promise<Video | null> {
  if (!UUID.test(id)) return null;
  const db = await open();
  const { data } = await db.from("library_videos").select(VIDEO_COLS).eq("id", id).maybeSingle();
  return (data as Video | null) ?? null;
}

/** Videos whose title has the words in it, across every folder. */
export async function searchVideos(q: string): Promise<Hit[]> {
  const words = q.trim().slice(0, 80);
  if (words.length < 2) return [];
  const db = await open();
  // % and _ mean "anything" in a search pattern: a typed one must be read as the character itself
  const pattern = `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { data, error } = await db.from("library_videos").select(`${VIDEO_COLS}, library_folders(name)`)
    .ilike("title", pattern).order("title").limit(60);
  if (error) throw new Error(error.message);
  type Row = Video & { library_folders: { name: string } | { name: string }[] | null };
  return ((data ?? []) as unknown as Row[]).map(({ library_folders, ...v }) => ({
    ...v, folder_name: (Array.isArray(library_folders) ? library_folders[0]?.name : library_folders?.name) ?? "",
  }));
}
