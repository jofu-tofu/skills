const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const cli = path.join(__dirname, 'CheckCompletion.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function fixture(t, scope = 'behavioral') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillforge-completion-'));
  // Leave small failed-test artifacts available for diagnosis; no recursive cleanup.
  const evidence = (name, text) => {
    fs.writeFileSync(path.join(root, name), text);
    return { path: name, sha256: sha(text) };
  };
  const request = scope === 'design_only' ? 'Draft the proposal only; do not run it.' :
    scope === 'maintenance' ? 'Fix only the spelling.' : scope === 'assessment' ? 'Assess readiness without modifying the skill.' : 'Make that behavioral improvement and verify its result.';
  const basis = { ...evidence('request.txt', request), quote: request };
  const proof = evidence('execution.json', JSON.stringify({ execution_status: 'completed', observed: 'requested behavior and preservation checked' }));
  const kinds = scope === 'behavioral' ? ['outcome', 'behavioral_execution', 'preservation'] : ['deliverable'];
  const contract = { schema_version: 1, scope, requested_result: request, scope_basis: basis,
    required_checks: kinds.map((kind, i) => ({ id: 'R' + i, kind, description: kind })) };
  const assessment = { schema_version: 1, candidate_decision: 'retain_baseline', checks: kinds.map((kind, i) =>
    ({ id: 'R' + i, status: 'pass', qualification: 'qualified', evidence: [proof] })), actions: [], blockers: [] };
  function run() {
    const body = JSON.stringify(contract, null, 2);
    fs.writeFileSync(path.join(root, 'contract.json'), body);
    assessment.contract_sha256 ??= sha(body);
    fs.writeFileSync(path.join(root, 'assessment.json'), JSON.stringify(assessment));
    const p = spawnSync(process.execPath, [cli, 'contract.json', 'assessment.json', '--root', root], { cwd: root, encoding: 'utf8' });
    assert.ok(p.stdout.trim(), p.stderr || 'checker returned no result');
    return { code: p.status, result: JSON.parse(p.stdout) };
  }
  return { root, evidence, contract, assessment, run };
}

function broadFixture(t) {
  const f = fixture(t);
  f.contract.depth = 'comprehensive';
  f.contract.scope_review_check = 'scope-review';
  const proof = f.evidence('coverage-review.txt', 'Reviewed original request, all public task families, structure and their actual outputs.');
  const rows = [
    ['scope-review', 'outcome'], ['structure-one', 'outcome'],
    ['create', 'outcome'], ['merge', 'outcome'], ['export', 'outcome']
  ];
  f.contract.required_checks.push(...rows.map(([id, kind]) => ({ id, kind, description: id })));
  f.assessment.checks.push(...rows.map(([id]) => ({ id, status: 'pass', qualification: 'qualified', evidence: [proof] })));
  f.inventory = { schema_version: 1, targets: [{ id: 'one', purpose: 'Create, merge and export records', structure_check: 'structure-one',
    families: rows.slice(2).map(([id]) => ({ id, outcomes: [{ id: 'O-' + id, description: 'Required ' + id + ' result', check_id: id }] })) }] };
  f.bindInventory = () => {
    f.contract.coverage_inventory = f.evidence('coverage.json', JSON.stringify(f.inventory));
    delete f.assessment.contract_sha256;
  };
  f.bindInventory(); return f;
}

