# GatherContext Workflow

> Internal workflow — invoked by Review.md, not user-facing.

## Input / Output

**Input:**
- Review target: commit range (diff mode) or target path (audit mode)
- Requested lenses: any `/SkillName` arguments or explicit lens limits from the user, in their own words
- Review mode: diff or audit (Series and ReReview runs are diff mode with extra sections, see below)
- Plug-in manifest: path to `plugin.json`, or `none` (format: `../Standards/PluginContract.md`)

**Output:**
- Writes context layer to `$REVIEW_DIR/context.md`
- Returns the absolute path to `context.md`

Gather everything a fresh orchestrator needs to intelligently partition code review into focused, disjoint review agents — not just the changes, but the full landscape of standards, rules, and context that determine what "good" looks like for these specific changes.

## First Principles

This workflow exists because **code review is a delegation problem**. The orchestrator receiving this context is a fresh session. It has never seen the codebase, the changes, or the project's conventions. It must:

1. **Understand what changed** — the diff, the scope, the intent
2. **Understand what "correct" means for these changes** — which standards, rules, skills, and conventions apply
3. **Partition review intelligently** — split into disjoint dimensions where each agent goes deep with the right rules

Without comprehensive context, the orchestrator either delegates blindly (agents review without knowing the rules) or doesn't delegate at all (single shallow pass). The context layer is the difference between a review that catches "this violates your TypeScript conventions" and one that only catches "this variable is unused."

**Why comprehensiveness matters more than brevity here:** Every piece of context that the orchestrator doesn't have is a review dimension it can't construct. A missed coding standard is a class of issues that won't be caught. A missed user argument is a lens the user asked for that gets silently dropped. The context layer should be dense signal — not bloated, but complete.

## Before inspecting nonpublic evidence

For an ordinary task in scope under the request or existing contract, try it from the caller's side before reading its implementation, private tests, or other nonpublic evidence about how it works. Use only the public entry point, signatures, documentation, examples intended for users, and public diagnostics. A walkthrough is enough unless execution is authorized. Record the first step you could not work out, or the complete public call if you could. If you have already seen nonpublic evidence about the task, use a fresh reviewer given only the public material, or report that an independent walkthrough was not run.

## Step 0: Read the Plug-in Manifest

Skip this step when the manifest is `none`.

1. Read the manifest. If its `contract` value isn't one that `../Standards/PluginContract.md` describes, write a single line to `$REVIEW_DIR/context.md` — `PLUGIN ERROR: unsupported contract [value] from [source]` — and return.
2. Note `source`, and read every file listed in `context_fragments`. Hold them for Step 3. List any file that is missing or unreadable under Coverage Notes.

## Step 1: Gather Review Target Context

This step operates differently depending on review mode. Both produce a fingerprint for dimension construction.

### Diff Mode — Gather Change Context

Establish the commit range, then capture everything about what changed and why.

**Commit range** (ask or infer):
- Branch name (vs main/master)
- Specific commit SHA range
- PR URL or number
- "Last N commits"

```bash
# Get the full picture
git diff main...HEAD --stat
git diff main...HEAD -U5
git log main...HEAD --format="%H %s%n%b"
git diff main...HEAD --name-only
```

**Capture:**
- Files changed (categorized by type: `.ts`, `.tsx`, `.md`, config, test, etc.)
- Total lines added/removed
- New files vs modifications vs deletions
- Commit messages (these reveal intent)

**Intent sources:** Read the current user request and explicit follow-up decisions, then the PR description (`gh pr view [number] --json title,body,labels`), linked issue/design and commit rationale. Record sources and superseded scope. A later authorized decision can expand or narrow an earlier description; an assistant proposal alone does not authorize itself. Preserve unresolved conflicts rather than choosing whichever source matches the implementation.

If no intent available: note "Intent: unavailable — review will focus on technical correctness"

**Stated behaviors.** List promised behavior, acceptance criteria, required prerequisite paths, and explicit exclusions or locked decisions, with their sources. Distinguish behavior scope from pinned files/commits. Include prerequisites needed to deliver the stated outcome; neighboring consumers are not automatically included because they share a helper. INT checks these against reachable implementation, including unchanged paths; VerifyAndReport preserves settled tradeoffs.

**Pinned scope.** Record the exact base and tip SHAs (`git rev-parse`), and for an explicit commit list, each commit's SHA. If the scope was ambiguous (for example "the other commit", or commits plus uncommitted changes), write down the reading you chose. If other authors' changes are interleaved in the same files in the range, list those commits so agents and the verifier can exclude their lines.

**Series map** (only when the caller asks for a series review). For each commit in order: its SHA, summary, files touched, and any lines it adds that a later commit in the range removes or rewrites. Mark a commit `obsoleted by <sha>` when later commits undo most of what it adds.

