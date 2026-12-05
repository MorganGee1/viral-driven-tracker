import type { SupabaseClient } from "@supabase/supabase-js";
import type { RefView } from "@/lib/generate/types";

// Runs in the browser. Turns whatever picture a creator picks into something every model accepts, then stores it.
//
// Why shrink before uploading: the models take reference pictures up to a couple of thousand pixels and get
// nothing from more. A character sheet straight out of an image model is often 5 to 10 MB. Shrunk to 2048px
// and saved as a JPEG it is under 1 MB, uploads in a second, has no transparency (which one of the models
// refuses), and is always a format all of them take. The creator never sees a "wrong file type" error.

const MAX_SIDE = 2048;
const THUMB_SIDE = 320;
const MAX_INPUT_BYTES = 40 * 1024 * 1024;

type Prepared = { full: Blob; thumb: Blob; width: number; height: number; hash: string };

function toJpeg(source: CanvasImageSource, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("This browser cannot prepare pictures."));
  // white behind anything see-through, so a cut-out PNG does not come out with a black background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("That picture could not be prepared."))), "image/jpeg", quality));
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close() };
    } catch { /* fall through to the <img> route, which reads a few formats createImageBitmap does not */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("unreadable"));
      img.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(`"${file.name}" is not a picture this browser can open. Save it as a JPG or PNG and add it again.`);
  }
}

async function prepare(file: File): Promise<Prepared> {
  if (file.size > MAX_INPUT_BYTES) throw new Error(`"${file.name}" is over 40 MB. Export a smaller copy and add that.`);
  const { source, width, height, done } = await decode(file);
  try {
    if (!width || !height) throw new Error(`"${file.name}" is empty.`);
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const full = await toJpeg(source, w, h, 0.9);
    const t = Math.min(1, THUMB_SIDE / Math.max(w, h));
    const thumb = await toJpeg(source, Math.max(1, Math.round(w * t)), Math.max(1, Math.round(h * t)), 0.78);
    const digest = await crypto.subtle.digest("SHA-256", await full.arrayBuffer());
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
    return { full, thumb, width: w, height: h, hash };
  } finally {
    done();
  }
}

const alreadyThere = (e: { message?: string; statusCode?: string | number } | null) =>
  !!e && (String(e.statusCode) === "409" || /exist|duplicate/i.test(e.message ?? ""));

/**
 * Adds a picture to the signed-in creator's library and returns it ready to attach.
 * The file is named after its own contents, so adding the same picture twice stores it once.
 * Access is decided by the database and the storage rules, not here: a creator who has not been switched on
 * is refused at the upload.
 */
export async function addToLibrary(supabase: SupabaseClient, userId: string, file: File): Promise<RefView> {
  const p = await prepare(file);
  const path = `${userId}/${p.hash}.jpg`;
  const thumbPath = `${userId}/${p.hash}_t.jpg`;
  const store = supabase.storage.from("gen-refs");
  const [a, b] = await Promise.all([
    store.upload(path, p.full, { contentType: "image/jpeg", upsert: false }),
    store.upload(thumbPath, p.thumb, { contentType: "image/jpeg", upsert: false }),
  ]);
  for (const r of [a, b]) {
    if (r.error && !alreadyThere(r.error as { message?: string; statusCode?: string })) {
      throw new Error(`"${file.name}" did not upload. Check your connection and try again.`);
    }
  }
  const name = file.name.replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, 80);
  const url = URL.createObjectURL(p.thumb);
  const { data, error } = await supabase.from("gen_refs")
    .insert({ owner_id: userId, path, thumb_path: thumbPath, name, bytes: p.full.size, width: p.width, height: p.height })
    .select("id, name, width, height").single();
  if (data && !error) return { id: data.id, name: data.name, width: data.width, height: data.height, url };
  // same picture added before (maybe archived since): hand back the one already in the library
  if (error?.code === "23505") {
    const { data: old } = await supabase.from("gen_refs").select("id, name, width, height, archived_at").eq("path", path).maybeSingle();
    if (old) {
      if (old.archived_at) await supabase.from("gen_refs").update({ archived_at: null }).eq("id", old.id);
      return { id: old.id, name: old.name, width: old.width, height: old.height, url };
    }
  }
  throw new Error(`"${file.name}" uploaded but could not be saved to your library. Try again.`);
}

/** Takes a picture out of the library. Clips already made with it keep it. */
export async function archiveFromLibrary(supabase: SupabaseClient, id: string): Promise<boolean> {
  const { error } = await supabase.from("gen_refs").update({ archived_at: new Date().toISOString() }).eq("id", id);
  return !error;
}
