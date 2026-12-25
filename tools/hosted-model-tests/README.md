# Hosted-model rerank tests (durable; never keep only in /tmp)

Method: local v5.2 top-10 candidates (gen-cands.mjs, must match live
top-3s), truncated 280 chars, Arabic prompt: analyse meaning/implication/
direction in one line, pick best 3 that genuinely comment on meaning,
JSON only, temperature 0.2. Keys via dynamic_credentials surrogate only.

## 2026-12-25 results (8 diagnostic texts)
- Groq qwen/qwen3.8-27b: 8/8 ok, meaning excellent, choices deeper than
  local; weak only where candidate ceiling weak (ahbab, makruh).
- Gemini gemini-3.5-flash-lite: 8/8 ok (~7s each), meaning excellent,
  choices similar to Groq. Free quota reportedly ~500/day.
- Gemini gemma-4-31b-it (same key): quality comparable WHEN it answers
  (salam: best [1,10,4], same trio as flash-lite [1,4,10], meaning
  excellent) but operationally weak that day: 5/8 HTTP 503 "high demand",
  successes took 33-148s, and it thinks first (~1,700 thought tokens) so
  maxOutputTokens 700 truncated before any JSON; needs 4000 + filtering
  thought parts. Free quota reportedly ~14,400/day, 30/min.
  Decision: cascade overflow layer after flash-lite+groq (90s timeout),
  NOT first — a 1-2 minute wait then 503 would hurt visitors. Its value
  is quota insurance once flash-lite's ~500/day is spent.
- Google AI Pro does NOT raise Gemini API quota; API tiers are separate.
