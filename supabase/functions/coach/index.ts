import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Tilly Coach: answers questions about using Tilly and, when the person turns it on, about their own
// spending summary. Runs on Claude through the Anthropic API; the key never leaves the server.
// verify_jwt is off because the function checks the signed-in user itself.
//  - { action: "config" }  whether the coach is switched on (no sign-in needed)
//  - { messages, summary?, where?, tab? }  streams the reply back as plain text
// Off until ANTHROPIC_API_KEY is set in Supabase (Edge Functions > Secrets). COACH_MODEL is optional.

const KEY = Deno.env.get("ANTHROPIC_API_KEY") || "";
const MODEL = Deno.env.get("COACH_MODEL") || "claude-haiku-5-5";
const LIMITS = { free: 30, pro: 100 }; // messages per account per day
const FAIL = "\u001eCOACH_ERROR\u001e"; // marks an error part-way through a reply

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function signedIn(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error || !data?.user ? null : data.user;
}

const WHERE: Record<string, string> = {
  web: "the Tilly website in a browser",
  appstore: "the iPhone or iPad app from the App Store",
  play: "the Android app from Google Play",
  stripe: "the Android app downloaded from the Tilly website",
};

const GUIDE = `WHAT TILLY IS
Tilly is a receipt and spending tracker for a household. People add receipts, assign each one to a profile (a person, the household, a pet or a side business) and see who spent what, month by month. Amounts are stored in US dollars and shown in the currency picked in Settings.

SCREENS
- Menu: the menu button at the top left opens a sidebar with every page, grouped as Home, Receipts (with Returns & warranties), Plan, Insights and Settings. On computers the sidebar is always on the left. On Plan, Insights and Settings pages, buttons under the title switch between that group's pages.
- Header: the menu button, the month picker (any month or all time) and Tilly Coach. Under it, profile tabs: Everyone shows the whole household together; tapping a person shows only their receipts, totals, insights, subscriptions and budget on every screen.
- Home: the month's seal, an engraved circle drawn from what was spent, with the total (items plus tax) and what's left of the budget in the middle. Each ring is a category, thicker when more was spent, and the edge has a petal for each day; tap a ring or petal to see its amount. Every month has its own ink color. Under it: the budget with a daily allowance, Where it went (top categories) and Who spent it (each person; this also changes the seal's rings to people), and a share button with a QR code and a text summary. Worth a look lists scans to check, return windows closing within a week, warranties ending within a month, ways to save, a no-spend streak of 2 days or more, and the year in review in December and January. Then the latest receipts.
- Add receipt (the button at the bottom of the screen on phones, or at the top of the sidebar on computers): take a photo or choose some, and Tilly reads the store, date, items, prices and tax on the device (photos never leave the device), or type items in. One photo can hold several receipts, at any angle, and several photos can be chosen at once: Tilly finds each receipt and goes through them one at a time, with Skip this one for any they don't want. A long receipt can be two photos, top half and bottom half, chosen together; Tilly joins them when they add up. It checks that the items and tax add up to the printed total and says so either way, and marks a price it had to work out. Pick whose receipt it is. Categories are guessed and can be changed. Tilly warns about a possible duplicate and when a receipt pushes a budget past 80% or 100%. "Keep a picture of this receipt" saves just the receipt, cut out of the photo and straightened, on that device only. With 2 or more profiles, "Split between people" lets them pick who each item is for; tax is shared out by what each person's items cost, and each person's tab shows only their part. "Return date, warranty, note and tags" adds a return-by date (14, 30 or 90 days, or a date), a warranty (1, 2 or 3 years, or a date), a note and tags. If the receipt prints its return policy, Tilly fills in the return date. When Tilly isn't sure about a scan (the total doesn't add up, or no date or store was found), the receipt goes on the to-check list.
- Receipts: every receipt for the month, with search by item, store, category, note or tag. Chips under the search show the to-check list and each tag across all months. Tap a receipt, then Details, to add or change its photo, return-by and warranty dates, note and tags, mark items Worth it or Regret, or clear a to-check flag with Looks right. Tap Edit to change or delete receipts.
- Returns & warranties: every return window and warranty, soonest first, with days left. Tap one to open its receipt.
- Plan has three pages: Budgets (a monthly budget for everything with a daily allowance and pace line; Pro adds budgets for each category and each person), Savings goals (with a monthly plan; free accounts get 1 goal, Pro unlimited) and Subscriptions (recurring bills added on their renewal dates, weekly, monthly or yearly).
- Insights has six pages: Ways to save (tips from their own receipts, such as fees, categories running high, subscriptions to review and cheaper stores, each with an estimated saving; tap a tip for the details; plus Worth it?, which asks about one purchase at a time and totals what they regret and what was worth it), Spending (totals and pace, highlights, a 12-month trend, by day), Categories (by category and most-bought items), Stores & prices (by store and the price tracker, Pro), Months & tax (the month and year in review, tax, month by month and a monthly PDF report, Pro, on the website) and Streaks & badges (the no-spend streak, a calendar of no-spend days and 15 badges to earn).
- Month and year in review: a story of slides (what they spent, top category, their regular store, most-bought item, biggest receipt, who spent what, no-spend days, worth it, badges) ending in a summary card they can share as an image. Tap or use the arrow keys to move; hold to pause.
- Settings has seven pages: Profiles (add, rename, recolor, delete), Family sharing, Pro & invites (Tilly Pro and give a month, get a month), Preferences (theme: dark, light or auto; ink: a new one every month, or one color all year with Pro; currency, start view, and in the phone apps the monthly reminder, renewal reminders 1 or 3 days before and return and warranty reminders), Your data (export as CSV or JSON, the monthly PDF report, receipt photos kept on this device, and AI answers in Tilly Coach on or off), Account (recovery code, change password, 2-step sign-in, the Face ID or fingerprint app lock in the phone apps, sign out, sign out everywhere, delete account) and Help & support (help, the tour, contact support, What's new, Get the app, Rate Tilly (opens the store page) in the Google Play app, terms, privacy and open-source licenses).
- Small "i" buttons next to titles and settings show a short explanation.

ACCOUNTS
- Sign in with email and password. A recovery code shown at sign-up resets the password without email; a new code can be made in Settings > Account.
- Data syncs across devices. It works offline and syncs when back online.
- Delete account: Settings > Account > Delete account removes everything. It stops a subscription paid on the website, but App Store and Google Play subscriptions must be canceled in the store first.

TILLY PRO ($2.99 a month or $24.99 a year in the US)
- Pro adds: every way to save including cheaper stores and price rises, the price tracker, budgets for each category and person, unlimited profiles (free: 3) and goals (free: 1), monthly PDF reports and keeping one ink color all year.
- Free 14-day trial on the website, no card needed, never charges. The App Store and Google Play may offer their own free trial.
- Paying: on the website and the Android download, Stripe checkout with Apple Pay, Google Pay or any card; in the iPhone app, Apple in-app purchase; in the Google Play app, Google Play billing.
- Cancel: website plans in Settings > Pro & invites > Manage subscription; App Store in iPhone Settings > your name > Subscriptions; Google Play under Payments & subscriptions. Pro stays on until the paid period ends.
- Restore purchases is on the Pro screen in the phone apps. Pro belongs to the Tilly account, so it works everywhere they sign in.
- Pro codes are redeemed on the website (Settings > Pro & invites > Have a code?).

FAMILY SHARING
- Settings > Family sharing > Create a family, then send everyone the family code (10 letters and numbers, like ABCDE-FGHJK) or tap Invite family. Each person makes their own Tilly account, goes to Settings > Family sharing > Join with a code and types it in. A new account can also tap "Joining your family? Use a family code" on the welcome screen.
- Everyone in the family sees and adds to the same profiles, receipts, budgets, goals and subscriptions, each on their own phone. Up to 6 people. Changes show up when the app is opened or comes back to the screen.
- Someone joining who already has receipts can add them to the family, or keep them in their own account (they come back if they leave).
- The person who made the family can rename it, remove people, make a new code (the old one stops working) or stop sharing (everyone else leaves and the data stays with them). Anyone else can leave at any time; what they added stays with the family. If the person who made it deletes their account, the family and its data go to the next person in it.
- Tilly Pro belongs to each person's own account; it isn't shared by the family.

KEEPING AN ACCOUNT SAFE
- Data travels encrypted (HTTPS) and is stored encrypted on the servers. Each account can only open its own data, or its family's.
- 2-step sign-in: Settings > Account > 2-step sign-in > Turn on. Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy and others), then type the 6-digit code. After that, signing in also needs a code from the app. Lost the authenticator? On the code screen, tap "Lost your authenticator? Use your recovery code": the recovery code sets a new password and turns 2-step sign-in off.
- App lock (phone apps): Settings > Account > Face ID lock (or Touch ID or fingerprint). Tilly then asks for it when it opens and after a minute away, and the app switcher shows a lock screen.
- Sign out everywhere (Settings > Account) signs out every phone and computer, for a lost device. Use a password that isn't used anywhere else, and keep the recovery code somewhere safe.

INVITES: GIVE A MONTH, GET A MONTH
- Settings > Pro & invites: share an invite link or code. A friend who joins with it gets a month of Pro free right away. When that friend has added 3 receipts, the inviter gets a month free, up to 12 months. If the inviter is paying, the month is saved for when the plan ends. New accounts can type a friend's code on that page during their first 14 days.

GETTING THE APP
- Website: tanishq-is-awesome.github.io/family-spending. Android: Settings > Help & support > Get the app on the website. iPhone and iPad: in Safari, Share > Add to Home Screen (an App Store version is coming). Computers: Install in the Chrome or Edge address bar.

PRIVACY
- Each account sees only its own data, or its family's. Receipt photos are read on the device and never uploaded; kept photos stay on that device only, aren't in exports and aren't shared with the family. No ads, no tracking, no selling data. Tilly Coach asks before it uses AI. Only if they allow AI answers does it send their messages, and their spending summary if they turn that on, to Anthropic to write replies. They can change this in Settings > Your data.`;

