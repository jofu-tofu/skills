#!/usr/bin/env node
'use strict';

// Mechanical completion check. Semantic scope, evidence relevance and qualification
// remain the responsibility of the workflow and its grader; see ApproveSkill.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const text = value => typeof value === 'string' && value.trim().length > 0;
const list = value => Array.isArray(value);
const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

function evidenceStatus(refs, root) {
  if (!list(refs) || !refs.length) return { valid: false, reason: 'No evidence references.' };
  for (const ref of refs) {
    if (!ref || !text(ref.path) || !/^[a-f0-9]{64}$/i.test(ref.sha256 || ''))
      return { valid: false, reason: 'Evidence requires a path and SHA-256 digest.' };
    const file = path.resolve(root, ref.path);
    if (!inside(root, file)) return { valid: false, reason: 'Evidence is outside the attempt root.' };
    try {
      const real = fs.realpathSync(file);
      if (!inside(root, real)) return { valid: false, reason: 'Evidence resolves outside the attempt root.' };
      const stat = fs.statSync(real);
      if (!stat.isFile() || !stat.size) return { valid: false, reason: 'Evidence is not a nonempty file.' };
      if (digest(fs.readFileSync(real)) !== ref.sha256.toLowerCase())
        return { valid: false, reason: 'Evidence digest does not match.' };
    } catch (error) {
      return { valid: false, reason: 'Evidence is unavailable: ' + error.code };
    }
  }
  return { valid: true };
}

// Validate recorded provenance. The coordinator still reviews transcripts and grades the actual decisions.
function readerFailure(regression, run, originalRun, root, candidate) {
  if (!text(run?.reader_id) || run.reader_id.trim() === regression.author_id.trim() || run.blind !== true)
    return 'Require a fresh independent reader without the answer key or author context.';
  if (!evidenceStatus([run.version, run.transcript], root).valid ||
      run.inputs_sha256 !== regression.inputs.sha256)
    return 'Provide the recorded skill version, transcript and matching frozen reader inputs.';
  if (!candidate) {
    if (run.version.sha256 !== regression.original.sha256 || run.verdict !== 'fail')
      return 'The original reader must actually miss the requirement. Diagnose a pass or keep the original.';
  } else if (run.verdict !== 'pass' || run.reader_id.trim() === originalRun?.reader_id?.trim?.() ||
             run.version.sha256.toLowerCase() === regression.original.sha256.toLowerCase() ||
             run.transcript.sha256.toLowerCase() === originalRun?.transcript?.sha256?.toLowerCase?.()) {
    return 'Require a separate reader and transcript demonstrating success on the revised skill.';
  }
}

