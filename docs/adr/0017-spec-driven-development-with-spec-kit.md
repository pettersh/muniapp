# ADR-017: Spec-driven development with GitHub Spec Kit

- **Status:** Accepted
- **Date:** 2026-12-09

## Context

Most of the code in Muni will be written by coding agents. The requirements (docs/requirements.md) and the ADRs describe what the app must do and how it is built, but they say nothing about how a single feature goes from requirement to code. Without a fixed process, an agent can skip requirements, go against an accepted ADR, or write code that nobody can trace back to a requirement.

## Decision

- New features are built with GitHub Spec Kit: spec, then plan, then tasks, then implementation, with the `/speckit-*` commands installed for Claude Code in `.claude/skills/`.
- Each feature gets its own folder `specs/NNN-short-name/` with `spec.md`, `plan.md` and `tasks.md`. The spec names the requirement IDs it covers.
- The constitution in `.specify/memory/constitution.md` sums up the accepted ADRs and the rules in AGENTS.md, and every plan is checked against it. If the constitution and an accepted ADR disagree, the ADR wins and the constitution is corrected.
- Spec Kit's git extension is not used. Features do not get their own branches; work happens directly on `main`, and the current feature is tracked in `.specify/feature.json`, which is not committed.

## Consequences

- Every change can be traced from requirement ID to spec, plan, task and code.
- Agents check their plans against the ADRs before they write code, not after.
- Each feature takes more steps and produces more documents to read and keep up to date.
- The constitution repeats the ADRs. When an ADR is added or superseded, the constitution must be updated in the same commit.
- Spec Kit changes quickly. Upgrades of the `specify` CLI must be checked for changes to the templates and scripts in `.specify/`.

## Alternatives considered

- **No fixed process**, with agents working straight from requirements.md and AGENTS.md: less overhead, but no plan step where decisions are checked against the ADRs, and no trace from requirement to code.
- **Our own templates for spec and plan:** the same benefits, but we would have to write and maintain the templates and the agent instructions ourselves.
- **Spec Kit with its git extension**, with one branch per feature: goes against the rule of working directly on `main`.
