---
trigger: always_on
description: Two-hat orthogonality, disjoint subagent ownership locks, D1-D6 verification gates, truthful ledger maintenance, and atomic commit/backfill workflow.
---

# 03 — Atomic Flow, Ownership & Governance Protocol

## 1. Two-Hat Orthogonality & Engineering Integrity
- Separate **logical abstraction / behavior changes** from **physical file moves / renames** into distinct tasks and commits whenever feasible.
- Reuse existing canonical primitives listed in root `AGENTS.md` before introducing new helpers.
- NEVER weaken, delete, or skip existing test assertions to make a gate pass.
- NEVER silence TypeScript errors with `as any`, `@ts-ignore`, or broad `eslint-disable` escapes.
- NEVER fabricate command outputs, benchmark numbers, audit verdicts, or Git commit SHAs. Record exact empirical output verbatim.

## 2. Disjoint File-Ownership Locks & Peer Coordination
Multi-agent waves assign **strictly disjoint** `OWNED_FILES` and `FORBIDDEN_FILES` per specialist role (`architecture-planner`, `context-governance-architect`, `backend-core-engineer`, `ui-ux-stitch-engineer`, `ai-synergy-engineer`, `independent-qa-critic`, `release-git-operator`):
- Touch ONLY files listed in your task's `OWNED_FILES`.
- If a change requires editing a file owned by another role or in `FORBIDDEN_FILES`, STOP and coordinate via `send_message` before modifying anything.
- Do not touch unrelated uncommitted user edits in the working tree.

## 3. Global D1–D6 Verification Gates
Every implementation wave must pass the applicable subset (full D1–D6 at phase exit and final release):
- **D1 — Dedicated Unit Tests**: New tests covering every added contract, edge case, error path, and boundary condition.
- **D2 — Differential Equivalence**: Prove parity where behavior migrates (e.g., `pele-diagrams` vs `agy-pele` CLI, legacy `sidecar_data` → `${PLUGIN_DATA}` read-only migration, `src/preview/server.ts` parity).
- **D3 — Zero-Compromise Existing Test Regression**: Existing suites (`tests/core.test.ts`, `tests/cli.test.ts`, `tests/mcp-sidecar.test.ts`) pass unmodified (except intentional contract updates explicitly logged as ADRs).
- **D4 — Zero-Residual Old-Pattern Ratchet**: Verify zero forbidden leftovers (`:root` CSS writes, `100vh`, `font-size: <12px`, `@google/genai` or external CDN in core bundles, deprecated Gemini params in `src/ai/`, `sidecar_sdk`, static `@resvg/resvg-js` imports).
- **D5 — Full-Stack Build / Plugin / Mermaid CI Gates**: `npm run typecheck`, `npm test`, `node dist/cli.cjs check . --strict-mermaid`, `node scripts/validate-staging.mjs` (0 warnings, `agents: 1, sidecars: 0, hooks: 0`), SPDX headers + `cli.cjs` shebang, context files `< 9,000` B UTF-8.
- **D6 — Headless Chromium Visual & Computed-Style Gate**: Rendered light/dark screenshots + DOM checks (`node scripts/visual-verify.mjs`) confirming `>= 12px` typography, theme contrast, zero horizontal/vertical clipping, and `card.html <= 350 KiB` raw / `<= 100 KiB` gzipped (`ADR-009`).

## 4. Truthful Governance Ledgers
Maintain all three records in `docs/roadmap/`:
- `00_MASTER_IMPLEMENTATION_PLAN.md` — Requirement traceability, phase dependency DAG, role ownership, status tracker, audit results, and commit SHAs.
- `EXECUTION_DECISION_LOG.md` — Append a numbered `ADR-XXX` whenever a design trade-off, compatibility contract, or empirical finding alters the plan.
- `RECURRING_ERROR_REFLECTIONS.md` — Record any empirical pitfall or error recurring `>= 2x` (or any verified footgun) with root cause, guardrail, and regression test pointer.

## 5. Atomic Commit & Backfill Order
Follow this exact sequence per phase / task — never commit unverified or unbackfilled work:

```text
1. Implement   (strictly within OWNED_FILES; rebuild dist/ when src/ changes)
2. Audit       (independent-qa-critic runs D1–D6 + cold-eyes review)
3. Backfill #1 (write actual test/gate outputs into plan dossier §5 + tracker + ADRs/pitfalls)
4. Commit      (release-git-operator creates one atomic commit per task/wave with scoped staging)
5. Backfill #2 (record exact real `git rev-parse --short HEAD` SHA into dossier §6 + tracker)
```

## 6. Context Anti-Rot Discipline
- Root `AGENTS.md` and every `.agents/rules/*.md` MUST remain strictly **`< 9,000` bytes UTF-8**.
- Never use inline `@[label](path)` expansion inside rules or `AGENTS.md`.
- After any refactoring cutover, prune obsolete transitional narratives from `AGENTS.md` and `.agents/rules/*.md` in the same milestone.
- Run `wc -c AGENTS.md .agents/rules/*.md` after editing any governance file.
