# Viral Driven Tracker

Creators make their own Amazon tracking links. The team sees revenue per brand, product, creator, account and placement.
Built from the "In-House Tracking Software" doc (Basic tab). Operated by Viral Driven Marketing Agency - FZCO.

- Public site (what Amazon's reviewer sees): `/`, `/services`, `/about`, `/contact`, `/privacy`, `/terms`
- App (Discord sign-in only): `/app`
- Invite links: `/join/<code>`
- Generator (invite only, same Discord sign-in): `/generate`. See "Generator" below.
- Library (the owner's videos, opened with a password): `/library`. See "Library" below.

Stack: Next.js 15, Supabase (Postgres + Discord sign-in), Tailwind 4, Vercel.

## How it works

| Who | What they do |
| --- | --- |
| Owner | The first person to sign in. Sees everything, adds team members (team invite link or the Team page). |
| Team | Sees everything. Adds brands, products and Amazon pages. Creates invite links. Exports sales. |
| Creator | Joins a brand through its invite link, signs in with Discord, picks the products they want to promote, makes links, sees only their own links and numbers. |

1. Team adds a brand, then its products, each with its Amazon page.
2. Team makes one invite link on the brand's Creators tab and sends it out.
3. Creator opens it, signs in with Discord, and is in the brand. They land on the brand's products.
4. Creator presses **Promote this** on each product they want. Nobody approves it. More can be added any time.
5. Creator makes one link per account and placement (Bio, ManyChat, Post description, Story, Other).
6. Creator copies the plain Amazon address (tracking tag on the end, no redirect) and posts it.
7. Sales come in per link. Team sees them by brand, product, creator, account, placement and link.

Home is a dashboard for everyone. Nobody is dropped straight into a product: a creator sees their sales and their brands, and a new creator sees two steps (pick a product, get your links).

**Upgrading a database made before 6 December 2026:** run `supabase/2026-12-06-brand-membership.sql` once (Supabase > SQL Editor > paste > Run), or all of `supabase/schema.sql` again. The site runs on a database that has not had it yet: creators keep the products they already joined, old invite links keep working and the team sees the same numbers. Only brand invite links and picking more products wait for it, and the brand's Creators tab says so. It adds tables and rules and changes nothing that is already there, so the order (deploy first or SQL first) does not matter.

A product added to a brand is open to every creator already in that brand. Invite links made before brands had their own link (one per product) still work: they let the creator into the brand and add that one product for them.

Links are never deleted, only archived, so an old link in a bio keeps counting and past sales stay in the reports.

## Setup (about 15 minutes)

### 1. Supabase
1. supabase.com > New project > name `viral-driven-tracker`.
2. SQL Editor > New query > paste all of `supabase/schema.sql` > Run.
   It is safe to run again, and it upgrades a database made with the 9 Nov version without losing anything.
3. Project Settings > API keys: copy the **Project URL** and the **publishable** key (older projects call it the anon public key). Both are safe to expose. The secret key is only needed later, for the Amazon Ads API.

### 2. Discord sign-in
1. discord.com/developers/applications > New Application > `Viral Driven Tracker`.
2. OAuth2 > copy the **Client ID**, Reset Secret > copy the **Client Secret**.
3. Supabase > Authentication > Providers > Discord > enable, paste both. Copy the **Callback URL** it shows.
4. Discord > OAuth2 > Redirects > add that callback > Save.
5. Supabase > Authentication > URL Configuration:
   - Site URL: `https://app.viraldrivenmedia.com`
   - Redirect URLs: `https://app.viraldrivenmedia.com/**`, `https://*.vercel.app/**`, `http://localhost:3000/**`

### 3. Vercel
1. vercel.com/new > import `MorganGee1/viral-driven-tracker`.
2. Environment variables (see `.env.example`):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the publishable key)
   - `NEXT_PUBLIC_SITE_URL` = `https://app.viraldrivenmedia.com`
3. Deploy, then Settings > Domains > add `app.viraldrivenmedia.com`.

The public site loads with no environment variables at all, so the Amazon submission never depends on Supabase being up.

### 4. Sign in first
**The first person to sign in with Discord becomes the owner.** Do that yourself straight after deploying, before sharing any link.
(If someone beat you to it: Supabase > SQL Editor > `update public.profiles set role = 'owner' where discord_username = 'your_discord_name';`)

### 5. Add a brand, a product and an invite link
Home > Add a brand. The brand's Overview then lists the three things left: connect Amazon Ads (Settings), add a product (Products), invite creators (Creators > Invite creators > copy the link).

## Where the numbers come from

Numbers are Amazon Attribution numbers: clicks, detail page views, add to carts, purchases, units, total sales (brand halo included) and Brand Referral Bonus (team only). Days are Los Angeles days. Amazon restates recent days for up to 31 days, so every pull covers the last 31 days and each page shows a "data through" date.

**Until the Amazon Ads API is approved (report upload):**
1. A new link shows "not tracked yet". In Amazon Ads > Measurement and reporting > Amazon Attribution, make an ad group named with the link's ID (shown on the link in Tracking links), and paste the tagged address Amazon gives you into "Rename, tag or archive" on that link.
2. Download the Attribution report by day, split by ad group, for the last 31 days. Product > Import report > upload. Uploading the same days again replaces them.

**Once the Amazon Ads API is approved:** see "Amazon Ads API" below. Links get tagged the moment they are made and numbers sync every night.

## Who can see what (enforced in the database, not just the screens)

- Creators: their own profile, links and numbers, the brands they were invited into, and the names of those brands' live products (so they can pick more). Not other creators, not brand totals, not invite links, not Brand Referral Bonus.
- A creator gets into a brand only through an invite link, and can only pick a live product of a brand they are in. They cannot add themselves to a brand or a product any other way.
- A creator can rename, annotate or archive their own link. They cannot change its account, placement, Amazon page or tag.
- Team: everything, except team invite links and role changes, which are owner only.
- Nobody can delete a link.
- Signed-out visitors see nothing, with two exceptions: the invite page (what the invite is for) and the client connect page (the brand's name and country).

`supabase/schema.sql` section 6 holds these rules.

## Amazon Ads API (switch on after Amazon approves access)

The code for this is in the repo and has been run end to end against a local stand-in for Amazon.
**It has never run against Amazon itself**, because API access had not been approved when it was written.
Expect a short fix-up the first time it meets real data (most likely the field names in report rows). `lib/amazon.ts` is the only file that talks to Amazon.

What it does once switched on:
- Brand page > Amazon connection > **Connect Amazon Ads**. The account owner signs in with Login with Amazon and approves access. One connection covers every product of the brand, which is why it sits on the brand page and not in a product's Settings.
- The tracker finds the brand's Amazon Attribution advertiser (asks you to pick if the login sees several), fetches the tag template, and tags every link that was waiting.
- Every new link is tagged the moment a creator makes it. Each link is its own ad group in Amazon, so sales and Brand Referral Bonus come back per link.
- Every night (and on **Sync now**) it pulls the last 31 days and replaces those days.

It calls only these: `GET /v2/profiles`, `GET /attribution/advertisers`, `GET /attribution/publishers`, `GET /attribution/tags/nonMacroTemplateTag`, `POST /attribution/report`.

To switch it on:
1. In the Login with Amazon security profile, add the allowed return URL `https://app.viraldrivenmedia.com/api/amazon/callback`.
2. Add these in Vercel > Environment variables, then redeploy:
   - `AMAZON_CLIENT_ID`, `AMAZON_CLIENT_SECRET` (from the Login with Amazon security profile)
   - `AMAZON_TOKEN_KEY` (any long random string; it encrypts the stored Amazon token, so never change it once brands are connected)
   - `SUPABASE_SERVICE_ROLE_KEY` (Supabase > Project Settings > API)
   - `CRON_SECRET` (any long random string; lets Vercel run the nightly sync)
3. Run `supabase/schema.sql` again if you have not since this was added.

Until those keys exist, the Connect button does not show and everything works on report uploads.

### Client connect link (the client holds the Amazon login)

When someone outside the team holds a brand's Amazon Ads login, send them a link instead of adding them to the tracker.

1. Brand page > Amazon connection > **Make a connect link** > Copy.
2. Send it to whoever holds that brand's Amazon login. They open it, press **Continue with Amazon**, sign in and approve.
3. The brand is now connected. If their login sees more than one Amazon Attribution advertiser, the brand page asks you to pick.

What the client sees: one page with the brand's name and country and what the tracker does with the access. No Discord, no tracker account, nothing of the app.

Rules:

- A link works once, lasts 14 days, and can be switched off. Making a new link switches the old one off.
- Only the team can make, see or switch off links (enforced in the database). Creators cannot.
- The public page and the Amazon routes look the link up on the server by its code. The link is the only permission, and the brand always comes from the link, never from the browser.
- If a try through the link fails, the client gets a plain message and the real reason shows on the brand page under the link.
- Needs `supabase/schema.sql` run again (it adds the `amazon_connect_links` table).

One thing to know before sending it to a client: Amazon's approval screen shows the name of the Login with Amazon app the brand connects through. Client brands go through the partner app (next section), which is the one Amazon approved for connecting other companies' accounts.

### Two Amazon apps: own brand and clients

The site can hold the keys of two Login with Amazon apps at once. Every brand connects through exactly one of them.

| App | Keys in Vercel | Who connects through it |
| --- | --- | --- |
| Own-brand app (`direct`) | `AMAZON_CLIENT_ID`, `AMAZON_CLIENT_SECRET` | MyCompanion. The app Amazon approved for the company's own brand. |
| Partner app (`partner`) | `AMAZON_PARTNER_CLIENT_ID`, `AMAZON_PARTNER_CLIENT_SECRET` | Every other brand, and every brand added from now on. The app Amazon approved for client accounts. |

- `brands.amazon_app` says which app a brand connects through. New brands get `partner`. The Amazon connection box on the brand page shows which one it is.
- `amazon_connections.app` records which app a stored connection came from. Syncs always use that app's keys, because Amazon only takes a token back from the app it was given to.
- There is no fallback between the two. If a brand's app has no keys on the site, its Connect button and connect link do not show, and the brand page names the keys that are missing.
- Both apps need the allowed return URL `https://app.viraldrivenmedia.com/api/amazon/callback` in their Login with Amazon security profile.
- To move a brand to the other app: `update public.brands set amazon_app = 'direct' where name = '...';` (or `'partner'`), then press Reconnect on the brand page. The old connection keeps syncing until then.

## Deep links (LinkTwin)

Optional. A deep link opens the Amazon app on a phone, where the shopper is already signed in, instead of the browser inside Instagram or TikTok.

1. In Vercel > Environment variables add `LINKTWIN_API_KEY` (LinkTwin dashboard > API), then redeploy. `LINKTWIN_DOMAIN` is optional, for a branded domain already added in LinkTwin.
2. In the tracker open a product > Settings > Deep links > Switch deep links on.

What happens after that:

- Every tracked, live link of that product gets a LinkTwin link pointing at its full tagged Amazon address. Creators copy that one. The plain Amazon link stays on the card as a fallback.
- **TikTok links are left out.** A deep link cannot be used on TikTok, so a new link made for TikTok never gets one: the creator is shown the plain Amazon link only, with a line saying it is the one to post. A TikTok link that was given a deep link before this rule keeps it and shows it exactly as before, so nothing already posted changes. The list of platforms is `NO_DEEP_LINK` in `lib/util.ts`.
- A link gets its deep link the moment its Amazon tag is attached. If the tag or the Amazon page address changes later, the same deep link is moved, so links already posted keep working.
- If LinkTwin does not answer, the link is still made with the plain address, and Settings shows a button to make the missing deep links.
- Only the team and the server can write a deep link. Creators cannot change their own.
- Links that come out tagged the moment a creator makes them (once a brand has a tag template) get their deep link instantly only if `SUPABASE_SERVICE_ROLE_KEY` is set. Without it they wait for the next team action or the nightly job.
- Switching deep links off sends creators back to the plain Amazon link. Deep links already posted keep working.

## Generator

Creators make video clips on the team's kie.ai account, at `/generate`. Same Discord sign-in as the tracker.
Nobody can generate, or even see the generator, until the owner switches them on. Every clip is priced before it is sent, and the owner sees what each person has spent.

The screen is laid out the way the tools creators already know are: on the left the model, the pictures, the prompt, the settings and the price; on the right everything they have made.

### What a creator does

1. Picks a model (Seedance 2.5, Wan 3.0 or MAGI-2). Each shows its price per second.
2. Adds pictures: character sheets, location plates, an opening frame. Upload, drop or paste. Every picture is shrunk to a 2048px JPEG in the browser first, so there is never a "wrong file type" or "too big" error, and it is kept in their library so it is uploaded once and reused.
3. Pastes the prompt. Each `@Image1`, `@Image2` in it is tinted: green if that picture is attached, red if it is not.
4. Checks length, resolution, shape, sound and how many clips. The price is on the button.
5. Presses Generate. The clip shows as rendering, then plays. Download, or press Reuse to load its prompt, pictures and settings back in.

Things the screen stops before money is spent:

- The prompt names a picture that is not attached ("@Image6" with five pictures). Generate is blocked.
- The prompt's first line says one thing ("9:16 vertical, 12s") and the settings say another (16:9, 15s). A warning with a one-press "Match the prompt".
- A picture is the wrong shape for the chosen model (Seedance needs between 2:5 and 5:2, and MAGI-2 is held to the same until its real limits are known).
- The run costs more than the creator has left this month. Generate is blocked and says how much is left.

Or the second tab: a start frame (and optionally an end frame) instead of reference pictures. The clip takes its shape from the start frame.

### What the owner does (`/generate/team`, "Spend and access")

This page is the owner's only. Team members cannot open it, and cannot switch themselves or anyone else on.

- **Who is spending what**: total for the period, this month against the ceiling, the provider balance, then every person ranked by spend with clips, minutes of video, failed clips and their cap.
- **Switch someone on**: search anyone who already signs in to the tracker, type what they may spend a month, switch them on. Or make an **invite link** (with a cap per person, a maximum number of uses and an expiry) and send it to a group.
- **Pause** anyone. **Save cap** to change one person's monthly cap.
- **Monthly limits**: the default cap, the ceiling for everyone together, and how many clips one person can have rendering at once.
- **By model**, and the **latest clips from everyone** with who made each.

Until someone is switched on, the generator does not exist for them: no link in the tracker's sidebar, and opening `/generate` sends them back to the tracker.

### The money rules (enforced in the database, `supabase/generator.sql`)

- Access is off for everyone except the owner until the owner switches a person on. Only the owner can do that, set a cap, make an invite link or change a limit. Team members get nothing extra.
- Switching someone on always comes with a cap. The default cap, for anyone who somehow has none of their own, is one cent: less than the cheapest clip.
- A clip is booked against the creator's cap before it is sent. If it would take them over their cap, or everyone together over the ceiling, it is refused and nothing is sent. Bookings happen one at a time, so firing ten at once cannot slip under a cap.
- While a clip renders it counts at its estimate. When it finishes it counts at what the provider says it charged. A failed clip counts as nothing (kie.ai does not charge for failed clips).
- Only the server can write a clip or its cost. A signed-in person can read their own clips and nothing else, so nobody can lower their own spend or raise their own cap.
- Months are calendar months in UTC.
- Starting limits: a one cent default cap, $1,000 for everyone together, 4 clips rendering at once per person. Change them on the Spend and access page.
- The provider account is prepaid, so its balance is a hard stop underneath all of this.

### Models and prices

List prices on kie.ai on 5 December 2026, in US dollars per second of finished video, with picture references only. They live in `lib/generate/models.ts`.

| Model | 480p | 720p | 1080p | Length | Notes |
| --- | --- | --- | --- | --- | --- |
| Seedance 2.5 (ByteDance) | $0.14 | $0.315 | $0.79 | 4 to 30s | The team's prompt template is written for it. |
| Wan 3.0 (Alibaba) | $0.04 | $0.08 | $0.16 | 2 to 30s | |
| MAGI-2 (Sand AI) | | | $0.088 | 4 to 30s | 1080p only. |

A 12 second clip: Seedance 720p $3.78, Wan 720p $0.96, MAGI-2 $1.06.

To add a model: add it to `MODELS` in `lib/generate/models.ts` and give it a branch in `buildTask` in `lib/generate/kie.ts`. Nothing else changes.

### Switching it on

1. Supabase > SQL Editor > paste all of `supabase/generator.sql` > Run. Safe to run again. It adds tables and a private storage bucket (`gen-refs`). It changes nothing the tracker has.
2. Vercel > Settings > Environment Variables > add `KIE_API_KEY` (kie.ai > API Key), then redeploy. `SUPABASE_SERVICE_ROLE_KEY` must be set too (it already is if the Amazon Ads API is on).
3. Optional: `KIE_WEBHOOK_KEY` (kie.ai > Settings > webhook key). With it, the "clip finished" calls kie.ai makes to the site must carry kie's signature.
4. Optional: `KIE_USD_PER_CREDIT`, if a top-up bonus makes a credit cost less than $0.005.
5. As the owner, open `/generate/team`, set the limits, switch people on with a cap each.

### A second provider: Revana

The generator can send clips to Revana (revana.si) instead of kie.ai. Same three models, different prices (Seedance 2.5 is about a third cheaper there, Wan 3.0 at 480p is slightly dearer).

1. Supabase > SQL Editor > paste all of `supabase/2026-12-07-provider.sql` > Run. It adds one setting. Until it is run, everything keeps going to kie.ai.
2. Vercel > Settings > Environment Variables > add `REVANA_API_KEY` (revana.si > dashboard), then redeploy.
3. On `/generate/team`, under "Provider", press "Switch to Revana". Switch back the same way.

What changes when it is switched: new clips go to the provider in use, and the prices creators see (and the room booked under their cap) are that provider's. Clips already rendering finish where they started. The balance card shows the account of the provider in use.

Moving over by itself: if the provider in use says its account has run out of money and the other provider's key is set, the generator switches the setting, re-prices the clip at the other provider's price and sends it there. Every clip after that goes to the other one until the owner switches back.

Revana does not call the site when a clip ends, so its clips are picked up by checking on them (step 2 of "How a clip travels" below, the safety net). Its file addresses are short-lived, so a Revana clip is opened through `app/api/generate/file/[id]`, which asks Revana for a fresh address each time. Revana does not publish how long it keeps files, so those cards say to download the same day.

Until the key is set the generator opens, creators can upload pictures and write prompts, and Generate says it is not switched on yet.

`generate.viraldrivenmedia.com` is a short way in: once that domain is added to the Vercel project it sends people to `/generate` on the main address (sign-in lives on one address, so the generator does too).

### Changing a clip's voice (ElevenLabs voice changer)

The same character can sound different from one clip to the next. The fix the team already used by hand is built in, on its own tab: **Voice** (`/generate/voice`), next to Create. Nothing about voices shows on the Create screen. The tab lists the creator's finished clips that have sound. The creator picks a voice once at the top, from the team's ElevenLabs account (the team's own voices first, the one used last time already picked), then presses "Change to …" on each clip that should have it. A few seconds later that clip's card shows the same performance in that voice as an MP3, with a player and an "Audio" button to download it. The words and the timing are unchanged, so it sits under the video with the lips still matching. The clip and its audio download under the same name (`seedance-2-5-1a2b3c4d.mp4`, `seedance-2-5-1a2b3c4d-sarah.mp3`).

Switching it on:

1. Supabase > SQL Editor > paste all of `supabase/2026-12-07-voice.sql` > Run. Safe to run again. It only adds: two columns, an index and a private storage bucket (`gen-audio`). It drops and deletes nothing.
2. Vercel > Settings > Environment Variables > add `ELEVENLABS_API_KEY`, then redeploy. Until the key is set the Voice tab does not show.
3. Optional: `ELEVENLABS_USD_PER_MIN`, what a minute of voice changer costs on the team's plan (it is billed at 1,000 ElevenLabs credits a minute). Left out, $0.12 a minute is used.

The money: a voice change is booked like a clip, through the same gate, so it sits under the creator's cap and the team ceiling and is refused before anything is sent if it would go over. On the spend page it adds to what a person has spent but is not counted as a clip. What is recorded is the credits ElevenLabs says it took, in dollars at the rate above. A voice change that fails costs nothing.

How it travels: `app/api/generate/voice` checks the clip is theirs and finished with sound, checks the voice is on the account, books it, answers straight away and then does the work (`lib/generate/voice.ts`): it downloads the clip, takes the sound out (`lib/generate/mp4audio.ts`, plain code, no outside program, the sound is copied not re-encoded), sends it through the voice changer (`lib/generate/eleven.ts`, the only file that talks to ElevenLabs) and keeps the MP3 in `gen-audio` under the creator's folder. If the sound cannot be taken out (not AAC, or an unusual file layout) the whole clip is sent instead. The creator's screen picks the result up within a few seconds.

Save this voice: each clip on the Voice tab also has "Save this voice". It makes a new voice on the team's ElevenLabs account from that clip's sound (an ElevenLabs instant voice clone, `POST /v1/voices/add`), named by the creator, and makes it the voice in use. So when a character comes out sounding right in one clip, that exact voice can be put on every other clip. It costs no credits but uses one of the account's voice slots, and the plan has to include instant voice cloning. Only clips made in the generator can be used, never a file from outside. The voice's description on ElevenLabs says who saved it and from which clip.

Describe a voice: the Voice tab also has "Describe a voice". The creator writes what the voice should sound like, ElevenLabs makes up a few samples (voice design, `POST /v1/text-to-voice/design`), and the one they pick and name is kept on the account (`POST /v1/text-to-voice`) and becomes the voice in use. Making samples saves nothing. Keeping one uses a voice slot. Samples are not booked against a creator's cap.

One voice per clip: the voice changer turns everything spoken in the clip into the chosen voice. A clip with two people talking needs its two halves done separately in an editor.

### How a clip travels

1. `app/api/generate/submit` checks who is asking, checks the request against the model's limits, checks the pictures are theirs, books the clip (`gen_reserve`), then sends it to kie.ai.
2. kie.ai renders it and calls `app/api/generate/callback`. That call is only a nudge: the site then asks kie.ai directly for the clip's state and charge, and writes those down. As a safety net, the creator's screen also asks every few seconds while something is rendering, and anything that has been quiet too long is checked directly.
3. The finished file stays on kie.ai's servers for 14 days. The card says the last day to download it.

`lib/generate/kie.ts` is the only file that talks to kie.ai, `lib/generate/revana.ts` the only one that talks to Revana, and `lib/generate/provider.ts` the one doorway to both: the rest of the generator asks it to send a clip or check on one and never cares which provider is behind it.

### What has and has not been run

- The database rules were run on a local Postgres with a stand-in for Supabase, as an owner, a team member, a creator, a paused creator and a signed-out visitor: caps, the ceiling, the queue limit, failed clips not counting, invite links, and every "cannot" in the list above.
- Prices, limits, prompt reading and the request built for each model and mode were checked by script against kie.ai's published examples.
- **No clip has been sent to kie.ai from this code**, because there was no key when it was written. The request shapes for Seedance 2.5 and Wan 3.0 come from kie.ai's API docs. MAGI-2's doc pages would not load that day, so its fields come from kie.ai's model page and a third-party write-up: treat MAGI-2 as unproven until one clip has run. Expect a short fix-up the first time each model meets the real thing.
- **No clip has been sent to Revana from this code** either, for the same reason. Its request shapes for Seedance 2.5 and Wan 3.0 come field by field from Revana's own spec (revana.si/openapi.json and /data/models.json, 7 Dec 2026). MAGI-2's entry would not load, so it is sent with the field names the spec gives every video model: unproven until one clip has run. The prices, the request built for each model and mode, how Revana's answers and refusals are read, and moving over when one provider runs out of money were checked by script with the network replaced by a stand-in.
- **No sound has been sent to ElevenLabs from this code.** The key was added to the live site only, where it cannot be read back. The request follows ElevenLabs' API reference (7 Dec 2026). Checked by script with the network replaced by a stand-in: the voice list, the request, refusals, a whole voice change for a Kie clip and a Revana clip, and each way it can fail. Taking the sound out of a clip was checked against real video files: it comes out byte for byte the same as ffmpeg's own copy. The database script was run twice on a local Postgres.
- Reference videos and reference audio are not offered yet (pictures only). kie.ai bills reference video seconds on top, so that needs its own pricing before it is switched on.

## Library

The owner's own video library, at `/library`. Folders, and Loom links inside them. A film is never copied or uploaded here: the library keeps the link and plays it inside the page, so it costs nothing to run and there is no size limit.

Two kinds of people open it:

- **The owner**, signed in with Discord, gets in without a password and runs it. Account menu in the tracker, or "Library" in the generator's top bar.
- **Everyone else** types the library password. They do not sign in to anything and see nothing else on the site. One password for the whole library: anyone who has it can watch everything in it.

### What the owner does

1. Makes a folder (one per course works well).
2. Pastes Loom links into it, one per line, up to 200 at a time. Each video takes its name, still picture and length from Loom. To name one yourself, put the name in front of the link: `Module 2: Hooks | https://www.loom.com/share/…` (a tab from a sheet works too). Links already in the folder are skipped, and lines with no link are listed back by number.
3. Orders them with the arrows, or "Sort by title" in Folder settings (numbers are read as numbers, so Module 2 comes before Module 10). Edit changes a video's title, link, notes and folder.
4. Sets the password on the library's front page and sends it with the link.

In Loom, each video has to be viewable by anyone with the link. One kept to the workspace only plays for people signed in to that workspace.

YouTube, Vimeo, Google Drive and Wistia links play inside the page as well, and so does a plain `.mp4` address. Any other link is kept and opens in a new tab.

### What a visitor gets

The folders with a progress bar each, a folder's videos in order with a tick on the ones watched, search across titles, and a player page with "Done, next video". Progress is kept in the visitor's own browser, because people who share a password have no account to hang it on.

### The lock

- The password is stored as a salted scrypt hash. It cannot be read back, by anyone. Lose it and you set a new one.
- A browser that types it right gets a cookie that lasts 30 days, signed with a key kept in the database. Changing the password, or closing the library, replaces that key, so everyone who was in is locked out at once.
- Eight wrong tries from one visitor (80 from everyone together) inside 15 minutes and the form stops answering for 15 minutes, right password or not.
- With no password set, nobody but the owner gets in.

### Switching it on

Run `supabase/2026-12-09-library.sql` once (Supabase > SQL Editor > paste > Run). It only adds tables. `SUPABASE_SERVICE_ROLE_KEY` has to be set in Vercel, which it already is for the Amazon sync: visitors are not signed in, so the server reads the library for them after checking the password.

`lib/library/links.ts` reads a pasted link (no network, tested on its own). `lib/library/gate.ts` is the password and the cookie. `lib/library/server.ts` is every read, and each one checks the visitor is allowed in first. `lib/library/actions.ts` is every change. `components/library/` and `app/library/` are the screens.

### What has and has not been run

Run end to end in a browser against a stand-in database on 9 December 2026: making folders, pasting a list, moving, sorting, editing, deleting, setting and changing the password, a visitor getting in and being locked out, the wrong-try limit, search, the player and progress. Not yet run against real Loom links from here (this build machine cannot reach Loom), so the first real paste is the test of names and pictures arriving.

## Security

Checked on 20 November 2026 against the live project. What holds it together:

- **Who can read what is decided in the database**, not the screens (`supabase/schema.sql` section 6). A signed-out visitor has no permission on any table. A creator reads and edits only their own links and numbers. Only the owner changes roles.
- **Amazon tokens** are stored encrypted (AES-256-GCM, key in `AMAZON_TOKEN_KEY`) in a table only the server can reach. A token is useless without that key and the Amazon app's secret, and both live only in Vercel.
- **Secrets** are Vercel environment variables marked sensitive. None are in this repository or its history. Only the two `NEXT_PUBLIC_` values reach the browser, and they are meant to.
- **Invite and connect links** are unguessable (64-bit and 160-bit codes). Connect links work once and expire.
- **The Amazon sign-in** carries a random state in an httpOnly cookie, so nobody can finish a connection they did not start.
- **Messages in the address** (`?ok=` / `?error=`) are signed (`lib/flash.ts`) and the middleware drops any the app did not write, so a hand-made link cannot put words in the app's mouth. `FLASH_SECRET` is optional: without it the signature uses `CRON_SECRET`.
- **The library** (`/library`) is the one part people reach without signing in. Its tables have no rule for a signed-out visitor at all, and only the owner has a rule for folders and videos. The password row has no rule for anybody. Visitors are read for by the server, after it has checked their pass (see "Library").
- **Headers** on every page (`next.config.ts`): no framing by other sites, no content-type guessing, forms post only to this site, a tight referrer, and no camera, microphone, location or payment prompts.

Things only the owner can do, outside the code: keep two-step sign-in on for Vercel, Supabase, GitHub, Discord and Amazon; keep email sign-in switched off in Supabase (Discord only); switch creator invite links off when onboarding is done.

## Design

A dark green ledger: deep green-black ground, chalk text, one green. Colour means direction. Green is up (and on, tracked, picked), red is down (and wrong), amber needs a look. The placement split bars use blue, aqua, amber and white so they never read as up or down.

Every overview reads top to bottom like a statement. First the sales figure and what it did against the dates before, in words and money ("up 30%, $6,734 more than the previous 30 days"), with the supporting numbers listed beside it. Then the chart of sales per day: money up the side, dates along the bottom, a dot on every day, the earlier dates as a dashed line. Point anywhere on it and it snaps to the nearest day and says what that day sold, how much that was up or down on the day before, and what the same day of the earlier dates did. The best day is labelled on the chart and the biggest one-day jump is written under it, so neither needs pointing at. The line is green when the dates beat the ones before and red when they fell short.

Overviews default to the last 30 days (the last 30 days Amazon has reported, so it is always 30 against 30). Lists such as Creators and Earnings default to this month.

Type is Instrument Sans, bundled with the site (no call to Google Fonts). Money headlines use its narrowest width, heavy and tight. Plex Mono is kept for things people copy: links, tags and IDs. Buttons are squared-off blocks and the main action on a screen is the green one. Panels are filled, not outlined, and most of a page sits straight on the ground with hairlines between sections.

Getting around: one bar across the top with Home and every brand you can see, by name. Under it the brand or product's own heading with its pages as plain text tabs (brand: Overview, Products, Creators, Settings. product: Overview, Creators, Earnings, Links, Settings). A product's heading links back up to its brand, and its name opens a list of the brand's other products. Creators get no tabs: Home, a brand's products, and their links for a product.

`components/app/Shell.tsx` is the top bar and the headings. `components/app/Hero.tsx` is the figure and the numbers beside it, and `SalesChart.tsx` is the chart. `lib/trend.ts` works out the total, the comparison, each day's change and the points for the chart, and has no layout in it. `lib/overview.ts` builds a product's breakdowns (where it came from, who sold it, which links).

The one bright object on the public site is the paper receipt in the hero. The original design pass used the unslop skill by Damir Sokolovsky ([@heydamir](https://x.com/heydamir), https://github.com/heydamir/unslop, CC BY 4.0).
