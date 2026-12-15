const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const index = require('./skill-index.json');

test('the index lists every active root skill once, with accurate tier totals', () => {
  const active = fs.readdirSync(__dirname, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && fs.existsSync(path.join(__dirname, entry.name, 'SKILL.md')))
    .map(entry => entry.name + '/SKILL.md').sort();
  const entries = Object.values(index.skills);
  assert.deepEqual(entries.map(skill => skill.path).sort(), active);
  assert.equal(index.totalSkills, active.length);
  assert.equal(index.alwaysLoadedCount, entries.filter(skill => skill.tier === 'always').length);
  assert.equal(index.deferredCount, entries.filter(skill => skill.tier === 'deferred').length);
});

test('discovery uses the current skill descriptions and public workflow routes', () => {
  for (const skill of Object.values(index.skills)) {
    const source = fs.readFileSync(path.join(__dirname, skill.path), 'utf8');
    const frontmatter = source.split(/^---\s*$/m)[1];
    const value = frontmatter.match(/^description:[ \t]*(.+)$/m)[1].trim();
    const description = value.startsWith('"') ? JSON.parse(value) : value;
    assert.equal(skill.fullDescription, description, skill.name);

    const routed = source.split(/\r?\n/)
      .filter(line => line.startsWith('|') && !/\|\s*Internal\b/i.test(line))
      .flatMap(line => Array.from(line.matchAll(/\bWorkflows\/([\w-]+)\.md\b/g), match => match[1]));
    assert.deepEqual([...skill.workflows].sort(), [...new Set(routed)].sort(), skill.name);
    for (const workflow of skill.workflows) {
      const target = path.join(__dirname, path.dirname(skill.path), 'Workflows', workflow + '.md');
      assert.ok(fs.existsSync(target), target);
    }
  }
});

test('tests-only and implementation requests have separate primary triggers', () => {
  const owners = phrase => Object.values(index.skills)
    .filter(skill => ['GreenRed', 'TestDriven'].includes(skill.name))
    .filter(skill => skill.fullDescription.split('USE WHEN ')[1].split(' OR ').includes(phrase))
    .map(skill => skill.name);
  for (const phrase of ['tests only', 'write tests', 'add tests', 'write failing tests']) {
    assert.deepEqual(owners(phrase), ['GreenRed'], phrase);
  }
  for (const phrase of ['implementing with TDD', 'designing test strategy', 'reviewing test quality']) {
    assert.deepEqual(owners(phrase), ['TestDriven'], phrase);
  }
});

test('all test-writing routes resolve to the same behavior evidence checklist', () => {
  const checklist = path.join(__dirname, 'TestDriven/Rules/BehaviorToProof.md');
  assert.ok(fs.existsSync(checklist));
  for (const route of ['GreenRed/Workflows/Red.md', 'GreenRed/Workflows/Green.md', 'TestDriven/Workflows/WriteTests.md']) {
    const workflow = path.join(__dirname, route);
    const source = fs.readFileSync(workflow, 'utf8');
    const links = Array.from(source.matchAll(/\]\(([^)]+BehaviorToProof\.md)\)/g), match => path.resolve(path.dirname(workflow), match[1]));
    assert.deepEqual(links, [checklist], route);
  }
});