**Change fingerprint:**
```
- Languages: [TypeScript, React/TSX, CSS, ...]
- Domains: [API endpoints, UI components, data models, config, tests, ...]
- Patterns: [New feature, refactor, bug fix, dependency update, ...]
- Risk areas: [Auth-related, DB queries, external API calls, user data, ...]
- Size tier: [Small (1-50 lines) / Medium (50-300) / Large (300+)]
```

### Audit Mode — Gather Target Context

Establish the target path, then capture everything about the codebase section being audited.

**Target path** (from Review.md Step 1):
- Directory path, module path, or explicit file list

```bash
# Understand the target
find [target-path] -type f -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.py' -o -name '*.svelte' | head -200
find [target-path] -type f | wc -l
find [target-path] -type d | head -50
wc -l [target-path]/**/* 2>/dev/null | tail -1
```

**Capture:**
- Files in target (categorized by type: `.ts`, `.tsx`, `.md`, config, test, etc.)
- Total line count of the target
- Directory structure and nesting depth
- Module boundaries (directories with their own index/barrel files)

**Intent signals** (attempt in priority order):
1. User's stated concern — "audit for architecture issues", "check simplification opportunities"
2. Recent conversation — has the user explained what they're looking for?
3. Target README or CLAUDE.md — extract stated purpose of this module

If no intent available: note "Intent: general health audit — baseline lenses plus STR"

**Target fingerprint:**
```
- Languages: [TypeScript, React/TSX, CSS, ...]
- Domains: [API endpoints, UI components, data models, config, tests, ...]
- Structure: [Flat / Nested / Deep hierarchy]
- Risk areas: [Auth-related, DB queries, external API calls, user data, ...]
- Size tier: [Small (1-10 files) / Medium (10-50 files) / Large (50+ files)]
- Complexity signals: [Multi-language, deep imports, generated code present]
```

## Step 1b: Map Impact and Settings

Diff mode only. This feeds the IMP and COR lenses.

**Impact map.** For each exported or shared symbol the diff changes (signature, return values, thrown errors, defaults, side effects), find its callers outside the diff. Use LSP `findReferences` where a language server is available, and grep otherwise. For each changed data item, schema, serialized contract or config key, find the code that reads it. Record each entry as `symbol or item → caller file:line — what it relies on`. Stop at about 30 entries and note "truncated" if there were more.

**Settings read.** List the configuration values, feature flags and settings the touched code reads, with the values each can take, so COR can reason through each value.

**Release context.** Record what you can determine generically: target branch, whether this is a release or maintenance branch, and whether client and server or producer and consumer are changed together.

## Step 2: Gather Review Context

This is the step most review systems skip. Beyond the diff, gather everything that tells the orchestrator what rules and standards apply to these changes. Context sources are open-ended — scan for whatever is available.

**Context source categories:**

| Category | What to look for | Examples |
|----------|-----------------|----------|
| **Coding standards** | Language-specific rules, style guides, best practices | `.eslintrc`, `biome.json`, `.prettierrc`, `tsconfig.json` strict settings, project style guides, `CONTRIBUTING.md` |
| **Testing philosophy** | How this project approaches tests, what coverage expectations exist | TestDriven skill (10 core principles), test config files, existing test patterns |
| **Project conventions** | Architecture decisions, patterns, constraints documented in the project | `CLAUDE.md`, `DEVELOPMENT.md`, ADRs (`docs/adr/`), `CONTRIBUTING.md` |
| **Domain-specific rules** | Security policies, accessibility standards, performance budgets | WebDesign skill (WCAG rules), security policies, performance configs |
| **User-specified lenses** | Skills or focus areas the user explicitly requested | Any `/SkillName` arguments passed alongside `/CodeReview` |
| **Architectural decisions** | Past decisions that constrain what "correct" looks like | ADR files, decision logs, `DECISIONS.md`, git blame for contested areas |
| **Revision history** | Past reviews, known tech debt, deferred decisions | Previous review reports, TODO comments in changed files, linked ticket history |

**How to gather:**
1. Check what the user passed as arguments — these are mandatory lenses
2. Read `CLAUDE.md` and any project convention files in the repo root
3. For other matched PAI skills (TestDriven, WebDesign, etc.), read their key rules/principles — extract the SUBSET relevant to the changed files, not the entire skill
4. Check for config files that encode standards (`.eslintrc`, `tsconfig.json`, `biome.json`, etc.)
5. Look for ADRs or decision documents if the changes touch architectural boundaries

**The goal is not to load everything** — it's to identify which rules and standards the review agents need to know about so they can evaluate the changes against the right criteria. Extract the relevant subset, not the full content.

## Proof Contract in context.md

Add a compact **Proof Coverage** section to context.md. Reuse supplied acceptance criteria and proof maps; for each in-scope behavior or invariant, record its source, affected surfaces, required/forbidden outcome, relevant test or runtime check, and available evidence. Facts include file/command/log receipts and when checked; label assumptions and stale evidence. Link commands/results to the reviewed revision and environment where known. Missing intent or evidence is a coverage gap, not permission to invent requirements. Audit mode maps only the audited scope.