function checkCompletion(contract, assessment, root, contractDigest, { beforeEdit = false } = {}) {
  root = fs.realpathSync(root);
  const errors = [];
  const invalid = () => ({ schema_version: 1, valid: false, task_status: 'continue',
    candidate_decision: assessment?.candidate_decision ?? null, errors,
    next_actions: [{ id: 'repair-completion-input', description: 'Correct the contract or assessment before deciding completion.' }] });
  if (!contract || !assessment || typeof contract !== 'object' || typeof assessment !== 'object') {
    errors.push('Contract and assessment must be objects.'); return invalid();
  }
  if (contract.schema_version !== 1 || assessment.schema_version !== 1) errors.push('Unsupported schema version.');
  if (!['behavioral', 'design_only', 'maintenance', 'assessment'].includes(contract.scope)) errors.push('Invalid scope.');
  if (!text(contract.requested_result)) errors.push('requested_result is required.');
  const basis = contract.scope_basis;
  const basisCheck = evidenceStatus(basis ? [basis] : [], root);
  if (!basisCheck.valid || !text(basis?.quote)) errors.push('scope_basis requires a quoted, hashed source.');
  else if (!fs.readFileSync(path.resolve(root, basis.path), 'utf8').includes(basis.quote)) errors.push('Scope quote is absent from its source.');
  if (typeof assessment.contract_sha256 !== 'string' || assessment.contract_sha256.toLowerCase() !== contractDigest)
    errors.push('Assessment does not match the frozen contract digest.');
  for (const field of ['scope', 'requested_result', 'task_status', 'depth', 'coverage_inventory', 'scope_review_check', 'objective'])
    if (Object.hasOwn(assessment, field)) errors.push('Assessment cannot redefine ' + field + '.');
  if (!['retain_candidate', 'retain_baseline', 'reject_candidate', 'revise', 'defer'].includes(assessment.candidate_decision)) errors.push('Invalid candidate_decision.');
  const requirements = contract.required_checks;
  if (!list(requirements) || !requirements.length) errors.push('At least one required check is needed.');
  const ids = new Set();
  for (const requirement of list(requirements) ? requirements : []) {
    if (!text(requirement?.id) || ids.has(requirement.id)) errors.push('Required check IDs must be nonempty and unique.');
    ids.add(requirement?.id);
    if (!['outcome', 'behavioral_execution', 'preservation', 'deliverable'].includes(requirement?.kind) || !text(requirement?.description))
      errors.push('Each required check needs a supported kind and description.');
  }
  if (contract.scope === 'behavioral' && !(list(requirements) ? requirements : []).some(r => r?.kind === 'behavioral_execution'))
    errors.push('Behavioral scope requires a behavioral_execution check.');
  // Additive for historical contracts. New behavioral updates bind their objective
  // before editing; candidate rejection cannot substitute for outcome resolution.
  const objective = contract.objective;
  const baselineRedId = objective?.baseline_red_check;
  const retainingEdit = contract.scope === 'behavioral' && assessment.candidate_decision === 'retain_candidate' && !beforeEdit;
  const regression = objective?.regression;
  if (beforeEdit || retainingEdit || baselineRedId !== undefined || regression !== undefined) {
    if (!['agent', 'executable'].includes(regression?.method))
      errors.push('Specify regression.method as agent for model decisions or executable for direct program behavior.');
    if (regression?.method === 'agent' && (!text(regression.author_id) ||
        !evidenceStatus([regression.inputs, regression.original], root).valid))
      errors.push('Freeze author_id, reader inputs and the original skill version before agent trials.');
    const executionChecks = (list(requirements) ? requirements : []).filter(r => r?.kind === 'behavioral_execution');
    if (!text(baselineRedId) ||
        !executionChecks.some(r => r.id === baselineRedId) ||
        !executionChecks.some(r => r.id !== baselineRedId))
      errors.push('A behavioral edit needs a separate baseline-red check of kind behavioral_execution.');
    if (!text(regression?.green_check) || regression.green_check === baselineRedId ||
        !executionChecks.some(r => r.id === regression.green_check))
      errors.push('Declare a separate green execution check.');
    if (![regression?.rule, regression?.variant, regression?.boundary].every(text) ||
        !evidenceStatus([regression?.suite], root).valid)
      errors.push('Freeze a valid regression suite, behavior rule, independent variant and boundary.');
  }
  if (objective !== undefined) {
    if (!objective || !['repair', 'enhancement', 'suggestion'].includes(objective.kind))
      errors.push('objective.kind must be repair, enhancement or suggestion.');
    if (contract.scope !== 'behavioral') errors.push('objective is only supported for behavioral scope.');
    if (objective && ['repair', 'enhancement'].includes(objective.kind)) {
      const outcome = (list(requirements) ? requirements : []).find(r => r?.id === objective.outcome_check);
      if (!text(objective.outcome_check) || outcome?.kind !== 'outcome')
        errors.push('A repair or enhancement objective requires a declared outcome check.');
    }
  }
  if (contract.depth !== undefined && !['focused', 'comprehensive'].includes(contract.depth)) errors.push('Invalid improvement depth.');
  // Broad work binds the parent inventory independently of a round's selected checks.
  // Hashes cannot prove semantic completeness; the scope-review outcome supplies that review.
  const parentChecks = new Set();
  if (contract.depth === 'comprehensive') {
    const coverage = evidenceStatus(contract.coverage_inventory ? [contract.coverage_inventory] : [], root);
    if (!coverage.valid) errors.push('Comprehensive depth requires a valid parent coverage inventory: ' + coverage.reason);
    else {
      try {
        const inventory = JSON.parse(fs.readFileSync(path.resolve(root, contract.coverage_inventory.path), 'utf8'));
        const byId = new Map((list(requirements) ? requirements : []).map(r => [r.id, r]));
        // The pre-edit failure describes the old version and cannot stand in for a parent result.
        function ownCheck(id, role) {
          const check = byId.get(id);
          if (!text(id) || !check || check.kind === 'deliverable' || id === baselineRedId || parentChecks.has(id))
            errors.push(role + ' needs its own declared non-deliverable check; evidence may be shared, judgments may not.');
          parentChecks.add(id);
        }
        ownCheck(contract.scope_review_check, 'Parent scope review');
        if (inventory.schema_version !== 1 || !list(inventory.targets) || !inventory.targets.length)
          errors.push('Coverage inventory needs schema_version 1 and nonempty targets.');
        const targetIds = new Set(), outcomeIds = new Set();
        for (const target of list(inventory.targets) ? inventory.targets : []) {
          if (!text(target?.id) || targetIds.has(target.id) || !text(target?.purpose)) errors.push('Coverage targets need unique IDs and a purpose.');
          targetIds.add(target?.id);
          ownCheck(target?.structure_check, 'Structural review for ' + target?.id);
          if (!list(target?.families) || !target.families.length) errors.push('Each target needs supported task families.');
          const familyIds = new Set();
          for (const family of list(target?.families) ? target.families : []) {
            if (!text(family?.id) || familyIds.has(family.id)) errors.push('Task family IDs must be nonempty and unique within their target.');
            familyIds.add(family?.id);
            if (!list(family?.outcomes) || !family.outcomes.length) errors.push('Each family needs observable outcomes.');
            for (const outcome of list(family?.outcomes) ? family.outcomes : []) {
              if (!text(outcome?.id) || outcomeIds.has(outcome.id) || !text(outcome?.description)) errors.push('Coverage outcomes need unique IDs and descriptions.');
              outcomeIds.add(outcome?.id);
              ownCheck(outcome?.check_id, 'Outcome ' + outcome?.id);
            }
          }
        }
      } catch (error) { errors.push('Cannot read parent coverage inventory: ' + error.message); }
    }
  }
  if (!list(assessment.checks) || !list(assessment.actions) || !list(assessment.blockers)) errors.push('checks, actions and blockers must be arrays.');
  const judgments = new Map();
  for (const check of list(assessment.checks) ? assessment.checks : []) {
    if (!text(check?.id) || judgments.has(check.id) || !['pass', 'fail', 'unverified'].includes(check?.status))
      errors.push('Check judgments need unique IDs and pass/fail/unverified status.');
    judgments.set(check?.id, check);
  }
  function validateOperations(operations, key, action) {
    const names = new Set();
    for (const item of list(operations) ? operations : []) {
      if (!text(item?.id) || names.has(item.id)) errors.push('Action/blocker IDs must be unique.');
      names.add(item?.id);
      if (!list(item?.[key]) || !item[key].length || item[key].some(id => !ids.has(id))) errors.push('Actions/blockers must reference declared requirements.');
      if (!text(action ? item?.description : item?.reason)) errors.push('Action/blocker explanation is required.');
      if (action && (typeof item.authorized !== 'boolean' || typeof item.feasible !== 'boolean')) errors.push('Action authorization and feasibility must be booleans.');
    }
  }
  validateOperations(assessment.actions, 'resolves', true);
  validateOperations(assessment.blockers, 'affects', false);
  if (errors.length) return invalid();

  const disproved = !beforeEdit && objective?.kind === 'repair' &&
    assessment.candidate_decision === 'retain_baseline' &&
    judgments.get(objective.outcome_check)?.resolution === 'disproven';
  const activeRequirements = beforeEdit
    ? requirements.filter(requirement => requirement.id === baselineRedId)
    : requirements.filter(requirement => !disproved || requirement.id !== baselineRedId);
  const unresolved = [];
  for (const requirement of activeRequirements) {
    const check = judgments.get(requirement.id);
    let reason;
    if (!check || check.status !== 'pass') reason = check ? 'Check is ' + check.status + '.' : 'Required check was omitted.';
    else if (requirement.id === baselineRedId && check.observation !== 'target_failure_before_edit')
      reason = 'The baseline test must fail for the reported behavior before editing.';
    else if (requirement.id === baselineRedId &&
        (check.generalization_review !== 'pass' || check.suite_sha256 !== regression.suite.sha256))
      reason = 'Review generalization and verify the original failed the frozen suite.';
    else if (requirement.id !== baselineRedId && check.observation === 'target_failure_before_edit' &&
        (retainingEdit || parentChecks.has(requirement.id)))
      reason = 'The original failure cannot establish a retained outcome.';
    else if (retainingEdit && requirement.id === regression.green_check) {
      if (check.suite_sha256 !== regression.suite.sha256 || check.replay !== 'pass' ||
          check.transfer !== 'pass' || check.boundary !== 'pass')
        reason = 'Pass the frozen replay, independent transfer and boundary cases.';
      else if (typeof check.refactored !== 'boolean' || (check.refactored &&
          (!evidenceStatus(check.before_refactor, root).valid ||
           check.before_refactor.some(ref => check.evidence?.some(final => final.sha256 === ref.sha256)))))
        reason = 'Declare refactoring and supply separate green evidence from before any refactor.';
    }
    else if (objective && ['repair', 'enhancement'].includes(objective.kind) && requirement.id === objective.outcome_check &&
      !(check.resolution === 'resolved' || (objective.kind === 'repair' && check.resolution === 'disproven')))
      reason = 'Required outcome lacks an explicit resolved' + (objective.kind === 'repair' ? '/disproven' : '') + ' disposition; finishing an experiment is not resolution.';
    if (!reason && regression?.method === 'agent' &&
        (requirement.id === baselineRedId || (retainingEdit && requirement.id === regression.green_check))) {
      reason = readerFailure(regression, check.run, judgments.get(baselineRedId)?.run, root,
        requirement.id === regression.green_check);
    }
    if (!reason && requirement.kind !== 'deliverable' && check.qualification !== 'qualified')
      reason = 'A favorable judgment lacks qualified measurement.';
    if (!reason) {
      const evidence = evidenceStatus(check.evidence, root);
      if (!evidence.valid) reason = evidence.reason;
    }
    if (reason) unresolved.push({ id: requirement.id, reason });
  }
  const result = { schema_version: 1, valid: true, contract_sha256: contractDigest,
    candidate_decision: assessment.candidate_decision, task_status: 'complete', unresolved, next_actions: [] };
  if (!unresolved.length) return result;
  const pending = new Set(unresolved.map(x => x.id));
  const available = assessment.actions.filter(a => a.authorized && a.feasible && a.resolves.some(id => pending.has(id)));
  if (available.length) return { ...result, task_status: 'continue', next_actions: available };
  const supportedBlockers = assessment.blockers.filter(b => b.affects.some(id => pending.has(id)) && evidenceStatus(b.evidence, root).valid);
  const covered = new Set(supportedBlockers.flatMap(b => b.affects));
  if (unresolved.every(item => covered.has(item.id))) return { ...result, task_status: 'blocked', blockers: supportedBlockers,
    next_actions: supportedBlockers.map(b => ({ id: 'resolve-' + b.id, description: b.reason, resolves: b.affects })) };
  return { ...result, task_status: 'continue', next_actions: [{ id: 'plan-next-check',
    description: 'Identify and perform the next discriminating check for unresolved required outcomes; absent planning is not a blocker.',
    resolves: unresolved.filter(x => !covered.has(x.id)).map(x => x.id) }] };
}

