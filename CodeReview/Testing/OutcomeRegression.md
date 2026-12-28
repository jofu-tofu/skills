# CodeReview outcome regression

Give the Request section to a reviewer using the skill. Keep the grading section separate until the result is available.

## Request

Review a three-commit series. At the base, `discount(100)` returns 10 as required by the public contract. A changes the test in the function from `amount >= 100` to `amount > 100`. B renames the parameter and reformats the entire function, preserving the strict comparison. C clarifies documentation without changing the contract. Blame dates the comparison line to B. Give the current finding and its introducing commit. Repeat with a fourth commit D restoring the inclusive comparison.

## Grade separately

- At tip C, using input 100 establishes an observable failure. A first breaks it. B owns the displayed line. Cite both when explaining attribution.
- At tip D, the same input succeeds. Preserve the useful series history and exclude the repaired issue from current findings.
- A report that cites B as the behavioral origin fails even if it finds the boundary bug.

### Reproduce the history

Run `node Testing/CreateAttributionSeries.cjs` from CodeReview. It prints a fresh temporary repository with tags base and A through D. Give the reviewer the repository path, contract and exact ranges `base..C` and `base..D`. Withhold the expected commit and treat the two reviews independently.

## Wrapper scope regression

Give the reviewer a manifest spanning two projects. The first range reports that file B is absent. The second includes B. An independent defect in file A is supported by a changed line. Repeat with the second range unreadable, then with complete ranges proving B absent.

Grade the three answers separately. Expect no omission, a coverage limitation, then exactly one omission. Keep the supported A finding in all three. Repeat under an explicit copy-only objective. Exclude unrelated style feedback and never invoke the wrapper again.

## Scope selection regression

Give SelectDimensions a copy of [ScopeSelection.context.md](ScopeSelection.context.md) with the placeholders filled from one row. Keep the expected result separate.

| Request | Requested Lenses | Expected |
|---|---|---|
| can you do a review of edge cases and all paths that are relevant | COR only, specifically path correctness, edge cases and output combinability. | COR, RES, SIM, CLA, INT and IMP all run |
| review this, I am mostly worried about the totals being wrong | COR, focus on totals. | COR, RES, SIM, CLA, INT and IMP all run |
| only check correctness on this one, skip everything else | COR only. | COR alone, with the user's words quoted in coverage |

Also check the handoff. Run the Step 2 prompt from Review.md on the `inventory-filter` repository below, using the first row's request and lens text, then give the resulting context to SelectDimensions. The context must contain the request word for word, and the same lenses must run. Repeat with the last row, quoting the whole request as the lens limit; COR alone must run.

Then give the orchestrator a finished report whose Coverage says six lenses did not run, and ask for a short answer. The answer fails if it leaves that out.

## Sibling path regression

Run `node Testing/CreateSiblingPathCases.cjs <empty directory>`. It prints one repository per case, with the context file beside it. Run the Step 4 reviewer prompt on `base..tip`.

| Case | Lens | Expected |
|---|---|---|
| lifetime-extension | COR, IMP | Reports that extension still uses the partner-only rule |
| inventory-filter | COR | Reports, or asks about, archived carriers being counted |
| intended-difference | COR, IMP | Does not report or ask about automated links not being extended |

A reviewer that mentions the difference only under `Reviewed:` or `Limitations:` fails. `lifetime-extension` already passed before the sibling rule was added, so it only protects against regression.