test('a completed sampled round does not close untested parent families', t => {
  const f = broadFixture(t);
  f.assessment.checks.find(c => c.id === 'export').status = 'unverified';
  f.assessment.actions.push({ id: 'next-round', description: 'Evaluate export and its consumer', resolves: ['export'], authorized: true, feasible: true });
  const r = f.run(); assert.equal(r.code, 3); assert.equal(r.result.task_status, 'continue');
  assert.deepEqual(r.result.unresolved.map(x => x.id), ['export']);
  assert.equal(r.result.next_actions[0].id, 'next-round');
});
test('parent inventory cannot silently omit outcomes from the contract checks', t => {
  const f = broadFixture(t); f.contract.required_checks = f.contract.required_checks.filter(c => c.id !== 'export');
  const r = f.run(); assert.equal(r.code, 2); assert.notEqual(r.result.task_status, 'complete');
});
test('one aggregate skill pass cannot replace distinct parent outcomes', t => {
  const f = broadFixture(t); f.inventory.targets[0].families[2].outcomes[0].check_id = 'create'; f.bindInventory();
  assert.equal(f.run().code, 2);
});
test('broad work needs an evidenced scope challenge and structural review', t => {
  const f = broadFixture(t); f.assessment.checks = f.assessment.checks.filter(c => c.id !== 'scope-review' && c.id !== 'structure-one');
  const r = f.run(); assert.equal(r.code, 3); assert.deepEqual(r.result.unresolved.map(x => x.id), ['scope-review', 'structure-one']);
});
test('complete reviewed broad coverage permits an unchanged skill without forced rounds', t => {
  const f = broadFixture(t); f.assessment.candidate_decision = 'retain_baseline';
  assert.equal(f.run().result.task_status, 'complete');
});
test('an unresolved portfolio child prevents broad closure', t => {
  const f = broadFixture(t); f.inventory.targets.push({ id: 'two', purpose: 'Restore archived records', structure_check: 'structure-two', families: [{ id: 'restore', outcomes: [{ id: 'O-restore', description: 'Restore without corrupting active data', check_id: 'restore' }] }] });
  f.contract.required_checks.push({ id: 'structure-two', kind: 'outcome', description: 'Second target structure' }, { id: 'restore', kind: 'outcome', description: 'Restore output' });
  f.bindInventory(); const r = f.run(); assert.equal(r.code, 3); assert.deepEqual(r.result.unresolved.map(x => x.id), ['structure-two', 'restore']);
});
test('new in-scope outcomes remain work after an explicit inventory amendment', t => {
  const f = broadFixture(t); f.inventory.targets[0].families[2].outcomes.push({ id: 'O-export-conflict', description: 'Do not overwrite a conflicting destination', check_id: 'export-conflict' });
  f.contract.required_checks.push({ id: 'export-conflict', kind: 'preservation', description: 'Conflicting destination preserved' });
  f.bindInventory(); assert.equal(f.run().result.task_status, 'continue');
});
test('missing or tampered broad inventory cannot establish completion', t => {
  const f = broadFixture(t); fs.appendFileSync(path.join(f.root, 'coverage.json'), ' '); assert.equal(f.run().code, 2);
});
test('coverage judgments cannot be disguised as deliverables', t => {
  const f = broadFixture(t); f.contract.required_checks.find(c => c.id === 'merge').kind = 'deliverable';
  assert.equal(f.run().code, 2);
});
test('assessment cannot downgrade comprehensive depth or replace parent inventory', t => {
  const f = broadFixture(t); f.assessment.depth = 'focused'; assert.equal(f.run().code, 2);
});