For changed reusable behavior, trace the ordinary caller when the request or existing contract puts that route in scope. Record the public entry point, a real consumer or a minimal realistic call, the public-only walkthrough result, which side owns any required sequence or state transitions, and what the available evidence actually exercised. If the route became apparent after seeing nonpublic evidence, use the fresh-reviewer or coverage rule above. Carry that trace as a Proof Coverage row. If scope is ambiguous, distinguish an observed workaround or caller obligation from an explicit requirement. When the request expressly stops at a low-level helper, assess its contract without requiring integration into an unrelated entry point.

For changed flows, distinguish completion, visuals, persisted state, incidental defects, and required external side effects. Record missing dimensions as blocked/not run and non-applicable dimensions with reasons. Reuse supplied artifacts; gathering context does not authorize deployment, live side effects, or infrastructure changes.

Source: Agentic Coding School, [What Makes a Good Spec](https://www.agenticcoding.school/v/AncgXp2w) and [What Counts as a Pass](https://www.agenticcoding.school/v/qP8WLv4G), retrieved 2026-10-28.

## Step 3: Produce Context Layer

Compress everything into a structured context layer — designed to be injected into the orchestrator's working memory. This document must enable the orchestrator to construct review dimensions without re-scanning.

```markdown
## CodeReview Context Layer

**Mode:** [diff | audit]
**User request:** "[the user's exact words, unedited, or 'not supplied']"

### Review Target
<!-- Diff mode -->
**Commit range:** [SHA..SHA or branch..HEAD]
**Changed files:** [N files — list with type categorization]
**Size:** [+X / -Y lines | Size tier]

<!-- Audit mode -->
**Target path:** [directory or file list]
**Target files:** [N files — list with type categorization]
**Size:** [N files, M total lines | Size tier]
**Structure:** [Flat / Nested / Deep hierarchy | N modules]

### Intent
[1-3 sentences: what this change is trying to accomplish (diff) or what the user wants evaluated (audit)]

### Fingerprint
- Languages: [list]
- Domains: [list]
- Patterns: [list] (diff: New feature, refactor, etc. | audit: Module health, architecture review, etc.)
- Risk areas: [list]

### Review Context Sources
[For each context source discovered, summarize what rules/standards it contributes:]

**[Category]: [Source name]**
- [Key rules/principles relevant to these changes, extracted — not full content]
- [Number of relevant rules/configs found]

**[Category]: [Source name]**
- [Key rules/principles relevant to these changes]

### Stated Behaviors
[One bullet per promised behavior or acceptance criterion. Then "Locked decisions:" bullets. Or "none found"]

### Proof Coverage
[Behavior / invariant → source → affected surface → required proof → evidence and provenance → status]

### Pinned Scope
[Base and tip SHAs, explicit commit SHAs, scope assumptions, interleaved commits to exclude]

### Impact Map
[symbol or item → caller file:line — what it relies on. Note "truncated" if capped]

### Release Context
[Branch type, versions or components that ship separately, other in-flight changes]

### Settings Read
[Setting → possible values → where read]

### Domain Rules
[Plug-in content with no matching heading, or "none"]

### Coverage Notes
[What could not be gathered and why: no language server, plug-in file missing, tool unreachable. Or "none"]

### Series Map
_(series review only)_ [Per-commit entries from Step 1]

### Requested Lenses
[The user's exact words that name or exclude lenses, in quotes, or "none — dimensions constructed from fingerprint + discovered context only". Put a topic they emphasized under Intent. Never add a restriction the user did not state.]

### Dimension Signals
[Based on the change fingerprint + review context sources, list the natural dimension partitions:]
- [Dimension 1]: [What it covers] — [Which context sources feed it]
- [Dimension 2]: [What it covers] — [Which context sources feed it]
- [Dimension N]: ...

[These are suggestions, not prescriptions — the orchestrator decides final partitioning]

### Full Diff
[Attached below or referenced by path]
```

**Merging plug-in fragments.** Append each fragment section under the matching heading above, after your own content, labeled `(from [source])`. A fragment's `### Intent` adds to Stated Behaviors. Put sections with unknown headings under Domain Rules, and copy the fragment's Coverage Notes into Coverage Notes.

Write the context layer to the `context.md` path the orchestrator gave you. The orchestrator owns `$REVIEW_DIR`; don't create another.

**This Write is the handoff contract.** The orchestrator checks for the existence of `context.md` before spawning the next agent — if this file is missing, the pipeline cannot proceed. Use the Write tool to create the file. After writing, verify it exists.

Do NOT pass context inline or in memory. The file on disk IS the context delivery mechanism.

All downstream workflows write their outputs to this same directory (`dimension-[id].md`, `verified-findings.md`, `report.md`).

## Follow-Up

Returns the path to `context.md` to the orchestrator. The orchestrator passes this path to the next agent (SelectDimensions).
