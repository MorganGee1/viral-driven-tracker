"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/data";
import { flashQuery } from "@/lib/flash";
import { isProvider, providerName } from "@/lib/generate/models";
import { createClient } from "@/lib/supabase/server";

// What the owner does on the generator's "Spend and access" page: switch people on and off, set caps,
// make invite links, change the monthly limits. Nobody else can do any of it, team members included.
// Every write goes through the signed-in person's own database access, so the database is what decides
// they are allowed (owner only). The checks here only make the refusal polite.

const HOME = "/generate/team";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().slice(0, max);

/** Back to the page the form was on, keeping its period and search. Only ever the generator's team page. */
function back(fd: FormData) {
  const raw = String(fd.get("back") ?? "");
  if (!raw.startsWith(HOME)) return HOME;
  const [path, query = ""] = raw.split("?");
  if (path !== HOME) return HOME;
  const sp = new URLSearchParams(query);
  for (const k of ["ok", "error", "sig"]) sp.delete(k);
  const q = sp.toString();
  return q ? `${HOME}?${q}` : HOME;
}
const withFlash = (path: string, kind: "ok" | "error", message: string) => `${path}${path.includes("?") ? "&" : "?"}${flashQuery(kind, message)}`;
function fail(path: string, message: string): never {
  redirect(withFlash(path, "error", message));
}
function done(path: string, message: string): never {
  revalidatePath(HOME);
  redirect(withFlash(path, "ok", message));
}

async function requireOwner() {
  const me = await getMe();
  if (!me) redirect("/login?next=/generate/team");
  if (me.role !== "owner") redirect("/app");
  return me;
}

/** A dollar amount from a form. Empty means "use the default". Null means it was not a sensible number. */
function dollars(raw: string): number | "" | null {
  if (raw === "") return "";
  const n = Number(raw.replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 100000) return null;
  return Math.round(n * 100) / 100;
}

export async function genGrant(fd: FormData) {
  const me = await requireOwner();
  const to = back(fd);
  const id = str(fd, "user_id");
  if (!UUID.test(id)) fail(to, "Pick a person.");
  const cap = dollars(str(fd, "cap"));
  // Switching someone on always comes with a cap. Without one they would sit on the default, which is kept at
  // one cent so that nobody can spend by accident.
  if (cap === null || cap === "") fail(to, "Give them a monthly cap in dollars, like 50.");
  const supabase = await createClient();
  const { error } = await supabase.from("gen_access")
    .upsert({ user_id: id, enabled: true, cap_usd: cap, granted_by: me.id, granted_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) fail(to, "Could not switch that person on.");
  done(to, `Switched on with a cap of $${cap} a month.`);
}

export async function genSetEnabled(fd: FormData) {
  await requireOwner();
  const to = back(fd);
  const id = str(fd, "user_id");
  const enabled = str(fd, "enabled") === "1";
  if (!UUID.test(id)) fail(to, "Pick a person.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gen_access").update({ enabled }).eq("user_id", id).select("user_id");
  if (error || !data?.length) fail(to, "Could not change that person's access.");
  done(to, enabled ? "Switched back on." : "Paused. Clips already rendering will finish, nothing new can be sent.");
}

export async function genSetCap(fd: FormData) {
  await requireOwner();
  const to = back(fd);
  const id = str(fd, "user_id");
  if (!UUID.test(id)) fail(to, "Pick a person.");
  const cap = dollars(str(fd, "cap"));
  if (cap === null || cap === "") fail(to, "The cap has to be a dollar amount, like 50. To stop someone spending, pause them.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gen_access").update({ cap_usd: cap }).eq("user_id", id).select("user_id");
  if (error || !data?.length) fail(to, "Could not save that cap.");
  done(to, `Cap saved: $${cap} a month.`);
}

export async function genSaveSettings(fd: FormData) {
  const me = await requireOwner();
  const to = back(fd);
  const cap = dollars(str(fd, "default_cap"));
  const ceiling = dollars(str(fd, "ceiling"));
  const running = Math.floor(Number(str(fd, "max_running")));
  if (cap === null || cap === "" || ceiling === null || ceiling === "") fail(to, "Both limits need a dollar amount.");
  if (!(running >= 1 && running <= 20)) fail(to, "Clips at once has to be between 1 and 20.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gen_settings")
    .update({ default_cap_usd: cap, team_ceiling_usd: ceiling, max_running: running, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("id", true).select("id");
  if (error || !data?.length) fail(to, "Could not save the limits.");
  done(to, "Limits saved.");
}

export async function genCreateInvite(fd: FormData) {
  const me = await requireOwner();
  const to = back(fd);
  const name = str(fd, "name", 80) || "Generator invite";
  const cap = dollars(str(fd, "cap"));
  if (cap === null || cap === "") fail(to, "Give the link a monthly cap in dollars, like 50. Everyone who joins with it gets that cap.");
  const days = Number(str(fd, "expires_days"));
  const max = Number(str(fd, "max_uses"));
  const supabase = await createClient();
  const { error } = await supabase.from("gen_invites").insert({
    name, created_by: me.id, cap_usd: cap,
    expires_at: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null,
    max_uses: max > 0 ? Math.floor(max) : null,
  });
  if (error) fail(to, "Could not create the invite link.");
  done(to, "Invite link created. Copy it and send it.");
}

export async function genSetInviteActive(fd: FormData) {
  await requireOwner();
  const to = back(fd);
  const id = str(fd, "id");
  const active = str(fd, "active") === "1";
  if (!UUID.test(id)) fail(to, "Which invite link?");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gen_invites").update({ active }).eq("id", id).select("id");
  if (error || !data?.length) fail(to, "Could not change that invite link.");
  done(to, active ? "Invite link switched on." : "Invite link switched off. Nobody new can get in with it.");
}

/** Which provider new clips are sent to. Clips already rendering finish at the provider they started on. */
export async function genSetProvider(fd: FormData) {
  const me = await requireOwner();
  const to = back(fd);
  const provider = str(fd, "provider", 20);
  if (!isProvider(provider)) fail(to, "Pick a provider.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gen_settings")
    .update({ provider, updated_by: me.id, updated_at: new Date().toISOString() })
    .eq("id", true).select("id");
  if (error || !data?.length) fail(to, "Could not switch. If this is the first time, run supabase/2026-12-07-provider.sql in Supabase first.");
  done(to, `New clips now go through ${providerName(provider)}.`);
}
