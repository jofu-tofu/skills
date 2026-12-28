'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const cli = process.env.COMPLETION_CLI || path.join(__dirname, 'CheckCompletion.cjs');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function fixture(kind = 'repair') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillforge-objective-'));
  const evidence = (name, content) => { fs.writeFileSync(path.join(root, name), content); return { path:name, sha256:sha(content) }; };
  const request = kind === 'suggestion' ? 'Try this optional suggestion; keep baseline if it adds no value.' : kind === 'enhancement' ? 'Add the required export capability.' : 'Fix the observed export failure; the first proposed mechanism may be rejected.';
  const proof = evidence('proof.txt', 'Synthetic known-answer evidence; test only the completion contract boundary.');
  const contract = {schema_version:1,scope:'behavioral',requested_result:request,scope_basis:{...evidence('request.txt',request),quote:request},objective:{kind,...(kind === 'suggestion' ? {} : {outcome_check:'outcome'})},required_checks:[{id:'outcome',kind:'outcome',description:kind === 'suggestion' ? 'Bounded suggestion evaluated' : 'Required user outcome established'},{id:'execution',kind:'behavioral_execution',description:'Actual diagnostic executed'},{id:'preservation',kind:'preservation',description:'Required behavior preserved'}]};
  const assessment = {schema_version:1,candidate_decision:'retain_baseline',checks:contract.required_checks.map(r=>({id:r.id,status:'pass',qualification:'qualified',evidence:[proof]})),actions:[],blockers:[]};
  const outcome = assessment.checks[0];
  function run(...flags){const body=JSON.stringify(contract);fs.writeFileSync(path.join(root,'contract.json'),body);assessment.contract_sha256=sha(body);fs.writeFileSync(path.join(root,'assessment.json'),JSON.stringify(assessment));const r=spawnSync(process.execPath,[cli,...flags,'contract.json','assessment.json','--root',root],{encoding:'utf8'});assert.ok(r.stdout,r.stderr);return {code:r.status,...JSON.parse(r.stdout)};}
  return {root,contract,assessment,outcome,proof,evidence,run};
}
test('finished experiment without gap resolution continues despite all generic passes',()=>{const f=fixture(); const r=f.run();assert.equal(r.task_status,'continue');assert.equal(r.code,3);assert.deepEqual(r.unresolved.map(x=>x.id),['outcome']);assert.equal(r.next_actions[0].id,'plan-next-check');});
test('rejected mechanism carries the unresolved outcome to the available next action',()=>{const f=fixture();f.assessment.candidate_decision='reject_candidate';f.outcome.resolution='unresolved';f.assessment.actions.push({id:'alternate',description:'Test the alternate cause',resolves:['outcome'],authorized:true,feasible:true});const r=f.run();assert.equal(r.task_status,'continue');assert.equal(r.next_actions[0].id,'alternate');});
test('unresolved outcome with evidenced access limit is blocked, not complete',()=>{const f=fixture();f.assessment.blockers.push({id:'access',affects:['outcome'],reason:'Required source cannot be accessed',evidence:[f.evidence('denial.txt','Access denied')]});assert.equal(f.run().task_status,'blocked');});
test('repair needs its own outcome check rather than experiment-only coverage',()=>{for(const target of ['absent','execution']){const f=fixture();f.contract.objective.outcome_check=target;assert.equal(f.run().code,2);}});
test('assessment cannot downgrade a repair into a suggestion',()=>{const f=fixture();f.outcome.resolution='resolved';f.assessment.objective={kind:'suggestion'};assert.equal(f.run().code,2);});
test('required enhancement cannot finish by rejecting a mechanism or disproving a failure',()=>{const f=fixture('enhancement');f.outcome.resolution='disproven';assert.equal(f.run().task_status,'continue');});
test('resolved repair can retain baseline when another cause was corrected',()=>{const f=fixture();f.outcome.resolution='resolved';assert.equal(f.run().task_status,'complete');});
test('evidence disproving a suspected gap permits a no-change repair conclusion',()=>{const f=fixture();f.outcome.resolution='disproven';assert.equal(f.run().task_status,'complete');});
test('resolution label without qualified evidence cannot close a repair',()=>{for(const defect of ['missing','unqualified','tampered']){const f=fixture();f.outcome.resolution='resolved';if(defect==='missing')f.outcome.evidence=[];if(defect==='unqualified')f.outcome.qualification='unqualified';if(defect==='tampered')fs.appendFileSync(path.join(f.root,'proof.txt'),'changed');assert.equal(f.run().task_status,'continue');}});
test('bounded suggestion may stop unchanged without claiming a gap resolved',()=>{const f=fixture('suggestion');const r=f.run();assert.equal(r.task_status,'complete');assert.equal(r.candidate_decision,'retain_baseline');});
test('explicitly required enhancement completes with established outcome',()=>{const f=fixture('enhancement');f.outcome.resolution='resolved';assert.equal(f.run().task_status,'complete');});
test('unknown objective cannot silently fall back to optional suggestion',()=>{const f=fixture();f.contract.objective.kind='optional-repair';assert.equal(f.run().code,2);});
test('legacy contracts retain historical behavior without claiming objective enforcement',()=>{const f=fixture();delete f.contract.objective;assert.equal(f.run().task_status,'complete');});