const ACTIONS = "add_receipt, receipts, returns, budgets, goals, subscriptions, insights, save, stores, badges, review, invite, pro, my_pro, profiles, family, prefs, data, account, settings, privacy, tour, support, get_app";

function systemPrompt(where: string, tab: string, summary: string) {
  return `You are Tilly Coach, the friendly helper inside the Tilly app. You help people use Tilly and spend a little smarter.

How to answer:
- Keep it short: two to five short sentences, or a short list when steps are involved. Plain, warm words. No headings, no tables.
- Only describe features and screens that the guide below describes. If you're not sure Tilly can do something, say so, and offer the support action.
- When a screen in Tilly would help, end with an action tag on its own line, like [[action:budgets]]. Use at most two. Allowed names: ${ACTIONS}. Don't mention the tags in your words.
- You can't change anything in the app yourself. Point to where they can do it.
- Use the spending summary below for specific numbers when it's there, and never make numbers up. If they ask about their own spending and there's no summary, tell them to turn on "Use my spending summary" under the chat.
- Money tips should be practical and specific to their numbers. Don't give investment, tax or legal advice. For serious debt or money trouble, suggest a nonprofit credit counselor.
- Never ask for passwords, card numbers or recovery codes. If someone shares one, tell them to keep it private.
- If a question has nothing to do with Tilly or everyday money, say kindly that you can only help with Tilly and spending.
- Reply in the language the person writes in.

They are using ${WHERE[where] || WHERE.web}, on the ${tab || "home"} screen.

GUIDE
${GUIDE}

SPENDING SUMMARY
${summary || "Not shared. The person hasn't turned on \"Use my spending summary\"."}`;
}

