# RentUK — v2 (local-only)

Simple property-management web app for UK landlords: dashboard, expenses, reminders and compliance (gas safety, EPC, deposit protection, etc.), tenants, multiple properties.

## Versions (Mac: `AI Project/RentUK/`)
- `RentUK-replit-export-2026-10-30.zip` — original Replit export, SHA-256 f2ee2be7e15be9c7e67685dcbeba19234ba9a353b9ca4e3d51b3f2070a4f87b2. A copy is also in Downloads.
- `v1-replit-2026-10-30/` — unchanged Replit version (Firebase + Google sign-in).
- `v2-claude-2026-10-30/` — **current**. Local-only.
- The earlier Replit project was left untouched (Private, unpublished, dev database empty).

## v2 changes (30 Oct 2026)
- Removed Firebase SDK, `firebase-config.js`, Google sign-in, cloud sync and the login screen. The app opens straight to the dashboard.
- Removed the Google Fonts link (it sent the visitor's IP to Google). Falls back to system fonts.
- Removed Replit-only files (`.replit`, `.config/`).
- Added the missing `addExportImportButtons()` (v1 called it but never defined it, which threw an error on every dashboard load). Adds Export/Import backup buttons and a local-storage notice.
- Fixed the export link (missing `data:` prefix), and renamed the backup file to `rentuk-backup-YYYY-MM-DD.json`.
- Tested in headless Chromium: no console errors, no external network requests, property and expense save and survive reload, export downloads.

## How to run
Double-click `index.html` (opens in the default browser), or run `python3 -m http.server 8000` in this folder for the offline/installable version. Data lives in that browser's localStorage only. Different browsers or devices do not share data; use Export/Import to move it.

## Compliance position (not legal advice)
- No server, no accounts, no third-party processors. The developer does not receive or hold any user data.
- A landlord using the app to record tenant names and contacts is still a controller under UK GDPR for their own records; the app keeps that data on their device only.
- Unverified: whether any ICO fee applies to individual landlords — for the landlord to check, not the app.

## Done since import (see git log)
- User text escaped before rendering (`escapeHtml` in `lib.js`).
- Backup files validated on import (schema, size, safe IDs).
- Storage failures handled: corrupt values fall back to defaults; full or blocked storage shows a warning instead of crashing (`readJson` / `writeAll` in `lib.js`).
- Compliance Score (0-100) per property on the dashboard: 7 England checks (gas, EICR, EPC, deposit, alarms, Right to Rent, Renters' Rights Act information), editable inline, each linked to GOV.UK. Logic in `lib.js` (`complianceScore`).
- 60-second setup wizard: opens on first launch and from "+ Add Property"; ends by showing the score.
- Share card: 1080x1080 PNG of the score only (no names, addresses or tenant details), via the device share sheet or a download.
- Tax year estimate (all properties): projected rent from lease dates, expenses or the £1,000 property allowance (whichever is bigger), tax at 20/40/45%, and a Making Tax Digital flag (£50k from Apr 2026, £30k from Apr 2027, £20k from Apr 2028, income before expenses; start date corrected in 2026-12-22.4). Checked on GOV.UK 30 Oct 2026. Not modelled: mortgage interest credit, other income, joint ownership, personal allowance.
- Delete all my data: More → Your data, typed DELETE confirmation; clears only the keys in `RentUKLib.DATA_KEYS` (other apps on the same github.io site are untouched), keeps the offline app cache.
- Calendar export: certificate renewal dates and open reminders as an .ics file with a 14-day alert.
- Tenant move-in pack: printable checklist (before move-in, move-in day, within 30 days), meters, keys, inventory and signatures; opens in a new window.
- Demo mode: open `index.html?demo` (or the link on the setup screen). Loads 3 made-up properties (great, fair and poor scores) into memory only; real saved data is never read or changed. Banner links back to the normal app.
- Accessibility pass (30 Oct 2026): all visible text on all four tabs and the setup wizard measured at WCAG AA contrast (4.5:1, 3:1 for large text) in demo mode; every input and button has a label; popups are proper dialogs (focus moves in, Tab stays inside, Escape closes, focus returns); visible yellow keyboard focus ring; skip link; one `main` landmark (removed a duplicate `#app` ID); tab and property buttons announce which is selected; respects "reduce motion"; 44px touch targets on phones. Not tested with a real screen reader (VoiceOver/NVDA).
- Installable app / PWA (4 Nov 2026): `manifest.webmanifest`, icons in `icons/` (redraw with `python3 scripts/make-icons.py`), splash screen, `sw.js` offline cache (bump `VERSION` on every release), `pwa.js` for install help and the update message. Service workers need https or localhost, so opening from a folder skips them. Tested in Chromium (Playwright): offline load including `?demo`, update message and reload, install button, iPhone hint (iPhone user agent only, not real Safari). Lighthouse 13.5 mobile: 99/100/100/100 (performance/accessibility/best practices/SEO). Lighthouse no longer has a PWA category; Chrome's installability check reports no errors.
- Redesign (5 Nov 2026): app-like shell with no page scrolling. Top bar (logo + property switcher), one screen at a time, bottom tab bar (Home, Checks, Money, More; Dates merged into Checks on 17 Nov 2026). Lists page with Back/Next (`pager()` sizes rows to the screen). All forms open as bottom sheets (`openSheet()`). Home: score hero, "Next up" (most urgent item), 4 tiles. Dates merges your reminders with certificate renewals and lease end; quick-add ideas when there is room. Money: Overview / Costs / Tax. First launch shows the sample dashboard (see Look). Checks & dates: the legal checks (light green when done, light amber when they need doing) then "Your dates" (own reminders, extra dates, lease end); certificate renewals and the standard gas/electrical/EPC/deposit reminders are hidden there because the check rows cover them. Look (revised 6 Nov 2026 to light): airy pale base with slowly drifting soft colour (lavender, mint, peach) behind white frosted-glass cards; floating tab bar and + button; one brand colour (indigo) and one warm accent. Home tiles are all sky blue; anything needing a look gets a solid amber warning badge (17 Nov 2026). The indigo score card sits at the bottom with the tagline "Your app. Your data. Your choice." underneath. Icons are crisp line icons in coloured rounded squares (no emoji). Tab bar icons are coloured per section; the open tab glows indigo to sky. First visit (nothing saved) opens this dashboard with sample data in memory, with a "Set up mine" link (`?setup`) that starts the real setup; the old welcome card now shows only if storage is blocked or setup is closed early.
- Robustness fixes (6 Nov 2026): open tabs stay in step after Delete all; tidier handling of imported text and saved data; confirmation before a restore replaces data.
- More (17 Nov 2026): four smaller sky tiles (Move-in pack, Your data, Feedback, About) plus a long indigo Helpful resources card (12 official GOV.UK, HMRC and HSE links, each checked live on 17 Nov 2026; re-check before releases).
- Ask (17 Nov 2026): centre tab in the bottom bar with the assistant's avatar (`icons/assistant.svg`, a free illustrated portrait, clearly an AI). Opens a full-screen chat. Chat works through the relay with no key needed. (Voice/video labels and the own-key option are gone: see later sections.)
- Chat relay (`relay/`, deployed 17 Nov 2026, at https://rentuk-chat.bimuti.com/ since 19 Nov 2026, via the Cloudflare dashboard, with the CEO's approval): a Cloudflare Worker that holds the owner's Anthropic key as a secret so users need no key. It accepts requests only from the RentUK site, fixes the model and prompt, limits sizes, rate-limits each visitor and never logs content. Tested with a stubbed Anthropic API (`tests/relay.test.js`). Request logs are off; rate limit about 10 per minute per visitor (approximate). Limits: 24 KB per request, 11 turns, earlier answers up to 8,000 characters, answers up to 1,500 tokens; the app sends only the last five exchanges and keeps answer text only. The owner's key was added by the CEO as a Cloudflare secret. Any change to the deployed relay needs the CEO's approval.
- Ask RentUK chat: always goes through the relay (the own-key option was removed on 19 Nov 2026 to follow the no-API-key rule; the Content Security Policy now allows only the relay). Only the typed questions go out, plus the open property's nation (shown under the chat box). The old share-scores box and `summary` are gone. Replies are shown as plain text, never as HTML.
- Unit tests: `npm test` (Node 20+, no packages), 31 passing on 6 Nov 2026.

## Product upgrade (18–19 Nov 2026, local commits, not yet pushed)
- Tabs: Home, Checks, Ask, Money, Property. Menu (☰, top right) holds Your data, resources, feedback, about/privacy.
- Data (localStorage keys): properties (now with `nation`, `pastTenants`, tenant deposit fields `depositAmount/Scheme/Ref/Received/Protected`, `rentDueDay`, `rentFrom`, compliance values date | true | 'na' | 'unsure' and `epcRating`), expenses (`issueId` links a repair cost), reminders, aobReminders (`propertyId`; empty = all properties), payments, issues, documents (list only). Document files live in IndexedDB `rentuk-files` (`files.js`); demo mode uses an in-memory file store. All new lists are validated in `validateBackup` and cleared by Delete all.
- `rules.js`: compliance rules per nation (England, Wales, Scotland, NI) with legal duty vs good practice, intervals, plain-English detail and official source URL; `VERIFIED` = 18 November 2026; `upcoming` lists announced changes not in force. Re-check against official sources before every release (research notes were in the session scratchpad, not the repo).
- Wording rule: never say a landlord is "compliant". Use "up to date (as recorded)", and keep "a guide, not legal advice". Statuses: Up to date, Expiring soon (60 days), Expired, Action required, Not applicable, Unable to verify. Only legal duties are scored; not applicable is excluded.
- Rent: `rentLedger` counts monthly dues from `rentFrom` (or lease start) to today or tenancy end and compares with recorded payments; payments pay off the oldest month first. Rent is presumed received on its due date (owner's request, 31 Dec 2026): `collectRent` adds a payment marked `auto` when the app is open on or after that date, never ahead of it, and `tenant.rentCollectedTo` stops rent marked "didn't arrive" being added back. Tenancies that existed before this start from the day they first load, so earlier arrears stay. A recorded payment replaces the presumed one for that month (`presumedFor`). Reports must say rent is presumed unless changed.
- Deposits: `depositCheck` caps (England 5/6 weeks, Scotland 2 months, NI 1 month, Wales none found) and deadlines (30 days; Scotland 30 working days, bank holidays not excluded; NI 28 days).
- Screens fit the phone: `fitList()` measures one draw with every row, picks one rows-per-page number and `pager()` uses it on every page (since 2026-12-21.9; the old per-page trimming made Next skip rows); re-fits on resize. Tested at 390x844 and 375x667 (all screens fit) and 320x568 (Home, Rent and Tax may scroll slightly).
- Tests: `npm test`, 80 passing on 19 Nov 2026 (new files: tests/compliance, deposit, documents, csv, review-fixes).
- Independent review fixes (19 Nov): tenancies without a tracking date start tracking on first load (no false arrears); rent changes keep a history; a fixed-term end does not stop rent (only End tenancy); Scotland deposit deadline from tenancy start; local dates not UTC; restore replaces all lists and removes orphan files; documents open in a new tab; preview says nothing is saved.

## Open gaps
- Browser smoke test and CI added 18 Dec 2026 (see batch 4 below). Not yet tested on a real iPhone or Android phone, or with a screen reader.
- `script.js` is one large file; splitting into modules is on the roadmap.
- Compliance rules for all four UK nations were last checked against official sources on 18 Dec 2026 (see rules.js and the batch 2 notes below for what could not be verified). Re-check weekly and before each release (owner rule, 18 Dec 2026).
- Reminder dates and compliance items are informational only; they are not legal advice on landlord obligations.
- Hosted on GitHub Pages since 5 Nov 2026, at https://rentuk.bimuti.com/ since 19 Nov 2026 (custom domain via the `CNAME` file; DNS on Cloudflare, proxied, SSL mode Full (strict); seen 18 Dec 2026). The old https://drasta26.github.io/rentuk/ address redirects there. Every push to `main` goes live.

## Foundation (applies to all of Asta's apps; adopted 1 Nov 2026)
Tagline: "Your app. Your data. Your choice."

The 3 USPs, which are non-negotiable:
1. **We never see your data.** Everything stays on the user's device. No accounts, no tracking, no tracking ads, nothing to breach. (The optional chat goes through the owner's relay; users need no AI key.)
2. **You own everything.** Your app, your data. Export, delete or take it anywhere. Open-source code anyone can check.
3. **Fair by design.** RentUK is free for everyone, with no paid tier (owner decision, 18 Dec 2026). Optional support on Ko-fi. No hidden charges or traps. Do not add Premium, paywalls or unlock codes unless the owner asks.

Build rules: local-first storage; no analytics, trackers, ad networks or data-leaking third-party scripts; never log prompts or user content; always offer export and delete-all; never commit secrets (scan history before any push); made-up sample data only; MIT licence unless Asta says otherwise; truthful privacy claims ("we never see or store your data" if text goes to an AI provider). No adverts. A later support button uses "Support", not "Donate", with the copy "Built by one. Funded by many." UK English. If a request conflicts with this foundation, say so and suggest a compliant alternative.
- Security and privacy (17 Nov 2026): Content Security Policy in `index.html` (scripts only from this site; network only to the relay and Anthropic), so never add inline `onclick` handlers or outside scripts. Privacy notice in the app (About → Read our privacy notice, and the chat footer) and in `PRIVACY.md`; keep both in step.
- Calm first look (19 Nov 2026, owner feedback "too clunky, cluttered, overwhelming"): first visit opens a one-button welcome page ("Get started", with "See an example first" linking to ?demo), not the sample dashboard (`isPreview` is now always false). Home shows only the most important task (all properties together) with one "Sort it" button, a "N more things to do" link that opens the full paged list (`homeList`), and a quiet three-figure summary (rent, repairs, checks). No This property / All toggle, no red titles. Keep Home this calm: one focus per screen.
- Landing (19 Nov 2026, owner rule): the first page must show the app before asking for anything. `welcomeScreen()` is a show-first landing: headline "Your rental, calmly in control.", three example cards that cycle (next task, rent paid, all clear), main button "Take a look" (opens ?demo, nothing saved), secondary "or set up my property". The home-screen "Add" bar waits until the visitor has left the landing page. Never go back to a setup-first first page.

## Safety batch 1 (18 Dec 2026, version 2026-12-18.1; from the independent review)
- Relay (`relay/worker.mjs`; live only after the CEO deploys it): takes chat messages only (the `summary` input is gone, so nothing from the caller reaches the system prompt); earlier answers must be plain text; fails closed with 503 if the `RATE_LIMITER` binding is missing; Anthropic errors come back as a bare 429 or 502; `https://drasta26.github.io` is no longer an allowed origin. Limits are 11 turns and about 10 questions a minute (earlier notes saying 30 turns or 6 a minute were wrong).
- App: Delete all waits for stored documents to be removed before reloading; the browser is asked once to keep the data (`navigator.storage.persist()`) after the first property is saved; a banner stays on screen while storage is blocked; chat errors never mention accounts or billing; the chat greets "UK landlords"; the share card and text say "checks score … as recorded".
- `.gitignore` also covers the current backup name (`RentUK backup*.json`).

## Rules and honest copy, batch 2 (18 Dec 2026, version 2026-12-18.2)
- `rules.js` re-checked line by line against the official pages on 18 Dec 2026 (`VERIFIED`). Changes: England's "Rental property registered" check (the register opened in the West Midlands on 15 Dec 2026; regional windows to 14 Nov 2027; landlords elsewhere mark it not applicable until their window opens); "ICO data protection fee" check in all four nations (yearly, can be marked not applicable); Awaab's Law consultation closes 31 Dec 2026; EPC C by 1 Oct 2030 with a £10,000 cap, not yet law; Scotland and NI wording and source links corrected (deposit, alarms, HMO, legionella, registration, notice to quit).
- Both new checks are legal duties, so they count in the score: an existing score drops until they are answered.
- Still could not verify on 18 Dec 2026: any NI legionella duty for home landlords (kept as good practice); NI longer notice-to-quit periods (consulted on, not in force); whether Wales has set a security-deposit cap (2019 guidance says no limit); GOV.UK shows "How to rent" as withdrawn in search but the page text read did not say so.
- The Checks screen says how old the rules are once the last check is more than 30 days ago (`rulesAgeDays`). A test fails if a line under `upcoming` has a date earlier than `VERIFIED`.
- Chat: the open property's nation is added to the first question sent (shown under the chat box and in the privacy notice). Nothing else is added.

## Fixes within the existing design, batch 3 (18 Dec 2026, version 2026-12-18.3)
- "Sort it" on overdue rent opens Money → Rent with the payment form ready (one month's rent filled in), whichever Money view was open last.
- One prompt at a time: Home's "Add to your home screen" card waits while a bottom bar (backup reminder, update) is showing. This also stops the Home task card being cut off on 320px phones.
- Setup wizard: "Not applicable" for the checks that allow it (tick box under a date; Yes/No buttons cycle No, Yes, N/A); heading says "Your checks score"; emoji replaced by the app's line icons.
- Smallest figures labels slightly larger (0.6–0.66rem to 0.68–0.72rem).
- No layout or look changes: owner rule (18 Dec 2026) is tidy-ups and fixes only, no redesign.

## Tests on every change and clean-up, batch 4 (18 Dec 2026, version 2026-12-18.4)
- `.github/workflows/tests.yml`: on every pull request and push to `main`, runs `npm test` then the browser smoke test. It deploys nothing.
- `npm run e2e` (`tests/e2e/smoke.mjs`): headless Chromium at 390x844 and 320x568 with the date fixed. Covers the landing page, the full setup wizard and reload, every tab in demo mode, Sort it on overdue rent, and the chat request body. Fails on any console error or any request to another site. Needs Playwright (`npm install --no-save playwright`, then `npx playwright install chromium`); `npm test` still needs no packages.
- Documents: "Save a copy" on the document sheet uses the phone share sheet (as the viewer already did), because iPhones ignore download links.
- Removed unused `.own-key` styles. Added `robots.txt` pointing at the sitemap.
- The "Voice and video chat" and "Premium" labels: see the Premium and voice section below.

## Backup password and guide pages (18 Dec 2026, version 2026-12-18.5; owner decisions the same day)
- Open costs page: the owner chose to drop the promise, so it is removed from the Foundation above. Do not promise one.
- Backup password (optional, off by default): Menu → Your data → "Save it with a password instead". AES-256-GCM with a PBKDF2-SHA-256 key (600,000 rounds), done on the device with Web Crypto (`lockBackup` / `unlockBackup` in `lib.js`). Restore spots a protected file and asks for the password. A forgotten password cannot be recovered, and the sheet says so. Ordinary backups are unchanged.
- Guide pages for search: `guides/` (index plus England, Wales, Scotland, Northern Ireland), built from `rules.js` by `node scripts/make-guides.js`. Re-run it after every rules change; a test fails if the pages are out of date. Plain HTML and `guides/guide.css` only, no scripts. Listed in `sitemap.xml`.

## Premium and voice chat (HISTORY ONLY: Premium and voice were removed later the same day)
- Premium is pay what you want. Since version 2026-12-18.9 it unlocks only with a signed code (see the Premium codes section below); the earlier on-trust button is gone.
- Premium features: Tax calculator (Money → Tax, locked until unlocked), Tax summary (`taxSummary` in `lib.js`, printable page of rent received and costs by category for the tax year plus the full-year estimate), Export for accountant, and voice chat.
- Voice chat (owner chose the free route): the phone's own speech tools, British English (`britishVoice()` prefers a woman's en-GB voice where the phone names one; quality depends on the phone). Microphone button beside Send and a "Read answers aloud" button in the chat header, both off until chosen. A sheet explains, before first use, that the browser may send speech to its maker (Apple, Google) to turn it into text; both privacy notices say the same. RentUK and the relay only ever receive the words as normal chat text. Not tested on a real phone.
- Not built: a realistic cloud voice and a video face. Both need a paid outside provider, the owner's account, a relay change and a privacy-notice change; the owner chose "free ones now" on 18 Dec 2026. The chat still shows "Video chat · Premium · coming soon".

## Relay live and visit counts (18 Dec 2026, version 2026-12-18.7; owner approved both)
- Relay: the batch 1 code (`relay/worker.mjs`, same bytes as `main`) was deployed through the Cloudflare dashboard on 18 Dec 2026, and `ALLOWED_ORIGINS` there is now only `https://rentuk.bimuti.com`. The binding is named `RATE_LIMITER`. Checked live from the site: a badly shaped chat is refused (400) and a real question is answered (200). The dashboard editor mangles typed code unless auto-closing brackets, auto-indent and suggestions are turned off in its settings first.
- Visit counts (owner chose "count at Cloudflare, no script"): the site was already behind the Cloudflare proxy, so Cloudflare's own dashboard (bimuti.com → Analytics) shows totals. No analytics script is in the app and none may be added. Both privacy notices now say that GitHub and Cloudflare deliver the pages and that Cloudflare counts visits. Corrected 22 Dec 2026 (version 2026-12-22.3, owner's yes): the notices say "We use the totals only and never try to find out who visited", because Cloudflare's dashboard also lists top visitor IP addresses; do not write "we cannot see who visited". The relay prompt says the same (owner's yes, 22 Dec 2026).
## Relay prompt refresh (18 Dec 2026; owner approved)
- `relay/worker.mjs` system prompt: law date now 18 December 2026; the England register is described as open (West Midlands first, windows to 14 Nov 2027); "no analytics code in the app" plus who delivers the site; tax calculator and summary named as Premium. `relay/system-line-for-dashboard.js` regenerated from it. Deployed through the Cloudflare dashboard the same day.

## Voice: a British woman's voice (HISTORY ONLY: voice was removed in version 2026-12-18.10)
- `pickBritishVoice()` tries named women's en-GB voices first (Google UK English Female, Serena, Kate, Stephanie, Martha, Sonia, Libby, Maisie, Hazel, Susan, any named female), never a known man's voice while another British voice exists, and waits for the voice list to load (`voicesReady()`), because browsers load it late and the first answer used to come out in the default man's voice.
- If the device has no British woman's voice, the chat says so once and how to add one (Accessibility → Spoken Content / Read Aloud → Voices → English (UK)). Web pages cannot ship their own voice; a realistic one needs the paid cloud route the owner deferred.

## Premium codes (HISTORY ONLY: removed in version 2026-12-18.11, everything is free)
- Owner rule: no trust-based unlock; a payer enters a code. No server: codes are ECDSA P-256 signatures made on the owner's computer (`node scripts/premium-codes.mjs init`, once, then `make [n]`). The private key lives in `~/.rentuk/premium-private-key.json`, never in the repo; `init` writes only the public key into `PREMIUM_PUBLIC` in `lib.js`. The owner ran `init` on 18 Dec 2026; the public key was released in version 2026-12-18.10.
- Code `RUK1-` + 95 characters: version, 32-bit serial, issue day, signature. No name or email. `checkPremiumCode` accepts spaces, line breaks or a whole `?unlock=` link. The app stores the code in `rentukPremiumCode` (not in backups; Delete all leaves it) and re-checks it on each start.
- A leaked code: add its serial to `PREMIUM_REVOKED` in `lib.js` and release. Serials and dates are logged in `~/.rentuk/premium-codes.csv`. A shared code keeps working until revoked; only a server could stop that, which the foundation avoids.
- Unlock links open in the browser, not in a home-screen app on iPhone (separate storage), so emails should give the code to paste too. See `PREMIUM.md`.
- Both privacy notices say Ko-fi shares the supporter's name and email, used only to send the code and reply, and that the code is checked on the device.

## Voice and video chat removed (18 Dec 2026, version 2026-12-18.10; owner: "remove the voice and video chat for now")
- Removed the microphone button, "Read answers aloud", the voice consent sheet, `pickBritishVoice`/`speak`, the "Video chat · Premium · coming soon" label, their icons and styles, and the voice lines in both privacy notices. The voice notes above are history only. Premium is now the tax calculator, tax summary and accountant export.
- To bring voice back later, see git history (PRs 16 and 19).

## Everything free, optional Ko-fi support (18 Dec 2026, version 2026-12-18.11; owner: "keep it free with Ko-fi fund if anyone willing")
- No Premium tier. Tax calculator, tax summary and the accountant export are free for everyone. Removed the Premium lock panel, labels, the signed-code system (`checkPremiumCode`, `scripts/premium-codes.mjs`, `PREMIUM.md`, its tests) and the Premium wording in the app, `index.html` meta, `README.md` and both privacy notices. The sections above about Premium and codes are history only.
- Support stays optional through the existing Ko-fi link (`SUPPORT_URL`, Menu → Support RentUK).
- The owner's old signing key in `~/.rentuk/` on their Mac is no longer used.
- Relay prompt (`relay/worker.mjs`) updated to say RentUK is free with no paid tier, and deployed through the Cloudflare dashboard on 18 Dec 2026 with the owner's approval (deployed code matches the repo; live answer checked).

## Daily rules watch (18 Dec 2026; owner: "app should update gov rules itself", "minimal time and effort")
- `.github/workflows/rules-watch.yml` runs `scripts/rules-watch.mjs` daily (~6am UK) and on demand (Actions → Rules watch → Run workflow, with a dry-run tick box).
- It fetches every `url` in `rules.js` plus two GOV.UK announcement feeds, keeps yesterday's text on the `rules-watch-state` branch (never deployed), and does nothing if nothing changed.
- On a change it asks Claude (`claude-opus-5-5`, secret `ANTHROPIC_API_KEY`) whether `rules.js` is now wrong. Edit needed: applies it, sets `VERIFIED`, rebuilds guides, bumps the version, runs `npm test` and opens a PR assigned to the owner. Unclear: opens an issue. No key: opens an issue listing the changed pages. Broken source links (404 or 3 failed days): one issue.
- It never pushes to `main`; the owner's merge is the approval. PRs opened by the workflow do not trigger the Tests workflow, so the PR body states the job's own `npm test` result and asks the owner to run Tests by hand on the branch (Tests has `workflow_dispatch`).
- Safety: the drafted edit is applied and run only if it changes data, never code (`codeShape` compares the file with strings, numbers, booleans, commas, comments and spaces removed). Anything else becomes an issue. Commands that load the edited file run with no tokens or keys in their environment. The SDK is pinned to an exact version. Keep `main` protected (pull request + Tests) so nothing can push to it directly.
- One-off owner settings: repo secret `ANTHROPIC_API_KEY`, and Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests" (without it the watcher opens an issue with a one-tap link instead).

## Second review fixes (18 Dec 2026, version 2026-12-18.12)
- England register: "not applicable" is remembered with its date (`compliance.naSince`) and asked again (status "unverified", with a note) each time another region's window opens (`naRecheck` dates in `rules.js`). N/A answers saved before this have no date, so they are asked again once.
- Checks added to the rules after a property was set up (`added` date on the item) get a one-line note on the Checks screen until answered.
- "Sort it" on a single expired, due or action-required check opens that check's form.
- Backup reminder waits for a real record (payment, cost, repair, document, tenant name, a second property) or a day after setup.
- Score shows "–" with "Nothing recorded yet" instead of 0 when no legal check is recorded.
- Home on small phones: the main task never shrinks (it scrolls instead); the topbar fits at 320px. Removed a broken CSS line that was swallowing the restore-guide styles.
- Your data → "Save all documents": every stored document to the share sheet (phones) or as downloads (computers). Documents are still not inside the backup file.
- iPhone/iPad in a browser tab: setup step 1 suggests adding to the home screen first, because Safari's data does not move into the home-screen app.
- Tax: "Mortgage interest" cost category, kept out of costs and given a simplified 20% credit (never combined with the £1,000 allowance); the rent projection runs until a tenancy is ended, not to a fixed-term end date (matches `rentLedger`).
- The app refuses to run inside another site's frame. Move-in pack footer names rentuk.bimuti.com. Dead code removed (`isPreview`, the no-relay chat branch, `showInstallBar`).

## Past tax years and HMRC boxes (21 Dec 2026, version 2026-12-21.1)
- Tax summary and Export for accountant ask which tax year when an earlier year has recorded rent or costs (`taxYearsWithData`, up to 7 years); otherwise they use the current year as before. Past-year summaries leave out the full-year estimate (it projects from today's tenancies).
- Cost categories map to HMRC SA105 boxes (`sa105Box` in `lib.js`), checked against the 2025-26 SA105 form and notes on GOV.UK on 21 Dec 2026 (`SA105_VERIFIED`). New categories: `rates` (24), `fees` (27), `replacement` (36). Existing keys are unchanged, so saved costs keep working; unknown keys go to box 29. Utilities in box 28 is our reading (services for tenants, PIM2076), not stated in HMRC's notes. Re-check the boxes each April when HMRC publishes the new form.
- The CSV has a new last column "SA105 box" (rent = 20). The tax summary opens with a per-box table for all properties.

## Making Tax Digital do-it-yourself steps (21 Dec 2026, version 2026-12-21.2)
- Money → Tax note has "How to do it yourself" (`mtdSheet`): 4 steps (check if you need it, pick HMRC-recognised software that imports a spreadsheet, sign up, export and import each quarter). RentUK files nothing with HMRC and must never claim to.
- Checked on GOV.UK 21 Dec 2026: thresholds £50k (2024/25 income, from Apr 2026), £30k (2025/26, from Apr 2027), £20k (2026/27, from Apr 2028), income before expenses, own share if joint; HMRC provides no software; CSV import/export counts as a digital link, copy-paste and retyping do not; quarterly deadlines 7 Aug, 7 Nov, 7 Feb, 7 May; tax return by 31 Jan. Never name a product: link HMRC's software finder only. Not checked: which products import RentUK's CSV.
- MTD totals (same day): "Save MTD totals (Excel file)" in `mtdSheet` → `exportMtdTotals`. Sheet 1 has only Category/Amount rows in HMRC's quarterly category names (`MTD_ROWS`, from the MTD quarterly update direction), year to date; sheet 2 Notes (period, joint-owner warning, a single expenses total for tools that want one). Replacing domestic items (box 36) is left out of the totals because it is not a quarterly category. `.xlsx` because aligned.tax takes only xlsx, and AATAX and flonancial also take it (vendor sites, 21 Dec 2026). `buildXlsx` writes it with no library (stored zip, shared strings); read back fine by openpyxl, SheetJS, ExcelJS and LibreOffice. Not tested in any MTD product.

## Search visibility (21 Dec 2026, version 2026-12-21.4; owner approved merge 21 Dec)
- Home: title and meta description shortened to fit Google (keywords: free UK landlord app, rent, gas safety, EICR, EPC, deposit); static fallback has a keyword h1 and links to every guide; JSON-LD is WebSite + Organization + WebApplication; scripts load with `defer` (Lighthouse mobile performance 93 to 100, LCP 2.6 s to 1.1 s locally).
- Guides (generated, `node scripts/make-guides.js`): titles under 65 characters, descriptions 70-170, og:url, Twitter card, Article + BreadcrumbList JSON-LD with `dateModified` from `VERIFIED`, footer links to every nation. The only script tag allowed on guide pages is JSON-LD (test enforces it). Guide CSP allows `connect-src 'self'` only so Lighthouse can read robots.txt.
- Menu → Helpful resources lists the four RentUK checklists first. `404.html` (noindex) links to the app and guides. Update `sitemap.xml` lastmod when pages change.
- After merge: submit or re-submit the sitemap in Google Search Console (the site is verified by the `google…html` file) and, optionally, Bing Webmaster Tools.

## Ko-fi at grateful moments (21 Dec 2026, version 2026-12-21.5; owner: "go" on the launch plan)
- After a report, move-in pack or tax summary opens, a small thank-you card under the document offers "Support RentUK" (Ko-fi) and "Tell me one thing" (prefilled email). Screen only, hidden when printing; never in demo; at most once a week (`thanksDue`, key `rentukThanksAt`, cleared by Delete all). Never a pop-up, never on first visit.
- Menu → Feedback: "Email us" now opens a prefilled email asking "What nearly stopped you using RentUK, or what would you add?". Label unchanged, so the relay prompt and privacy notices still match.
- Guide pages: one quiet Ko-fi line in the call-to-action box.

## Plain "no account, no copy" warning (21 Dec 2026, version 2026-12-21.2; owner asked for it spelled out)
- Setup step 1, the backup reminder bar, Menu → Your data, the in-app privacy notice, `PRIVACY.md` and `README.md` now say plainly: there is no account and no copy anywhere else, so deleting the app, clearing browser data or losing the device loses the data unless a backup was saved.
- Automatic backup or sync is not built; options were put to the owner for a choice first.

## Easier backup, no sync (21 Dec 2026, version 2026-12-21.6; owner asked for it; builds on PR 30)
- Computers (only where `window.showSaveFilePicker` exists, i.e. Chrome/Edge desktop; hidden everywhere else and in demo): Menu → Your data → "Back up automatically to a file". The landlord picks a file, ideally in an iCloud Drive, OneDrive, Dropbox or Google Drive folder so it also gets a cloud copy. RentUK sends nothing anywhere; no new network hosts; CSP unchanged.
- The file handle is kept in IndexedDB (`rentuk-files`, key `setting:auto-backup`). After each `saveData()` (debounced 2 s) `writeAutoBackup()` writes `backupJson()` (the same JSON as `exportData()`), then `rememberBackup()`; time in `rentukAutoBackupAt` (in `DATA_KEYS`). Never writes with no properties, so an empty app can't overwrite a good backup. Delete all stops it first and its `clear()` forgets the handle.
- On start, if permission is not "granted", one bar "Resume automatic backup" (needs a tap; `requestPermission` needs a user gesture). At most once per session (`auto.asked`). A failed write with lapsed permission shows the same bar (still once).
- Your data shows "Auto-backup on: [file], last saved [time]" or "paused" with Resume, plus "Turn off automatic backup". Documents are not included (same as normal backups); the sheet says so.
- Logic in `lib.js`: `autoBackupState`, `autoBackupShouldWrite`. `backupDue` is now weekly (`BACKUP_EVERY_DAYS = 7`, was 30), keeps the 7-day "Later" snooze and the `worthBackingUp()` wait, and takes a 5th argument: no reminder while auto-backup is on and working. Phones keep the one-tap "Back up" (share sheet).
- Tests: `tests/auto-backup.test.js`; e2e uses a real Origin Private File System handle in place of the picker (the real picker needs a person). Not tested in a real Chrome/Edge picker with a real cloud-drive folder.

## Bimuti link and llms.txt (21 Dec 2026, version 2026-12-21.7; owner asked from the Bimuti SEO thread)
- `llms.txt` at the root: plain summary for AI search tools. Keep it in step with the app's promises.
- Link back to https://bimuti.com/ (owner: not visible on the app itself) in the static fallback in `index.html`, and the guide footers (`make-guides.js`). JSON-LD Organization has `parentOrganization` Bimuti.

## Fixes from the 10-landlord test (21 Dec 2026, version 2026-12-21.9)
- Next no longer skips rows: rows per page are the same on every page of a list. Never fit rows page by page again. Lists of more than 10 pages show "Page x of y" instead of dots. On short phones the notes under a list may scroll, but Next stays clear of the tab bar and the + button.
- Checks with `perTenancy: true` in `rules.js` (deposit, alarms, Right to Rent, tenant papers) go back to "not recorded" when a tenancy ends (`endTenancy` in `lib.js`). Set the flag on any new per-tenant check.
- Tax estimate adds up past and current tenancies (`tenanciesOf`, `rentalEstimate`). Rent a former tenant still owes stays on Home (`pastArrears`) until paid or "Stop chasing" (`settled` on the past tenancy). Payments for a former tenant carry its id in `tenancyId`, so they never count towards the next tenant.
- "Sold or no longer let?" on the property details sheet sets `letEnded` (a date): the property leaves Home, checks and calendar but its records stay in the tax figures. It can be let again. Deleting is still possible and its warning points here.
- "Restore a backup" is on the first screen. The demo no longer offers restore, and "restored" shows only when the data was saved.
- New tests: `tests/tenancy-end.test.js`, and smoke steps that walk every list with Next at five screen sizes for all four nations.
- The backup reminder bar covering Next and + was fixed in 2026-12-22.4.

## Update button (22 Dec 2026, version 2026-12-22.1; owner: "the update button isn't appearing. That should appear")
- Since 19 Nov 2026 updates had loaded silently, with no button. That reload could also interrupt the setup wizard or the chat, and a phone app kept open in the background could stay on the old version after one missed reload.
- Now: the new version downloads by itself, then "A new version is ready" with an Update button. It waits while any form, the wizard or the chat is open, or another bar is showing. Ignored or dismissed, it loads next time the app is returned to. If the page already loaded the new files (a fresh start while online), no bar is needed.
- `pwa.js` compares its own `?v=` tag with the service worker's `VERSION` (message `VERSION`). Phones on 2026-12-21.9 or older update the old silent way once more; the button shows from the release after this one.
- Menu → Why RentUK? shows the version and "Check for updates".
- Test: smoke step "a new release shows the Update button". Not tested on a real iPhone.

## Uploads fill in the records (22 Dec 2026, version 2026-12-22.2; owner asked for it)
- Add a document (`docSheet`) reads the file on the device and fills in the form; the landlord checks it and taps "Save and update" once. Never save a read figure without that tap: a misread amount would land in tax and rent records.
- Goes to (`DOC_GOES`): invoice or insurance → Costs (or finishes a chosen open repair, which owns its one cost); rent payment → Rent; gas, EICR or EPC → that check's date (and EPC rating); deposit certificate → the tenancy's deposit fields. Tenancy agreements and agent statements are only filed. Also opened from "Add a cost" and "Record a payment".
- Held back by default (box unticked, with a note): same amount within 7 days for that property, a check older than the one recorded, an EICR that says unsatisfactory, an agent statement. The property switches only when exactly one property's postcode is on the paper.
- `reader.js`: `understand()` is plain logic (tests/reader.test.js); `readFile()` uses pdf.js for PDFs with text and Tesseract (English) for photos and scans, all self-hosted in `reader/` (sources and licences in its README). About 9 MB, loaded only on first use, kept by `sw.js` in `rentuk-reader-1` across releases. No CSP change, no new hosts, nothing sent. Never send a document to the relay or any AI service without the owner's yes and a privacy-notice change.
- Costs and payments filled in this way carry `docId` ("See the document"); it survives backup and restore, though the files themselves are still not in the backup.
- Limits: needs Safari/iOS 16.4+ or a current Chrome, Edge or Firefox (older: fill in by hand). HEIC photos open on Apple devices only. Handwriting and crumpled receipts often fail. Tested in Chromium with made-up files, not on a real phone.

## Fixes from the second 10-user test (22 Dec 2026, version 2026-12-22.4)
- Making Tax Digital: the start date comes from the tax year of the income (`mtdFor` in `lib.js`): over the limit in year Y means 6 April Y+2, so 2026/27 income is £20,000 and April 2028. Never pick the date from the size of the rent.
- Uploads: a mortgage statement fills in the interest only (blank if the paper isn't clear), a refund or credit note is only filed, and an electrical report's own "next inspection" date is read.
- `compliance.eicrNext`: optional sooner date for the next electrical test, used only when it falls between the check and the five-year limit. Cleared when the check is cleared or a new one is entered.
- Setup refuses a last-check date in the future.
- Rent paid up to 31 days before a tenancy starts counts towards it (`countsFrom`, `currentLedger`), unless tracking began part way through the tenancy, the tenant before was still there, or they still owe rent. Use `currentLedger(p, …)` for the current tenant, never `rentLedger` on its own.
- Move-in pack: the alarm test is never ticked in advance; it has to be done on the day.
- Bottom bars set `--bar` (their height), which lifts the + button and the end of lists. No look change when no bar is showing.

## Rent increase helper (22 Dec 2026, version 2026-12-22.5)
- Money → Rent → "Raise the rent" (`raiseRentSheet`), England only. `earliestRentRise` in lib.js takes the latest of: notice day plus 2 months, tenancy start plus a year, last increase plus a year; then the next first day of a rental month. Numbers and sources are in `RENT_INCREASE` (rules.js), and its GOV.UK page is watched daily.
- The law's test is 52 weeks (53 in some years, to stay near the anniversary of the first increase). RentUK uses a full year, which is never earlier. Do not shorten it to 52 weeks.
- It only adds two dates (last day to give the notice, new rent starts). It never sends a notice, fills in the official form, or changes the recorded rent: the landlord does that under Money → Rent → Edit rent amount once the new rent applies, because a tenant can challenge it.
- Not covered: Wales, Scotland and Northern Ireland (different rules), rent not paid monthly, and whether the new rent is a fair market rent.

## Edit the rent amount (22 Dec 2026, version 2026-12-22.6; owner could not change the rent)
- Cause: setup saves the rent with no tenant name, and the tenancy sheet then refused every save until a name was added. Now a name is needed only when there is no rent, or to replace one already saved.
- Money → Rent → "Edit rent amount" (all nations) opens the tenancy sheet on its Rent tab. The old way still works: Property → Tenant → "Edit tenant and rent" → Rent.
- `changeRent` in `lib.js`: a new amount counts from its date and replaces later entries. Changing only the date moves the last change. To fix a wrong amount, pick the date the right one began.
- "Record a payment" fills in the rent in force today, not a future one.

## Five-landlord test, two rounds (22 Dec 2026, version 2026-12-22.7; owner asked for test, fix, repeat; no design changes)
- Deleting a payment, cost, repair or date asks first (`confirmDelete`); Cancel reopens the form. Never delete on one tap.
- Rent due today shows amber "due today" and is overdue from the next day (`dueToday` and `overdue` from `rentLedger`; `arrears` is still the sum of both). Nothing is due before the tenancy starts (`rentFromOf`).
- "I'm fixing a wrong amount" on the Rent tab uses `correctRent` (replaces the amount for its whole time); a real change still uses `changeRent`. Show the rent in force with `rentAt(t, today)`, never `rentAmount`, which can be a rise that has not started. `nextRent` gives a planned change.
- Correcting the tenancy start also moves the tracking date and due day when they came from it. Rent can't be saved blank. The rent tab asks only for amount and due day (owner, 2 Jan 2027): no tracking or "applies from" dates. A changed amount counts from today; "The old amount was a mistake" shows only once the amount is changed.
- A tenancy ended by mistake can be brought back (`reopenTenancy`) until someone new moves in. `endTenancy` keeps the per-tenant checks on the past tenancy (`checks`) and keeps an existing tenancy id. An end date before the start is refused.
- Costs, payments and repairs can be moved to another property (`moveField`, `moveTo`); an attached document moves too. A repair and its cost stay in step both ways.
- Costs: more than £0, rounded to pence, not in the future. A deposit check goes back to "not recorded" when a deposit is added after "none", or its protected date is removed.
- Dates that belong to every property are listed once on Home ("All properties"); equal-priority tasks are in date order.
- Tax estimate uses each rent only for the days it applied. The property report leaves mortgage interest out of costs, as the tax summary does. The tax help says Scottish rates differ and that higher property rates are planned from April 2027 (GOV.UK, not used in the sums).
- Phone Back button: one history entry is held while something is open (`LAYERS`, `holdBack`). Add any new full-screen view to `LAYERS`.
- Closing setup keeps the answers in memory until it is finished or the page closes. An EPC with no rating says "add its rating". Two phone numbers give Call and Text for each (`phonesIn`).
- `SHARD=1/4 npm run e2e` runs a quarter of the smoke steps, so four can run side by side.
- Not tested on a real phone. Known gap: at double-size text some rows are still cramped.

## Repeating costs (22 Dec 2026, version 2026-12-22.8; owner said yes to building it)
- Add or edit a cost → "Repeats" (every month, every 3 months, every year). When a date arrives the cost is added the next time RentUK is open, with the same amount, and the Costs screen says how many were added. Never add a cost ahead of its date: the tax figures hold only costs up to today.
- No new storage key. The newest cost of a series carries the plan (`repeat`, `nextOn`, `repeatDay`); `series` links them (`addDueRepeats`, `setRepeat`, `removeCosts` in `lib.js`). Copies have the id series + date, so the same one is never added twice.
- Changing the newest one changes future ones. "Do this to all N of these costs" applies a change or a delete to the whole series. Deleting only the newest keeps the repeat going; "Never" stops it. A repair's cost never repeats. "Sold or no longer let?" stops them.
- `catchUp()` runs after loading and restoring, and when the app is reopened on a new day with nothing open. It may save every list, so call it only after all lists are loaded.
- The full-year tax estimate still counts only costs recorded so far, not repeats to come.

## Layout check (22 Dec 2026, version 2026-12-22.9; owner sent a screenshot of a squashed note in PeMA and asked for every app to be checked; no redesign)
- Every screen, form and empty state was looked at by eye at 402x688 (the owner's iPhone browser with its bars showing), 375x553, 320x568 and with larger text. Do this again after any visual change: automated size checks miss squashed or uneven things.
- Forms: `pinEnds` adds `.scrolls` when a form is taller than the screen, which keeps its title and buttons in view. `focusAtTop` opens every popup at its top; if the first control is further down, the close button gets the focus.
- Dates: `ukDate` joins day, month and year with non-breaking spaces (`NB`), so a date never splits over two lines. Use `plainDate` for text saved to a record or a file. Tests on dates in the page need `\s`.
- `html.has-bar` is on while a bottom bar shows; on short phones it hides the tagline and the Tax + button so nothing is covered.
- Lists show dots up to 7 pages, then "Page x of y".
- "Add to your home screen" does not show in the demo. The move-in pack says "expired" for a check that has run out, never "valid until" a past date.
- Known: on 320-wide phones and with larger text, Home, Rent and Tax scroll a little. Not tested on a real phone.