function repairWithBaselineCheck() {
  const f = fixture();
  f.contract.objective.baseline_red_check = 'baseline';
  f.contract.objective.regression = {method:'executable', suite:f.evidence('suite.txt','CSV, TSV, preview'), rule:'Preserve rows', variant:'TSV', boundary:'Preview', green_check:'execution'};
  f.contract.required_checks.push({
    id: 'baseline', kind: 'behavioral_execution',
    description: 'The unchanged original fails the intended reader check.',
  });
  return f;
}

test('a repair cannot enter editing with only a generic execution check', () => {
  const f = fixture();
  const result = f.run('--before-edit');
  assert.equal(result.code, 2);
  assert.match(result.errors.join(' '), /baseline.red check/i);
});

test('the forex lesson incident stays open when the rewrite passed but the original was not tested before editing', () => {
  const f = repairWithBaselineCheck();
  f.outcome.resolution = 'resolved';
  f.assessment.checks.push({
    id: 'baseline', status: 'pass', qualification: 'qualified', observation: 'retrospective_failure',
    evidence: [f.evidence('reader-check.txt', 'The rewrite was edited first. An exact-old-lesson reader check failed afterward.')],
  });
  for (const flags of [[], ['--before-edit']]) {
    const result = f.run(...flags);
    assert.equal(result.code, 3);
    assert.deepEqual(result.unresolved.map(x => x.id), ['baseline']);
  }
});

test('pre-edit requires the original test to fail for the intended reason', () => {
  const f = repairWithBaselineCheck();
  for (const observation of [undefined, 'baseline_pass', 'runner_error']) {
    f.assessment.checks = [{
      id: 'baseline', status: 'pass', qualification: 'qualified', observation, evidence: [f.proof],
    }];
    const result = f.run('--before-edit');
    assert.equal(result.code, 3);
    assert.deepEqual(result.unresolved.map(x => x.id), ['baseline']);
  }
});

test('a verified red test clears pre-edit while the repair outcome remains open', () => {
  const f = repairWithBaselineCheck();
  f.assessment.checks = [{
    id: 'baseline', status: 'pass', qualification: 'qualified', observation: 'target_failure_before_edit',
    generalization_review:'pass', suite_sha256:f.contract.objective.regression.suite.sha256, evidence: [f.proof],
  }];
  assert.equal(f.run('--before-edit').code, 0);
  assert.equal(f.run().code, 3);
  fs.appendFileSync(path.join(f.root, 'proof.txt'), 'changed');
  assert.equal(f.run('--before-edit').code, 3);
});

test('a disproved repair can finish without granting permission to edit', () => {
  const f = repairWithBaselineCheck();
  f.outcome.resolution = 'disproven';
  assert.equal(f.run().code, 0);
  assert.equal(f.run('--before-edit').code, 3);
});

function behaviorCycle(kind = 'repair') {
  const f = fixture(kind);
  const suite = f.evidence('suite.json', JSON.stringify(['export CSV', 'export TSV', 'preview only']));
  f.contract.objective.baseline_red_check = 'red';
  f.contract.objective.regression = {
    method:'executable', suite, rule: 'Preserve every requested row', variant: 'Different delimiter and column order',
    boundary: 'Preview must not write a file', green_check: 'execution',
  };
  f.contract.required_checks.push({id:'red', kind:'behavioral_execution', description:'Original drops a row'});
  f.assessment.candidate_decision = 'retain_candidate';
  f.outcome.resolution = 'resolved';
  f.red = {id:'red', status:'pass', qualification:'qualified', observation:'target_failure_before_edit',
    suite_sha256:suite.sha256, generalization_review:'pass', evidence:[f.evidence('old.txt','Original exported 2 of 3 rows')]};
  f.assessment.checks.push(f.red);
  f.green = f.assessment.checks.find(check => check.id === 'execution');
  Object.assign(f.green, {suite_sha256:suite.sha256, replay:'pass', transfer:'pass', boundary:'pass', refactored:false});
  return f;
}