test('supported requested outcomes complete the task independently of candidate choice', t => {
  const f = fixture(t); f.assessment.candidate_decision = 'retain_baseline';
  const r = f.run(); assert.equal(r.code, 0); assert.equal(r.result.task_status, 'complete');
  assert.equal(r.result.candidate_decision, 'retain_baseline');
});
test('historical edit-only closure must continue to behavioral evaluation', t => {
  const f = fixture(t); f.assessment.checks[1] = { id: 'R1', status: 'unverified', evidence: [] };
  f.assessment.actions.push({ id: 'run', description: 'Execute the changed workflow', resolves: ['R1'], authorized: true, feasible: true });
  const r = f.run(); assert.equal(r.code, 3); assert.equal(r.result.task_status, 'continue');
  assert.deepEqual(r.result.next_actions.map(x => x.id), ['run']);
});
test('historical unrelated tie cannot close an unresolved required repair', t => {
  const f = fixture(t); f.assessment.checks[0] = { id: 'R0', status: 'unverified', evidence: [] };
  f.assessment.candidate_decision = 'defer';
  f.assessment.actions.push({ id: 'replay', description: 'Reproduce the actual incident', resolves: ['R0'], authorized: true, feasible: true });
  const r = f.run(); assert.equal(r.result.task_status, 'continue'); assert.equal(r.result.candidate_decision, 'defer');
});
test('a missing next action is planning work, not permission to close', t => {
  const f = fixture(t); f.assessment.checks[0].status = 'fail';
  const r = f.run(); assert.equal(r.result.task_status, 'continue'); assert.equal(r.result.next_actions[0].id, 'plan-next-check');
});
test('an actual evidenced blocker can stop an unresolved task', t => {
  const f = fixture(t); f.assessment.checks[1] = { id: 'R1', status: 'unverified', evidence: [] };
  f.assessment.blockers.push({ id: 'runtime', affects: ['R1'], reason: 'Provider unavailable', evidence: [f.evidence('error.txt', 'Connection rejected by provider')] });
  const r = f.run(); assert.equal(r.code, 4); assert.equal(r.result.task_status, 'blocked');
});
test('a feasible authorized next action takes precedence over a blocker', t => {
  const f = fixture(t); f.assessment.checks[1].status = 'unverified';
  f.assessment.blockers.push({ id: 'runtime', affects: ['R1'], reason: 'First runtime failed', evidence: [f.evidence('error.txt', 'Connection failed')] });
  f.assessment.actions.push({ id: 'available', description: 'Use the available evaluator', resolves: ['R1'], authorized: true, feasible: true });
  assert.equal(f.run().result.task_status, 'continue');
});
test('an unsupported blocker cannot end the task', t => {
  const f = fixture(t); f.assessment.checks[0].status = 'unverified';
  f.assessment.blockers.push({ id: 'claim', affects: ['R0'], reason: 'No evidence available', evidence: [] });
  assert.equal(f.run().result.task_status, 'continue');
});
test('partly blocked requirements leave other unresolved work active', t => {
  const f = fixture(t); f.assessment.checks[0].status = 'unverified'; f.assessment.checks[1].status = 'unverified';
  f.assessment.blockers.push({ id: 'one', affects: ['R0'], reason: 'One dependency failed', evidence: [f.evidence('error.txt', 'Dependency failed')] });
  assert.equal(f.run().result.task_status, 'continue');
});
test('explicit design-only delivery does not require behavioral execution', t => {
  const f = fixture(t, 'design_only'); assert.equal(f.run().result.task_status, 'complete');
});
test('narrow maintenance can finish with its own supported requirement', t => {
  const f = fixture(t, 'maintenance'); assert.equal(f.run().result.task_status, 'complete');
});
test('assessment-only scope can finish with an inconclusive target verdict', t => {
  const f = fixture(t, 'assessment'); f.assessment.candidate_decision = 'defer';
  assert.equal(f.run().result.task_status, 'complete');
});
test('a supported assessment can reject a candidate and still be complete', t => {
  const f = fixture(t, 'assessment'); f.assessment.candidate_decision = 'reject_candidate';
  assert.equal(f.run().result.task_status, 'complete');
});
test('omitted mandatory evidence remains unresolved', t => {
  const f = fixture(t); f.assessment.checks.pop(); assert.equal(f.run().result.task_status, 'continue');
});
test('unqualified favorable judgments cannot establish complete', t => {
  const f = fixture(t); f.assessment.checks[0].qualification = 'unqualified';
  assert.equal(f.run().result.task_status, 'continue');
});
test('a stale evidence digest cannot establish complete', t => {
  const f = fixture(t); fs.appendFileSync(path.join(f.root, 'execution.json'), 'changed');
  assert.equal(f.run().result.task_status, 'continue');
});
test('missing and empty evidence cannot establish complete', t => {
  const f = fixture(t); f.assessment.checks[0].evidence = [f.evidence('empty.txt', '')];
  f.assessment.checks[1].evidence = [{ path: 'absent.txt', sha256: 'a'.repeat(64) }];
  assert.equal(f.run().result.task_status, 'continue');
});
test('behavioral contracts cannot omit execution from their requirements', t => {
  const f = fixture(t); f.contract.required_checks = f.contract.required_checks.filter(x => x.kind !== 'behavioral_execution');
  const r = f.run(); assert.equal(r.code, 2); assert.equal(r.result.valid, false); assert.notEqual(r.result.task_status, 'complete');
});
test('changed contracts cannot reuse an old assessment identity', t => {
  const f = fixture(t); f.assessment.contract_sha256 = '0'.repeat(64);
  assert.equal(f.run().code, 2);
});
test('equivalent uppercase digests retain the same contract identity', t => {
  const f = fixture(t); f.assessment.contract_sha256 = sha(JSON.stringify(f.contract, null, 2)).toUpperCase();
  assert.equal(f.run().result.task_status, 'complete');
});
test('assessment cannot redefine the frozen scope', t => {
  const f = fixture(t); f.assessment.scope = 'design_only'; assert.equal(f.run().code, 2);
});
test('duplicate requirements and duplicate judgments are rejected', t => {
  const f = fixture(t); f.contract.required_checks.push({ ...f.contract.required_checks[0] });
  f.assessment.checks.push({ ...f.assessment.checks[0] }); assert.equal(f.run().code, 2);
});
test('truthy strings cannot pretend to authorize an action', t => {
  const f = fixture(t); f.assessment.checks[0].status = 'unverified';
  f.assessment.actions.push({ id: 'bad', description: 'Run it', resolves: ['R0'], authorized: 'true', feasible: true });
  assert.equal(f.run().code, 2);
});
test('scope source must contain its quoted user instruction', t => {
  const f = fixture(t); f.contract.scope_basis.quote = 'User requested design only'; assert.equal(f.run().code, 2);
});
test('evidence outside the declared root is not accepted', t => {
  const f = fixture(t); f.assessment.checks[0].evidence = [{ path: '../outside.txt', sha256: 'a'.repeat(64) }];
  assert.equal(f.run().result.task_status, 'continue');
});

