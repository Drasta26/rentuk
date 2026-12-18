# RentUK chat relay

Live at https://rentuk-chat.bimuti.com/ since 19 Nov 2026 (first deployed 17 Nov 2026 at rentuk-chat.rentuk.workers.dev through the Cloudflare dashboard, with the CEO's approval). The dashboard copy is the same code with each statement on one line; request logs are off and the rate limit is set as a dashboard binding.

Lets app users chat without their own Anthropic key. The owner's key is stored as a Cloudflare secret and is never in the app, this repository or the browser.

## What it does
- Accepts chat requests only from the RentUK site (`ALLOWED_ORIGINS` in `wrangler.toml`).
- Fixes the model, the system prompt and the answer length; users cannot change them.
- Limits each question to 2,000 characters and each request to 11 turns (the latest question plus five earlier exchanges). Earlier answers must be plain text.
- Rate-limits each visitor to about 10 questions a minute (approximate, per Cloudflare location).
- Never logs or stores questions or answers.
- Takes nothing but the chat messages: the app cannot add to the system prompt.
- Fails closed: if the `RATE_LIMITER` binding is missing, it answers 503 and calls nobody. Check the binding exists (with exactly that name) before deploying.
- On an error from Anthropic it returns only a status (429 or 502), never Anthropic's error text.
- Uses prompt caching (`cache_control: { type: 'ephemeral' }`): within a chat, follow-up questions re-read the system prompt and earlier turns from Anthropic's cache at about 5% of the input price. A one-question chat costs about 25% more on its input (the cache write), which is a fraction of a penny; output, not input, is most of the cost.
- Sends `fallbacks: 'default'` (beta header `server-side-fallback-2026-07-01`): if the model declines a question, Anthropic re-runs the same request on its default fallback model, billed at that model's rates, so the visitor still gets an answer.

The site check stops other websites, not scripts that fake the origin, so the spend limit below is the real cost control.

## Deploying again (each step needs the CEO's approval)
1. In the Anthropic Console, create a key just for RentUK and set a monthly spend limit on it.
2. Sign in to Cloudflare (Workers free plan to start; whether rate limiting is included in the free plan is not stated in Cloudflare's docs, so check).
3. From this folder: `npx wrangler deploy` (Wrangler 4.36.0 or later).
4. Add the key yourself: `npx wrangler secret put ANTHROPIC_API_KEY` and paste it when asked. Never put it in a file.
5. Put the Worker's address in `CHAT_RELAY` in `script.js`, update the privacy wording (questions pass through our relay, which never stores them), test, then push.

## Tests
`npm test` runs `tests/relay.test.js` against a stubbed Anthropic API.