for (const kind of ['repair','enhancement','suggestion']) {
  test(kind + ' cannot retain an edit without a baseline regression', () => {
    const f = fixture(kind);
    f.assessment.candidate_decision = 'retain_candidate';
    f.outcome.resolution = 'resolved';
    assert.notEqual(f.run().code, 0);
  });
  test(kind + ' accepts a reviewed red and matching green', () => {
    const f = behaviorCycle(kind);
    assert.equal(f.run('--before-edit').code, 0);
    assert.equal(f.run().code, 0);
  });
}
test('an incident alone cannot authorize drafting', () => {
  const f = behaviorCycle();
  delete f.contract.objective.regression.variant;
  assert.notEqual(f.run('--before-edit').code, 0);
});
test('an unreviewed generalization cannot authorize drafting', () => {
  const f = behaviorCycle();
  delete f.red.generalization_review;
  assert.notEqual(f.run('--before-edit').code, 0);
});
test('changed suite content invalidates preflight', () => {
  const f = behaviorCycle();
  f.evidence('suite.json','easier case');
  assert.notEqual(f.run('--before-edit').code, 0);
});
for (const field of ['suite_sha256','replay','transfer','boundary','refactored']) {
  test('green requires ' + field, () => {
    const f = behaviorCycle();
    delete f.green[field];
    assert.notEqual(f.run().code, 0);
  });
}
test('a refactor needs a separate green checkpoint before the final run', () => {
  const f = behaviorCycle();
  f.green.refactored = true;
  assert.notEqual(f.run().code, 0);
  f.green.before_refactor = [f.evidence('first.txt','Initial fix passed the frozen suite')];
  assert.equal(f.run().code, 0);
});


test('dropping the objective cannot authorize a behavioral candidate', () => {
  const f = fixture();
  delete f.contract.objective;
  f.assessment.candidate_decision = 'retain_candidate';
  assert.notEqual(f.run().code, 0);
});

test('a trigger miss on the original cannot double as candidate success', () => {
  const f = behaviorCycle('enhancement');
  f.green.observation = 'target_failure_before_edit';
  assert.notEqual(f.run().code, 0);
});

test('a green result from a different suite cannot establish transfer', () => {
  const f = behaviorCycle('suggestion');
  f.green.suite_sha256 = sha('different suite');
  assert.notEqual(f.run().code, 0);
});

function readerTrial() {
  const f = behaviorCycle('enhancement');
  const inputs = f.evidence('inputs.txt', 'Review the attached state machine');
  const original = f.evidence('original.txt', 'Review state transitions');
  const candidate = f.evidence('candidate.txt', 'Review transitions and reachable sinks');
  Object.assign(f.contract.objective.regression, {method:'agent', author_id:'editor', inputs, original});
  const run = (reader_id, version, verdict, response) => ({
    reader_id, version, inputs_sha256:inputs.sha256, blind:true, verdict,
    transcript:f.evidence(reader_id + '.txt', response),
  });
  f.red.run = run('first', original, 'fail', 'No problems found.');
  f.green.run = run('second', candidate, 'pass', 'The reachable nonfinal state Lost has no exit.');
  return f;
}

test('independent readers may demonstrate a miss and matching recovery', () => {
  const f = readerTrial();
  assert.equal(f.run('--before-edit').code, 0);
  assert.equal(f.run().code, 0);
});
for (const [label, change] of [
  ['undeclared method', f => delete f.contract.objective.regression.method],
  ['manual walkthrough', f => delete f.red.run],
  ['author self-review', f => f.red.run.reader_id = 'editor'],
  ['coached original', f => f.red.run.blind = false],
  ['passing original', f => f.red.run.verdict = 'pass'],
  ['different task', f => f.red.run.inputs_sha256 = sha('other')],
  ['wrong original', f => f.red.run.version = f.green.run.version],
  ['changed transcript', f => f.evidence('first.txt','replacement')],
]) {
  test('reader preflight refuses ' + label, () => {
    const f = readerTrial();
    change(f);
    assert.notEqual(f.run('--before-edit').code, 0);
    assert.notEqual(f.run().code, 0);
  });
}
for (const [label, change] of [
  ['no candidate run', f => delete f.green.run],
  ['same reader', f => f.green.run.reader_id = 'first'],
  ['candidate author', f => f.green.run.reader_id = 'editor'],
  ['coached candidate', f => f.green.run.blind = false],
  ['different task', f => f.green.run.inputs_sha256 = sha('other')],
  ['same version', f => f.green.run.version = f.red.run.version],
  ['reused transcript', f => f.green.run.transcript = f.red.run.transcript],
  ['candidate miss', f => f.green.run.verdict = 'fail'],
]) {
  test('reader retention refuses ' + label, () => {
    const f = readerTrial();
    change(f);
    assert.equal(f.run('--before-edit').code, 0);
    assert.notEqual(f.run().code, 0);
  });
}
