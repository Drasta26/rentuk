# Premium codes: how to issue them

Premium is pay what you want. A supporter pays on Ko-fi, then you email them a Premium code. The app checks the code on their device; nothing is sent to us.

## Once: make your key (on your Mac, in this folder)
1. `node scripts/premium-codes.mjs init`
2. This saves your secret key in `~/.rentuk/premium-private-key.json` and writes the public key into `lib.js`.
3. Run `npm test`, bump the version (`sw.js` and the `?v=` in `index.html`), commit `lib.js` and release.
4. Back up `~/.rentuk/` somewhere private (for example an encrypted USB stick). Never commit, email or paste the key. If someone gets it, they can make codes; run `init` again on a new folder to replace it (old codes then stop working).

## Each supporter
1. `node scripts/premium-codes.mjs make` (or `make 5` for five).
2. Email them the code and the link it prints, for example:

> Thank you for supporting RentUK. Your Premium code is:
> RUK1-…
> Open RentUK, go to Money → Tax → Unlock Premium, paste the code and tap Unlock. Or tap this link on the same phone: https://rentuk.bimuti.com/?unlock=…
> If you added RentUK to your home screen on an iPhone, open it from there and paste the code (the link opens Safari instead). Enter the code on each device you use.

## A code shared publicly
Find its serial in `~/.rentuk/premium-codes.csv` (or ask the supporter), add the number to `PREMIUM_REVOKED` in `lib.js`, and release. Send the supporter a new code.
