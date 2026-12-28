# Completion contract and assessment

Use for behavioral updates before editing; keep the record small and link the existing plan. [ApproveSkill](../../Procedures/ApproveSkill.md#task-completion) owns the decision. This records the user's required result, not a new permission checkpoint. Explicit design-only, assessment and maintenance scopes may use the same format when useful; routine typos do not acquire this paperwork.

Save the relevant user request and preceding proposal as `request.txt`. Derive scope from their intended effect. A short approval does not erase that context. The quote below must occur in that source; the checker verifies the bytes, not the interpretation.

`contract.json` before the edit (replace placeholders and hash the actual source):

```json
{
  "schema_version": 1,
  "scope": "behavioral",
  "requested_result": "The user's required outcome, including the reported failure when applicable",
  "objective": {
    "kind": "repair", "outcome_check": "result", "baseline_red_check": "baseline-red",
    "regression": {
      "method": "executable",
      "rule": "Preserve every requested row on export",
      "variant": "Use another delimiter and reorder the columns",
      "boundary": "Preview must not write a file",
      "suite": {"path": "cases.json", "sha256": "SHA256_OF_FROZEN_SUITE"},
      "green_check": "execution"
    }
  },
  "scope_basis": {"path": "request.txt", "sha256": "SHA256_OF_REQUEST", "quote": "EXACT_RELEVANT_USER_TEXT"},
  "required_checks": [
    {"id": "baseline-red", "kind": "behavioral_execution", "description": "Original fails the intended behavior after case review"},
    {"id": "result", "kind": "outcome", "description": "Requested behavior established at its required outcome level"},
    {"id": "execution", "kind": "behavioral_execution", "description": "Actual relevant baseline/candidate execution, or justified existing execution evidence"},
    {"id": "preservation", "kind": "preservation", "description": "Required existing behavior preserved"}
  ]
}
```

For a reported failure, the result check must cover the missed decision under relevant conditions. Ties on unrelated or over-coached cases do not establish it. Do not manufacture an observed failure for a requested enhancement. If criteria change, preserve the old contract, explain the amendment from user intent or evidence, and reassess both versions fairly.

## Objective and resolution

New behavioral UpdateSkill contracts record `objective` using [ApproveSkill's distinction](../../Procedures/ApproveSkill.md#owned-outcome-or-bounded-suggestion): `{"kind":"repair","outcome_check":"result"}`, `{"kind":"enhancement","outcome_check":"result"}`, or `{"kind":"suggestion"}`. Choose from the request, not the candidate's performance. Repair/enhancement must bind a declared `kind: "outcome"` check; an experiment-run or deliverable check cannot substitute. Comprehensive work retains all parent checks as well.

### Before editing behavior

For any behavioral edit, extend the objective kind above with both fields shown in the example, including enhancements and bounded experiments. Replace the example behavior. Freeze the runnable inputs, scoring criteria, context, tool conditions and original identity in one suite or a manifest with content hashes. Keep the answer key away from the editor and runner. Use a separate assessment per version.

Review the actual baseline output against a supported expectation. Explain why a special case keyed to the incident would fail the variant and why a blanket fix would fail the boundary. Vary a meaningful dimension such as caller, domain or available information. Reject renamed copies, answer leakage and wording checks that exclude valid alternatives. Only the target regression must start red. Passing variants and contrasts protect existing behavior. Preserve all trials and predeclare stopping rules for variable results.

Keep the baseline-red check separate from parent scope, structure and outcome judgments. Evidence of the original failure cannot establish that the retained version meets an outcome. Freeze the target version and case. Run the case on the original and preserve the actual result as described in [DiagnoseGap](../../Procedures/DiagnoseGap.md#baseline-red-case-for-a-repair). Declare `objective.regression.method` before running. Use `executable` only when a direct program execution exercises the requested behavior, such as a parser transformation. Use `agent` whenever the result depends on instruction following, routing, judgment or generated output, including mixed changes. A script checking text or grading model output does not make the behavior executable. Existing attempts missing this distinction must preserve their old evidence and requalify before editing.

In the early assessment, use `status: "pass"` and `observation: "target_failure_before_edit"` only when the test ran before the edit and caught the intended failure. Set `suite_sha256` to the frozen suite digest and `generalization_review` to `"pass"` only after that review. Link the observed failure and review by path and digest. Leave candidate outcomes unverified. Then run:

```text
node <skill>/Tools/CheckCompletion.cjs --before-edit contract.json assessment.json --root <attempt-directory>
```

Save the early assessment and checker result before changing the target. Exit 0 clears this step only. If the test passes on the original, the runner fails, or evidence is missing, keep the edit pending and follow the diagnostic in DiagnoseGap. A check run after editing is retrospective evidence. The checker verifies the recorded assessment and evidence bytes; the reviewer verifies execution order and what actually failed. With neither Node nor Bun, make and save the same judgment manually. A disproved gap can close without an edit after a supported outcome judgment. Keep old records as history. An unchanged baseline can be judged without a proposed edit. Omit the edit-specific checks for a no-edit determination, preserving any earlier contract and the justification for amendment. Never use this route to retain a candidate.

### Independent agent runs

1. Freeze `author_id` (coordinator session), `inputs` (reader task packet) and `original` (unchanged skill or version manifest) under `objective.regression`. Use hashed file references for both artifacts. Bind the actual task, context and resources to the input packet. Only the skill version varies. Keep the rubric, proposed fix, previous responses and grading records separate.
2. Give a fresh agent only the target skill, normal task context and permitted tools. Start without inherited history. For native discovery use the normal query and runtime without injecting the skill. Capture the actual prompt, observed skill access, session identity, tool outcomes and unedited response. Keep the grader separate from the reader. The coordinator can grade after execution.
3. Score against the frozen rubric, accepting valid alternatives. Require an observed miss for the intended reason before editing. If the original passes, preserve it, investigate material context differences under the stopping rule or retain the original with a supported no-change decision. Do not run until failure. Missing independent execution, coaching or runner failure leaves the result unverified. Try an authorized equivalent independent runner or report the blocker.
4. Repeat with another fresh agent for the candidate and after any refactor. Match inputs, access, model settings and evaluation conditions. Never reuse the author, baseline session or its answers. Preserve all trials and check transfer, boundaries and protected behavior separately. For multiple cases, retain the per-case evidence and identify the matched regression in the gate.

Attach a `run` object to each red and green judgment. Example for the original:

```json
{"reader_id":"fresh-session-1","blind":true,"inputs_sha256":"TASK_PACKET_SHA256","version":{"path":"original.json","sha256":"VERSION_SHA256"},"transcript":{"path":"original-run.txt","sha256":"TRANSCRIPT_SHA256"},"verdict":"fail"}
```

Use the actual session ID and grade. On green, use the new session, version and transcript with `verdict` equal to `pass`. The red judgment itself passes when it establishes a genuine failing run. Review the evidence contents and access boundaries manually. File hashes and declarations alone cannot authenticate isolation or the correctness of the grade.

### After editing behavior

Carry the red judgment forward unchanged. On the separate green execution judgment, record the same `suite_sha256` and individual `replay`, `transfer` and `boundary` verdicts. All three must be `"pass"` to retain the candidate. Attach qualified evidence of the final run and check preservation. Set `refactored` to false for a fix alone. For cleanup after green, set it to true and attach `before_refactor` as a separate array of hashed evidence references to the first passing run. Verify chronology, version identity, the reason for failure and case independence from actual artifacts. The checker validates records and hashes only.

### After evaluating a candidate

For that owned-outcome judgment, a qualified evidence-backed pass also needs `"resolution":"resolved"`. A repair may instead use `"resolution":"disproven"` with evidence that the reported gap or its governing expectation is invalid/already inapplicable; this is not “we tried once and did not see it.” Rejecting a proposed cause does not disprove the gap. Other/missing resolution values remain unresolved even if the experiment check passed. Carry a real next action or evidenced blocker for the owned check. A required enhancement cannot use disproof of a historical failure to claim delivery.

Suggestions need their own bounded decision evidence but no invented repair-resolution label. Assessment/design/maintenance contracts keep their existing scope. Historical records without `objective` cannot authorize drafting or retention of behavioral edits. For a resumed owned-outcome task, explicitly amend/freeze the contract before the next attempt rather than silently rewriting history. The assessment cannot redefine `objective`; changing scope requires a justified contract amendment.

`assessment.json` after collecting evidence (start unresolved; never copy a pass):

```json
{
  "schema_version": 1,
  "contract_sha256": "SHA256_OF_CONTRACT_FILE",
  "candidate_decision": "defer",
  "checks": [
    {"id": "baseline-red", "status": "unverified", "evidence": []},
    {"id": "result", "status": "unverified", "evidence": []},
    {"id": "execution", "status": "unverified", "evidence": []},
    {"id": "preservation", "status": "unverified", "evidence": []}
  ],
  "actions": [
    {"id": "evaluate", "description": "Run the next relevant comparison", "resolves": ["result", "execution", "preservation"], "authorized": true, "feasible": true}
  ],
  "blockers": []
}
```

A supported check uses `status: "pass"`, `qualification: "qualified"`, and nonempty `evidence: [{"path": "relative-file", "sha256": "ACTUAL_SHA256"}]`. `fail` and `unverified` remain distinct. `deliverable` checks in a bounded nonbehavioral contract need evidence but no behavioral measurement qualification. Required IDs cannot be omitted or silently redefined by the assessment. Candidate decisions are `retain_candidate`, `retain_baseline`, `reject_candidate`, `revise` or `defer`; none determines task completion by itself.

An actual blocker has `id`, `affects` (required IDs), `reason` and hashed `evidence`. A genuine permission/runtime limit can block; an unknown next experiment cannot. Actions state actual authorization and feasibility as booleans. References resolve inside the attempt root, including after symlink resolution. Compute SHA-256 from file bytes, e.g. Node's `crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')`.

Run with Node or Bun:

```text
node <skill>/Tools/CheckCompletion.cjs contract.json assessment.json --root <attempt-directory>
```

The two input files are looked up relative to `--root` first. If a relative input is missing there, the checker also accepts a working-directory-relative path when its real destination is inside the same root. An existing root-relative input always takes precedence. Evidence paths still resolve relative to `--root`.

Preserve the JSON result. Exit 0 means `complete`; 3 means `continue`; 4 means `blocked`; 2 means invalid input that must be repaired. These nonzero exits are deliberate decisions, not permission to abandon the workflow. Preserve earlier assessments/results when resuming. If neither runtime is available, apply the same decision table manually and label enforcement manual; do not pretend the checker ran.

The tool checks status consistency, contract identity and evidence integrity. It cannot establish that the contract captures user intent, that evidence proves the claimed result, or that a grader is qualified. Review those before invoking it; a hash of irrelevant prose is not behavioral evidence. It is a workflow check, not an application hook that intercepts every final answer.

## Comprehensive parent coverage

For broad improvement add `"depth": "comprehensive"`, `"coverage_inventory": {"path": "coverage.json", "sha256": "ACTUAL_DIGEST"}` and `"scope_review_check": "scope"` to the parent contract. Focused contracts may use `"depth": "focused"`; older contracts remain readable, but legacy acceptance does not retrospectively certify broad scope.

`coverage.json` maps the full reviewed purpose/task-family profile to checks; reuse existing outcome IDs and reasoning. Example shape (not a sufficient inventory for an arbitrary skill):

```json
{
  "schema_version": 1,
  "targets": [{
    "id": "Example",
    "purpose": "User result derived from the request and intent",
    "structure_check": "structure-example",
    "families": [{
      "id": "primary-route",
      "outcomes": [{
        "id": "EX1",
        "description": "Observable result with concrete valid/failure contrasts in the linked quality profile",
        "check_id": "outcome-ex1"
      }]
    }]
  }]
}
```

Declare `scope`, every target's structure check and every outcome's check in `required_checks`; each has its own judgment and a non-deliverable kind. Shared execution evidence is allowed; aggregate pass labels are not substitutes for the separate outcomes. `scope` evaluates completeness against original intent and the full target surface, using an independent reviewer or explicit second pass; structure checks cover baseline review, findings and their resolution—not a package validator alone. A round chooses only a subset to work on; omitted/unknown required judgments keep the parent `continue` or evidenced `blocked`.

Freeze the parent before round budgets/edits. Preserve old inventory/contract versions when new evidence reveals an in-scope omission; add the obligation, reassess coverage and keep prior applicable evidence. A self-imposed round limit cannot authorize removing outcomes. The checker verifies inventory/check composition and hashes, not whether the inventory truly contains all important families. Its scope-review evidence therefore requires substantive review, not a blanket assertion that the author called the list comprehensive. No count of rows, tests or rounds proves completeness.