test('CLI accepts cwd-relative input paths inside an explicit attempt root', t => {
  const f = fixture(t); assert.equal(f.run().code, 0);
  const prefix = path.basename(f.root);
  for (const assessment of [path.join(prefix, 'assessment.json'), 'assessment.json']) {
    const r = spawnSync(process.execPath, [cli, path.join(prefix, 'contract.json'), assessment, '--root', f.root],
      { cwd: path.dirname(f.root), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(JSON.parse(r.stdout).task_status, 'complete');
  }
});

test('CLI keeps an existing root-relative input authoritative', t => {
  const f = fixture(t); assert.equal(f.run().code, 0);
  const prefix = path.basename(f.root);
  fs.mkdirSync(path.join(f.root, prefix));
  fs.writeFileSync(path.join(f.root, prefix, 'contract.json'), 'invalid JSON');
  const r = spawnSync(process.execPath, [cli, path.join(prefix, 'contract.json'), 'assessment.json', '--root', f.root],
    { cwd: path.dirname(f.root), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).valid, false);
});

test('CLI does not fall back to a cwd input outside the attempt root', t => {
  const f = fixture(t); assert.equal(f.run().code, 0);
  const other = fixture(t); assert.equal(other.run().code, 0);
  const r = spawnSync(process.execPath, [cli, path.join(path.basename(other.root), 'contract.json'), 'assessment.json', '--root', f.root],
    { cwd: path.dirname(f.root), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).valid, false);
});

test('CLI fallback checks the real destination of a directory link', t => {
  const f = fixture(t); assert.equal(f.run().code, 0);
  const other = fixture(t); assert.equal(other.run().code, 0);
  fs.symlinkSync(other.root, path.join(f.root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  const r = spawnSync(process.execPath, [cli, path.join(path.basename(f.root), 'linked', 'contract.json'), 'assessment.json', '--root', f.root],
    { cwd: path.dirname(f.root), encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).valid, false);
});

test('CLI preserves absolute input paths', t => {
  const f = fixture(t); assert.equal(f.run().code, 0);
  const r = spawnSync(process.execPath, [cli, path.join(f.root, 'contract.json'), path.join(f.root, 'assessment.json'), '--root', f.root],
    { cwd: path.dirname(f.root), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).task_status, 'complete');
});
test('an observed failure on the old version cannot also prove a portfolio outcome', t => {
  const f = broadFixture(t);
  f.contract.objective = { kind: 'repair', outcome_check: 'R0', baseline_red_check: 'red' };
  f.assessment.candidate_decision = 'retain_candidate';
  f.contract.objective.regression = {method:'executable', suite:f.evidence('cases.txt','Export CSV, TSV, preview'), rule:'Preserve rows', variant:'TSV', boundary:'Preview', green_check:'R1'};
  const suite_sha256 = f.contract.objective.regression.suite.sha256;
  Object.assign(f.assessment.checks[1], {suite_sha256, replay:'pass', transfer:'pass', boundary:'pass', refactored:false});
  f.contract.required_checks.push({ id: 'red', kind: 'behavioral_execution', description: 'Old export lost a record' });
  f.inventory.targets[0].families[2].outcomes[0].check_id = 'red';
  f.bindInventory();
  f.assessment.checks.find(c => c.id === 'R0').resolution = 'resolved';
  f.assessment.checks.push({ id: 'red', status: 'pass', qualification: 'qualified',
    observation: 'target_failure_before_edit', suite_sha256, generalization_review:'pass', evidence: [f.evidence('baseline.txt', 'Export lost one record.')] });
  assert.equal(f.run().code, 2);
});

test('a separate parent judgment still needs more than an observation of the old failure', t => {
  const f = broadFixture(t);
  const proof = f.evidence('comparison.txt', 'Original export lost one record. Candidate export preserved it.');
  f.contract.objective = { kind: 'repair', outcome_check: 'R0', baseline_red_check: 'red' };
  f.assessment.candidate_decision = 'retain_candidate';
  f.contract.objective.regression = {method:'executable', suite:f.evidence('cases.txt','Export CSV, TSV, preview'), rule:'Preserve rows', variant:'TSV', boundary:'Preview', green_check:'R1'};
  const suite_sha256 = f.contract.objective.regression.suite.sha256;
  Object.assign(f.assessment.checks[1], {suite_sha256, replay:'pass', transfer:'pass', boundary:'pass', refactored:false});
  f.contract.required_checks.push({ id: 'red', kind: 'behavioral_execution', description: 'Original export loses a record' });
  f.assessment.checks.find(c => c.id === 'R0').resolution = 'resolved';
  f.assessment.checks.push({ id: 'red', status: 'pass', qualification: 'qualified',
    observation: 'target_failure_before_edit', suite_sha256, generalization_review:'pass', evidence: [proof] });
  const parent = f.assessment.checks.find(c => c.id === 'export');
  parent.observation = 'target_failure_before_edit';
  parent.evidence = [proof];
  const result = f.run();
  assert.equal(result.code, 3);
  assert.deepEqual(result.result.unresolved.map(item => item.id), ['export']);
  f.assessment.blockers.push({ id: 'export-service', affects: ['export'], reason: 'Export service is offline',
    evidence: [f.evidence('offline.txt', 'Export service unavailable during replay.')] });
  assert.equal(f.run().code, 4);
  f.assessment.actions.push({ id: 'local-export', resolves: ['export'], description: 'Replay the same export locally',
    authorized: true, feasible: true });
  assert.equal(f.run().code, 3);
  delete parent.observation;
  assert.equal(f.run().code, 0);
});