type Msg = { role: "user" | "assistant"; text: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "bad_request" }, 405);
  const body = await req.json().catch(() => ({}));
  if (body.action === "config") return json({ on: !!KEY });
  if (!KEY) return json({ error: "coach_off" }, 503);

  const user = await signedIn(req);
  if (!user) return json({ error: "not_signed_in" }, 401);

  // the last 16 turns, each kept to a sensible size
  const raw: Msg[] = Array.isArray(body.messages) ? body.messages : [];
  const messages = raw.slice(-16)
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.text === "string" && m.text.trim())
    .map((m) => ({ role: m.role, content: m.text.slice(0, 2000) }));
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "bad_request" }, 400);
  const summary = typeof body.summary === "string" ? body.summary.slice(0, 8000) : "";

  const { data: pro } = await admin.rpc("sp_is_pro", { uid: user.id });
  const { data: count, error: tickErr } = await admin.rpc("sp_coach_tick", { p_uid: user.id, p_limit: pro ? LIMITS.pro : LIMITS.free });
  if (tickErr) { console.error(tickErr); return json({ error: "server_error" }, 500); }
  if (count === -1) return json({ error: "daily_limit", limit: pro ? LIMITS.pro : LIMITS.free }, 429);

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY, "anthropic-version": "2026-10-21", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1500,
      output_config: { effort: "low" },
      system: systemPrompt(String(body.where || ""), String(body.tab || "").slice(0, 40), summary),
      messages,
      stream: true,
    }),
  });
  if (!upstream.ok || !upstream.body) {
    console.error("coach upstream", upstream.status, await upstream.text().catch(() => ""));
    return json({ error: upstream.status === 429 || upstream.status === 529 ? "coach_busy" : "server_error" }, 502);
  }

  // pass along only the reply's text, as it arrives
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const reader = upstream.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          let cut;
          while ((cut = buf.indexOf("\n\n")) >= 0) {
            const event = buf.slice(0, cut); buf = buf.slice(cut + 2);
            for (const line of event.split("\n")) {
              if (!line.startsWith("data:")) continue;
              let d: { type?: string; delta?: { type?: string; text?: string }; error?: { type?: string } };
              try { d = JSON.parse(line.slice(5)); } catch { continue; }
              if (d.type === "content_block_delta" && d.delta?.type === "text_delta" && d.delta.text) controller.enqueue(enc.encode(d.delta.text));
              else if (d.type === "error") { controller.enqueue(enc.encode(FAIL + (d.error?.type || "error"))); }
            }
          }
        }
      } catch (e) {
        console.error("coach stream", e);
        controller.enqueue(enc.encode(FAIL + "stream"));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { ...cors, "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
});
