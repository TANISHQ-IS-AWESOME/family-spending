# Publishing Tilly

Tilly runs in three places from this one repository:

| Where | How people get it | How they pay for Pro |
|---|---|---|
| Web | https://tanishq-is-awesome.github.io/family-spending/ (GitHub Pages, updates on every push) | Stripe Checkout: Apple Pay, Google Pay or any card |
| Android, direct | `tilly.apk` from the latest GitHub release (Settings > Get the app links to it) | Stripe Checkout in the in-app browser |
| Google Play | `tilly-play.aab` from a release, uploaded in Play Console | Google Play Billing |
| App Store | TestFlight build from the iPhone workflow, submitted in App Store Connect | Apple In-App Purchase |

Pro belongs to the Tilly account, so whatever someone buys in one place works everywhere they sign in.
Apple and Google require their own in-app purchase for digital subscriptions in apps from their stores, which
is why those builds don't use Stripe. (On the US App Store, the iPhone app also offers "Pay on the web" with
Apple Pay or a card, which US rules currently allow.)

## 1. Android releases on GitHub (no store account needed)

Every release is signed with Tilly's one permanent key. Android installs an update only when it's signed with the same
key as the app it replaces, so keep `tilly-release.jks` and `tilly-github-secrets.txt` somewhere private and safe, like
a password manager. If they're lost, the app can't be updated in place. Anyone who has them can sign apps as Tilly.

To publish a new version: raise `versionName` in `android/app/build.gradle` and `version` in `package.json`, update
`store/release-notes.md`, commit, then push a tag:

```
git tag v3.0.0 && git push github v3.0.0
```

The **Android app** workflow builds the app, then installs it on a real Android system (an emulator) and tries it: it has
to open, draw Home, move around the menu, obey the Back button and scan a photo of three receipts. If anything fails,
nothing is published. What happens next depends on where the key is:

- **The key stays off GitHub (how it works now).** The release waits as a private draft with an unsigned app. On a computer
  that has the key, run `sh store/sign-release.sh v3.0.0 tilly-release.jks password-file` to sign it and publish it.
- **GitHub signs by itself.** Go to github.com/TANISHQ-IS-AWESOME/family-spending > Settings > Secrets and variables >
  Actions, and add `TILLY_KEYSTORE_BASE64` and `TILLY_KEYSTORE_PASSWORD` from `tilly-github-secrets.txt`. From then on, a tag
  is all it takes, and the release also gets `tilly-play.aab` for Google Play.

The website's download link always points at the newest published release.

## 2. Google Play

1. Create a Google Play developer account (one-time US$25) at play.google.com/console. New personal accounts
   must run a closed test with at least 12 testers for 14 days before they can publish to everyone.
2. Create the app. Package name: `io.github.tanishqisawesome.tilly`.
3. Upload `tilly-play.aab` from a release (it needs the signing secrets on GitHub, above), and accept Play App Signing.
4. Monetize > Subscriptions: create the subscription **`tilly_pro`** with two base plans:
   - **`monthly`**: auto-renewing, every 1 month, US$2.99
   - **`yearly`**: auto-renewing, every 1 year, US$24.99
   You can add a free-trial offer to either base plan.
5. Let the server check purchases:
   - In Google Cloud, create a project, enable the **Google Play Android Developer API**, create a service
     account and download its JSON key.
   - In Play Console > Users and permissions, invite the service account's email with **View financial data**
     and **Manage orders and subscriptions**.
   - In Supabase > Edge Functions > Secrets, add `GOOGLE_PLAY_SERVICE_ACCOUNT` with the whole JSON file as its value.
6. Real-time notifications (renewals and cancellations, recommended):
   - In Google Cloud Pub/Sub, create a topic, and give `google-play-developer-notifications@system.gserviceaccount.com`
     the **Pub/Sub Publisher** role on it.
   - Add a **push** subscription to the topic with the endpoint
     `https://uvbadnjcisuzgypzqyub.supabase.co/functions/v1/playstore`.
   - In Play Console > Monetization setup, enter the topic name and send a test notification.
7. Fill in the store listing, Data safety and content rating from `listing.md`, and use the screenshots in
   `screenshots/`.

## 3. App Store (iPhone and iPad)

1. Join the Apple Developer Program (US$99 a year) at developer.apple.com.
2. In App Store Connect > Business, accept the **Paid Apps** agreement and add your banking and tax details
   (in-app purchases don't work until this is done). Join the App Store Small Business Program to pay 15% instead of 30%.
3. Create the app: bundle ID `io.github.tanishqisawesome.tilly`, name "Tilly: Receipt Tracker".
4. Subscriptions: create a subscription group "Tilly Pro" with two auto-renewable subscriptions:
   - **`tilly_pro_monthly`**: 1 month, US$2.99
   - **`tilly_pro_yearly`**: 1 year, US$24.99
   You can add a 14-day free trial as an introductory offer. The app shows "Try it free" automatically when one exists.
5. App Information > App Store Server Notifications: set both the Production and Sandbox URLs (Version 2) to
   `https://uvbadnjcisuzgypzqyub.supabase.co/functions/v1/appstore`.
6. Builds: in App Store Connect > Users and Access > Integrations > App Store Connect API, create a team key with
   the **App Manager** role and download it (the `.p8` file, once only). Then add these GitHub secrets:
   - `APPLE_TEAM_ID`: your 10-character team ID (Membership details)
   - `ASC_KEY_ID`: the key's ID
   - `ASC_ISSUER_ID`: the issuer ID shown above the keys
   - `ASC_KEY_P8_BASE64`: the `.p8` file in base64 (on a Mac: `base64 -i AuthKey_XXXX.p8 | pbcopy`)
   From then on, every push to `main` uploads a build to TestFlight from the **iPhone app** workflow.
7. Fill in the listing, App Privacy and review notes from `listing.md`, add the screenshots, pick a build and
   submit for review.

## 4. Stripe (web and the direct Android app)

See the main README for creating the prices and webhook. Apple Pay and Google Pay appear in Stripe Checkout
automatically once they're turned on in Stripe > Settings > Payment methods (they are by default).
