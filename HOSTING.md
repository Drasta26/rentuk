# Hosting RentUK on GitHub Pages (live since 5 Nov 2026)

Status, 6 Nov 2026: the repo `Drasta26/rentuk` is public and Pages is switched on (branch `main`, root). Every push to `main` goes live, so each push needs the CEO's explicit yes.
The steps below are kept as the record of how it was switched on, and for switching off or moving.

## Why GitHub Pages
- Free, https by default (phones need https to install an app and run it offline).
- Only serves the app's files. Your data never leaves your device. No accounts, no analytics code. (Since the site moved behind Cloudflare, Cloudflare's dashboard counts visits; we use the totals only.)
- Address: `https://rentuk.bimuti.com/` (custom domain since 19 Nov 2026; `https://drasta26.github.io/rentuk/` redirects there).

## Before switching on (checks)
1. `npm test` passes.
2. Secret scan of the full git history is clean (done 4 Nov 2026; repeat before switching on).
3. Bump `VERSION` in `sw.js` for each release so phones get the update message.
4. Note: GitHub (Microsoft) can see visitor IP addresses in its server logs, as any host can.
   Our privacy wording stays true: *we* never see or store your data.

## Switch on (needs CEO approval — publishes the app)
Option A, website (simplest):
1. GitHub → `Drasta26/rentuk` → Settings → Pages.
2. Source: "Deploy from a branch". Branch: `main`, folder: `/ (root)`. Save.
3. Wait 1–2 minutes; the address appears at the top of that page.
4. Tick "Enforce HTTPS" if shown.

Option B, command line (Claude can run this only after approval):
```bash
gh api -X POST repos/Drasta26/rentuk/pages -f "source[branch]=main" -f "source[path]=/"
```

## After switching on (checks)
1. Open the address on a computer: app loads, no console errors.
2. iPhone (Safari): Share → Add to Home Screen; open it, turn on Airplane mode, reopen. Should work.
3. Android (Chrome): "Install app" button appears; install; test offline.
4. Push a small change with a new `VERSION`; confirm "New version available" shows.
5. Re-run Lighthouse against the live address.
6. Add the address to README and the repo's "Website" field (needs approval: public change).

## To switch off
Settings → Pages → Unpublish site (or `gh api -X DELETE repos/Drasta26/rentuk/pages`). Needs approval.

## Later (optional)
- Your own domain (e.g. rentuk.co.uk): add a `CNAME` file and DNS records. Costs the domain fee only.
- Moving the app files into a `docs/` folder is not needed.

## Protect `main` (owner, 2 minutes; recommended 18 Dec 2026)
Every push to `main` goes live, and the daily rules watch holds a token that can push. Branch protection makes a pull request plus a green Tests run the only way in:
1. GitHub → `Drasta26/rentuk` → Settings → Branches (or Rules → Rulesets) → Add rule for `main`.
2. Tick "Require a pull request before merging" and "Require status checks to pass", and pick the `test` check (from the Tests workflow).
3. Tick "Do not allow bypassing the above settings" if you want it to apply to admins too (you can still merge your own PRs once Tests pass).
4. Save.
