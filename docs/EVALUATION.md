# Evaluating generation quality

This repo has 865 tests, and **none of them touch a real model** — every test mocks
`generateRawCompletion`. That is the right trade for a fast deterministic suite, but it means a
green build proves the plumbing, not the output. Sprint 2's central claim ("staged generation
produces better lessons on weak models") has therefore never been measured. This document is how
to measure it in about twenty minutes.

## Run the A/B

Prerequisites: a reachable provider and one source article saved as a text/markdown file.

```powershell
$env:LIVE_AB='1'
$env:AI_PROVIDER='ollama'
$env:AI_MODEL='qwen2.5:7b'
$env:AI_BASE_URL='http://localhost:11434/v1'
$env:ARTICLE_FILE='article.md'
$env:AB_LESSONS='2'
npx vitest run src/engine/liveAbCheck.test.ts
```

The file is skipped unless `LIVE_AB=1`, so it never runs in the normal suite and never makes a
network call by accident.

## What it reports

One shared plan, then both modes generate from it, so generation mode is the only variable:

| Column | Meaning |
|---|---|
| `ok` | the path produced a lesson at all |
| `sec` | wall time — staged costs more |
| `words` | length of the first lesson |
| `headings` | structure count; a collapse here means the prose came out as one wall |
| `widgets` | widget types produced, in order |
| `unplaced` | widgets declared but never referenced in the markdown — the failure a reader sees as dead text |
| `error` | truncated message if the path failed |

It writes `ab-results/single.json` and `ab-results/staged.json` (gitignored) so you can read both
lessons side by side.

## The judgement that only a human can make

Metrics will tell you staged is slower and probably more structurally valid. They cannot tell you
which lesson you would keep reading. For each first lesson, ask:

1. **Would I keep reading this?** Pick one. This is the actual measurement.
2. Does the explanation build on the previous lesson, or re-explain it?
3. Are the analogies specific, or filler ("in today's fast-paced world")?
4. Does the quiz have answers that are actually correct?
5. Does every widget render, and does the diagram's flow read left to right?
6. Would a 3B model produce something acceptable, or is the honest tier 7B?

## What to do with the answer

- **Staged wins on quality, at a tolerable cost** → make `useStagedGeneration` the default and
  remove the flag.
- **Tie** → keep it opt-in and say so in the README; do not advertise it as better.
- **Single wins** → the pipeline is overhead; keep S1 for the resume journal and the widgets gate,
  and stop presenting staged mode as a quality feature.

Record the outcome here rather than in your head, otherwise the same argument gets re-litigated
every few months:

| Date | Model | Article | Winner | Notes |
|---|---|---|---|---|
| | | | | |