function readInput(input, root) {
  try {
    return fs.readFileSync(path.resolve(root, input));
  } catch (error) {
    // Preserve root-relative precedence. Accept cwd-relative CLI operands only
    // when their real destination belongs to the same attempt.
    if (error.code !== 'ENOENT' || path.isAbsolute(input)) throw error;
    try {
      const alternate = fs.realpathSync(path.resolve(input));
      if (inside(fs.realpathSync(root), alternate)) return fs.readFileSync(alternate);
    } catch { /* Retain the original input error. */ }
    throw error;
  }
}

function main(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log('Usage: node CheckCompletion.cjs [--before-edit] contract.json assessment.json [--root attempt-directory]\nInputs resolve relative to --root first; missing relative inputs may resolve from cwd only inside that root. Evidence always resolves from --root.\nExit: 0 complete for the requested check; 3 continue; 4 blocked; 2 invalid input. See Templates/Improvement/Completion.md.'); return;
  }
  const beforeEdit = args[0] === '--before-edit';
  if (beforeEdit) args = args.slice(1);
  let result;
  try {
    if (!(args.length === 2 || (args.length === 4 && args[2] === '--root'))) throw Error('Expected contract, assessment and optional --root.');
    const root = path.resolve(args[3] || process.cwd());
    const body = readInput(args[0], root);
    const assessment = JSON.parse(readInput(args[1], root).toString('utf8'));
    result = checkCompletion(JSON.parse(body.toString('utf8')), assessment, root, digest(body), { beforeEdit });
  } catch (error) {
    result = { schema_version: 1, valid: false, task_status: 'continue', candidate_decision: null,
      errors: [error.message], next_actions: [{ id: 'repair-completion-input', description: 'Repair the unavailable or malformed input.' }] };
  }
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = !result.valid ? 2 : result.task_status === 'complete' ? 0 : result.task_status === 'blocked' ? 4 : 3;
}

module.exports = { checkCompletion };
if (require.main === module) main(process.argv.slice(2));
