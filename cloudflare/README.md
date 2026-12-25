# ask-rafii-proxy — cascade Worker (not yet deployed)

Layers, in order, each skipped if its secret/binding is absent:
Gemini `gemini-3.5-flash-lite` → Groq `qwen/qwen3.8-27b` →
Gemma `gemma-4-31b-it` overflow → Cloudflare Workers AI
`@cf/google/gemma-4-26b-a4b-it` (standalone layer only; no shortlist
step — it added up to 6s and phone connections dropped, 2026-12-25) →
OpenRouter `google/gemma-4-31b-it:free`. If all fail the page keeps its
local v5.2 results. 60 hosted questions/day/visitor cap during Ibrahim's
testing phase — lower to 30 or less when published to people (his order
2026-12-25). Owner exemption: secret `OWNER_TOKEN`; a request with
matching `x-owner-token` header (page stores it from a one-time
`?owner=TOKEN` link in localStorage `rafii-owner`, then strips the URL)
has no cap and is never counted.

Async jobs: POST returns `{pending:true,job:id}` immediately for
non-exact questions; the cascade runs in `ctx.waitUntil`, result in KV
`job:<id>` (TTL 600s); page polls `GET ?job=<id>` every 2s (90s cap).
Exact repeats answer instantly on POST. No long-held phone connection.

Lesson memory (KV `LESSONS`, index of last 1,000): every answer is kept
as its own lesson (visitor text, meaning, chosen quotations verbatim,
source layer, timestamp) — clusters accumulate, nothing is overwritten.
Identical repeat answers instantly with no quota. A similar question
with quota seeds the strong model with previous answers and instructs
it to expand beyond them; previous quotations also join the candidate
pool even if the local top-20 missed them (returned to the page in
`extra`). With quota exhausted, the answer merges similar lessons:
union ranked by similarity/frequency, diversified across chapters,
rotated, never one previous trio verbatim when the union offers more.
Lessons are also the retraining material for the local engine.

## Deploy (Ibrahim, once — keys never go in chat or files)
Dashboard route: dash.cloudflare.com → Workers & Pages → ask-rafii-proxy →
Settings → Bindings: add Workers AI binding named `AI`; add KV namespace
binding named `LESSONS` (create namespace `ask-rafii-lessons` first).
Settings → Variables and Secrets: add secrets `GEMINI_KEY`, `GROQ_KEY`,
`OPENROUTER_KEY`, `OWNER_TOKEN` (paste each key from its provider console), and delete
the old `CHATANYWHERE_KEY` secret. Then Edit code → paste `worker.js` →
Deploy. (The old ChatAnywhere proxy code is replaced entirely.)

Wrangler route: `cd cloudflare && wrangler kv namespace create LESSONS`
(paste id into wrangler.toml), `wrangler secret put GEMINI_KEY` (repeat
for GROQ_KEY, OPENROUTER_KEY), `wrangler deploy`.
