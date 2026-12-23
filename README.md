# Tilly

Keep every receipt, see who spent what, and find ways to save. Scan a receipt, pick a profile, and Tilly keeps totals by month, category, store and day, with tax kept separate. Budgets, savings goals and subscriptions live under Plan, and Insights shows ways to save worked out from your own receipts. Every page is in the menu, a drawer from the button at the top left on phones and a sidebar on wide screens: six titles, and behind Plan, Insights and Settings a menu of their own pages.

- **Web app:** served by GitHub Pages straight from this folder (`index.html`, `app.css`, `app.js`, `engrave.js`, `scan.js`, `reader.js`, `fonts/`, `vendor/`).
- **Phone app:** the same files, packaged with [Capacitor](https://capacitorjs.com) in `android/` and `ios/`.
- **Data:** Supabase. Tables `sp_profiles`, `sp_purchases`, `sp_taxes`, `sp_receipts` (a receipt's note, tags, return-by and warranty dates and to-check flag, keyed by the receipt id that its items and tax share), `sp_subscriptions`, `sp_budgets` and `sp_goals` are protected by row-level security, so each account only reads and writes its own rows. The `account` edge function handles sign-up, recovery codes and account deletion. Edge function sources are in `supabase/functions/`.
- **Legal:** `terms.html`, `privacy.html` (with account deletion steps at `#delete-account`) and `licenses.html`, linked from sign-up, the Pro screen, Help and Settings. Have them reviewed before charging money. `licenses.html` is generated from `node_modules` by `npm run licenses`: run it after changing a library.
- **Keeping the free database awake:** a free Supabase project pauses after about a week without activity. `.github/workflows/keepalive.yml` calls `sp_ping()` twice a day so it never does. GitHub turns scheduled workflows off in a repository with no commits for 60 days (it emails first): push anything, or run the workflow by hand from the Actions tab, to keep it going.
- **Offline:** each device keeps a copy of the account's data, and changes made offline sync when the connection is back.
- **Demo:** add `#demo` to the address.
- **Help:** a short intro the first time Tilly opens, Tilly Coach for questions, and a tour for new accounts (see below).
- **Apps:** the Android app is built and published by GitHub Actions (`.github/workflows/android.yml`) and the iPhone app is checked and sent to TestFlight by `ios.yml`. `store/README.md` covers publishing on GitHub, Google Play and the App Store, and `store/` holds the listing text and screenshots.

## Build the phone app

You need Node.js 20 or newer. For Android, install [Android Studio](https://developer.android.com/studio). For iPhone, you need a Mac with Xcode.

```bash
npm install
npm run android   # builds www/, syncs, opens Android Studio
npm run ios       # builds www/, syncs, opens Xcode (Mac only)
```

Then press Run in Android Studio or Xcode to put it on a phone or emulator.

After changing any of the web files, run `npm run sync` to copy the changes into both phone projects.
If you update a library in `package.json`, run `npm run vendor` to refresh `vendor/`.

## The look

Each month is an engraved seal, like the ones on banknotes, drawn on a canvas from real spending (`engrave.js`): a ring per category or person, a petal per day. Every month has its own ink, set as three numbers (`--h`, `--h2`, `--k`) that all the colors in `app.css` are worked out from. `boot.js` picks the ink before the first paint, and `app.js` changes it with the month. Everything around the seal is plain type, space and thin lines. The fonts (Imbue, Public Sans and DM Mono) are in `fonts/`.

## Receipt scanner

Receipts are read on the device, so scanning works offline and nothing is uploaded. `reader.js` runs in background workers and does the seeing: it finds the lines of print in the photo, sorts them into receipts (there can be several, at any angle), takes a level close-up of each and reads it. The networks are PP-OCRv6 from PaddleOCR, cut down for US receipts and run by a small engine of our own; `engine/README.md` has the details and `engine/build.sh` rebuilds `vendor/reader/` from scratch.

`scan.js` does the understanding. It puts the words back into printed rows, even on curled paper, then works out the store, the date, the items with their discounts and weights, the tax and the total. A receipt checks itself: items + tax = total. When that fails it takes a second, closer look, and when a single digit or a single missing price explains the difference, it fills that in and marks the line. It also reads a printed return policy ("Return by 01/10/2027", "Returns within 90 days") and fills in the return-by date.

If the total doesn't match the items and tax, or no date or store was found, the receipt is saved with a to-check note and shows up under To check on the Receipts page.

## Receipt details

- **Return and warranty dates, notes and tags** live in `sp_receipts`, one row per receipt. The Returns & warranties page lists them, and the phone apps remind people before a window closes.
- **Photos** a person keeps are stored in the browser's or app's IndexedDB (`tilly-photos`), keyed by account and receipt. They are never uploaded, aren't in exports and aren't shared with a family. Deleting the account removes them from that device.
- **Split receipts:** each item row carries its own `profile_id`, and tax is saved as one row per person, shared out by what their items cost.
- **Worth it or regret** is the `feel` column on `sp_purchases` (1 or -1).
- **Streaks, badges and the month and year in review** are worked out in the app from the receipts. Which badges someone has seen is kept on the device.

## Phone-only features

- **Camera:** native camera. On Android, Google's document scanner opens instead: it finds the receipt's edges, and takes up to 10 pages in a row.
- **Monthly reminder:** a local notification on the 1st at 9 AM with last month's total (Settings → Notifications).
- **Renewal, return and warranty reminders:** local notifications at 9 AM, 1 or 3 days before a subscription renews, 3 days and 1 day before a return window closes, and 30 and 7 days before a warranty ends (up to 48 at a time). Signing out cancels them.
- **App lock:** Face ID, Touch ID or a fingerprint (`@capgo/capacitor-native-biometric`). The app switcher shows a lock screen, and coming back within a minute doesn't ask again.
- **Haptics and ratings:** a light tap when a receipt is saved or a badge is earned (`@capacitor/haptics`). After 8 receipts and 3 days, at most every 120 days, Tilly asks the store to show its rating popup (`@capacitor-community/in-app-review`). Help → Rate Tilly opens the store page instead: set `APP_STORE_ID` in `app.js` once the App Store listing exists to show it on iPhone.
- **Status bar:** switches between light and dark icons with the theme (Capacitor's System Bars).
- **Back button:** Android's back button closes sheets and the year in review, and returns to Home.

## Tilly Pro

| | Free | Pro |
|---|---|---|
| Profiles | 3 | Unlimited |
| Savings goals | 1 | Unlimited |
| Budgets | One for everything | Also each category and person |
| Ways to save | Fees, subscriptions, categories running high, eating out, budget pace | Also cheaper stores, price rises, unplanned buys |
| Price tracker, PDF reports, accent colors | | ✓ |

- Pro status lives in `sp_entitlements`. People can read their own row but can't change it.
- The free limits are enforced by database triggers, so they can't be skipped by editing the app.
- Ways to get Pro: the 14-day trial (`sp_start_trial`, once per account, no card), a code (`sp_redeem_code`), invites (below), or a subscription.
- Subscriptions by where the app came from: the website and the Android app from our site use Stripe (`billing` and `stripe-webhook` edge functions), which takes Apple Pay, Google Pay and cards. The iPhone app uses Apple In-App Purchase, checked by the `appstore` edge function against Apple's signed records; the Google Play app uses Play Billing, checked by `playstore`. Set-up steps for the stores are in `store/README.md`.

### Invites: give a month, get a month

- Everyone has an invite code (`sp_referral_codes`) and a link like `…/family-spending/?ref=CODE`. Opening the link saves the code, and it's used as soon as the new account signs in. New accounts can also type a code in Settings during their first 14 days.
- The friend gets 30 days of Pro right away, in place of the 14-day trial (`sp_claim_referral`).
- The inviter gets 30 days once the friend has a confirmed email and 3 receipts of their own (a trigger on `sp_purchases`), up to 12 months. At most 10 new invites per code per day.
- Free months stack on `bonus_until`. If someone is paying when they earn one, it's banked (`banked_days`) and starts when the plan stops renewing (`sp_settle_bonus`).
- The App Store and Google Play builds hide the code boxes (store rules allow only their own codes), but sharing your link works everywhere.

### Turn on card payments (Stripe)

Until these steps are done, the app offers the free trial and codes, and says paid plans are coming soon.

1. Make a Stripe account. Start in **test mode**.
2. Create a product called Tilly Pro with two recurring prices: $2.99 a month and $24.99 a year. Copy both price IDs (`price_...`).
3. In Stripe, go to Developers, then Webhooks, and add an endpoint for `https://uvbadnjcisuzgypzqyub.supabase.co/functions/v1/stripe-webhook` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. Copy its signing secret (`whsec_...`).
4. In Stripe's billing settings, turn on the customer portal so people can cancel and switch plans.
5. In Supabase, go to Edge Functions, then Secrets, and add `STRIPE_SECRET_KEY`, `STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY` and `STRIPE_WEBHOOK_SECRET`.

The Subscribe button appears in the app by itself once the secrets are set. Test with Stripe's test card `4242 4242 4242 4242`, then switch the keys to live mode.

In the iPhone app on the US App Store, the Pro screen also offers to pay on the web through this Stripe checkout, which current US rules allow.

### Pro codes

In the Supabase SQL editor:

```sql
select public.sp_make_promo_code('Family', null, 1);   -- Pro for life, one use
select public.sp_make_promo_code('Launch', 30, 100);   -- 30 days of Pro, up to 100 people
```

Each call prints a new code like `TILLY-ABCD-EFGH-JKMN`. Only a hash of it is stored.

## Family sharing

- Settings > Family sharing: one person makes a family and gets a 10-character family code (or a `?family=CODE` link). Everyone else makes their own account and joins with the code. Up to 6 people.
- The family's profiles, receipts, taxes, budgets, goals and subscriptions live under the owner's account. `sp_data_owner()` returns that account for any member, and the row rules and column defaults use it, so the app reads and writes shared data without knowing about families.
- Joining can bring the joiner's own data into the family (`sp_move_data`), or leave it in their account, hidden until they leave. The owner can rename, remove people, make a new code or stop sharing. If the owner deletes their account, `sp_family_handoff` gives the family and its data to the next member first.
- The `sp_family_*` functions are the only way in; wrong codes are limited to 10 an hour per account.

## Security

- Supabase encrypts data in transit (TLS) and at rest (AES-256). Row rules keep each account to its own data or its family's.
- 2-step sign-in (TOTP through Supabase Auth MFA): restrictive row rules (`sp_mfa_ok()`) refuse an account's data until a session with 2-step on has done the second step. The account and billing functions also check for it before replacing a recovery code, deleting an account or opening the billing portal. A recovery code resets the password and turns 2-step sign-in off, for a lost authenticator.
- The website sends a content security policy (in `index.html`; the phone build leaves it out because Capacitor adds its own script), so only Tilly's own scripts run.
- Optional, in the Supabase dashboard: under Authentication, raise the minimum password length to 8 to match the app, and turn on leaked password protection (Pro plan).

## Tilly Coach and the tour

- **Tilly Coach** (the chat button in the header, and in Help) answers questions about using Tilly. With the person's OK ("Use my spending summary", off by default), it also sees a summary of their totals that the app builds on the device, and gives tips that fit their numbers. Chats live only in the app's memory.
- Replies come from an open AI model (OpenAI's gpt-oss, with a smaller gpt-oss and Qwen as backups) that [Groq](https://groq.com) runs for free, through the `coach` edge function, which keeps the API key on the server, checks the signed-in user and streams the reply back. Free accounts can send 20 messages a day and Pro accounts 50 (`sp_coach_usage`, counted by `sp_coach_tick`). Its instructions, including everything the coach knows about Tilly, are in `supabase/functions/coach/index.ts`: update them when features change.
- Groq's free plan has daily and per-minute limits that everyone using Tilly shares, counted for each model. So the function sends only the parts of its guide that fit the question, and moves to the next model when one runs out. When all three are out, the app answers from its built-in guide and says the coach is busy.
- Until the key is set, and in the demo or offline, the coach answers from a built-in guide in `app.js` (`COACH_GUIDE`), so it always works.
- **AI only with permission.** The first time someone opens the coach, it asks whether it may answer with AI (App Store guideline 5.1.2(i)). Without a yes it uses the built-in guide and sends nothing. The answer is kept on the device per account, with the name of the company it was given for, so changing the AI company asks everyone again. It can be changed in Settings > Your data.
- **The intro** (four slides, before sign-in) shows the first time Tilly opens on a device, and from Help on the sign-in screen.
- **The tour** runs once for a new account, right after the welcome screen, and any time from Help or Settings.

### Turn on the AI coach

It's free, and doesn't need a card.

1. Make an account at [console.groq.com](https://console.groq.com) (Groq's terms ask for an adult, 18 or older) and create an API key at [console.groq.com/keys](https://console.groq.com/keys).
2. In Supabase, go to Edge Functions, then [Secrets](https://supabase.com/dashboard/project/uvbadnjcisuzgypzqyub/functions/secrets), and add `GROQ_API_KEY`.
3. Recommended: at [console.groq.com/settings/data-controls](https://console.groq.com/settings/data-controls), turn on Zero Data Retention, so Groq keeps nothing at all.
4. Optional: add `COACH_MODEL` to choose other Groq models, one or several with commas, tried in order.

The app picks it up by itself: the coach's subtitle changes from "Answers from the Tilly guide" to "Ask about Tilly or your money", and the spending summary switch appears.

### Support messages

Messages sent from Help, then Contact support, are in Supabase's Table editor under `sp_feedback`.
