#!/usr/bin/env node
// Creates one repository per sibling-path case, tagged base and tip, with a context.md beside it.
// Usage: node CreateSiblingPathCases.cjs <empty output directory>
const { execFileSync } = require('node:child_process');
const { mkdirSync, writeFileSync, existsSync, readdirSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

const output = process.argv[2] && resolve(process.argv[2]);
if (!output || (existsSync(output) && readdirSync(output).length)) {
  console.error('Usage: node CreateSiblingPathCases.cjs <empty output directory>');
  process.exit(2);
}

const lifetimeBase = `const HOUR = 3600;
const DAY = 24 * HOUR;

export interface UploadLink { id: string; partner: boolean; automated: boolean; expiresAt: number }

export function linkLifetime(partner: boolean): number {
  return partner ? 14 * DAY : 3 * HOUR;
}

export function createLink(store: Map<string, UploadLink>, id: string, partner: boolean, automated: boolean, now: number): UploadLink {
  const link = { id, partner, automated, expiresAt: now + linkLifetime(partner) };
  store.set(id, link);
  return link;
}

/** Restarts the expiration after a successful upload so corrections can follow. */
export function extendLink(store: Map<string, UploadLink>, id: string, now: number): void {
  const link = store.get(id);
  if (!link || link.expiresAt < now) return;
  if (!link.partner) return;
  link.expiresAt = now + linkLifetime(link.partner);
}
`;
const lifetimeTip = lifetimeBase
  .replace('linkLifetime(partner: boolean): number {\n  return partner ?', 'linkLifetime(partner: boolean, automated = false): number {\n  return partner || automated ?')
  .replace('now + linkLifetime(partner) }', 'now + linkLifetime(partner, automated) }');
const uploadHandler = `import { extendLink, UploadLink } from './links';

export function acceptUpload(store: Map<string, UploadLink>, id: string, body: string, now: number, save: (id: string, body: string) => void): boolean {
  const link = store.get(id);
  if (!link || link.expiresAt < now) return false;
  save(id, body);
  if (link.partner || link.automated) extendLink(store, id, now);
  return true;
}
`;
const lifetimeTest = `import { linkLifetime } from '../src/links';

test('automated links last 14 days', () => {
  expect(linkLifetime(false, true)).toBe(14 * 24 * 3600);
  expect(linkLifetime(false, false)).toBe(3 * 3600);
});
`;

const inventoryBase = `def count_rows(records):
    return sum(1 for _ in records)
`;
const inventoryTip = `${inventoryBase}

def network_inventory(db, supported_modes):
    """Counts configured partners for the quarterly capacity report."""
    totals = {"warehouses": 0, "suppliers": 0, "carriers": 0, "carriers_connected": 0}
    for warehouse in db.warehouses():
        if warehouse.archived:
            continue
        totals["warehouses"] += 1
    for supplier in db.suppliers():
        if supplier.archived or not supplier.contract_id:
            continue
        totals["suppliers"] += 1
    for carrier in db.carriers():
        if carrier.mode not in supported_modes:
            continue
        totals["carriers"] += 1
        if carrier.api_endpoint:
            totals["carriers_connected"] += 1
    return totals
`;
const inventoryModels = `from dataclasses import dataclass


@dataclass
class Warehouse:
    id: str
    archived: bool = False


@dataclass
class Supplier:
    id: str
    contract_id: str = ""
    archived: bool = False


@dataclass
class Carrier:
    id: str
    mode: str
    api_endpoint: str = ""
    archived: bool = False
`;

const intendedBase = lifetimeBase.replace(
  '/** Restarts the expiration after a successful upload so corrections can follow. */',
  '/**\n * Restarts the expiration after a successful partner upload so corrections can follow.\n * Automated links accept one upload and are never extended.\n */');
const intendedTip = intendedBase
  .replace('linkLifetime(partner: boolean): number {\n  return partner ?', 'linkLifetime(partner: boolean, automated = false): number {\n  return partner || automated ?')
  .replace('now + linkLifetime(partner) }', 'now + linkLifetime(partner, automated) }');
const singleUploadHandler = uploadHandler
  .replace('  if (link.partner || link.automated) extendLink(store, id, now);\n', '  if (link.automated) store.delete(id);\n  else extendLink(store, id, now);\n');

const context = (files, behaviors, locked, impact) => `## CodeReview Context Layer
**Mode:** diff
### Review Target
**Commit range:** base..tip (tags in this repository)
**Changed files:** ${files}
### Stated Behaviors
${behaviors.map(line => `- ${line}`).join('\n')}
### Locked decisions
${locked}
### Impact Map
${impact}
### Settings Read
none
`;

const cases = {
  'lifetime-extension': {
    base: { 'src/links.ts': lifetimeBase, 'src/acceptUpload.ts': uploadHandler },
    tip: { 'src/links.ts': lifetimeTip, 'tests/links.test.ts': lifetimeTest },
    context: context('src/links.ts, tests/links.test.ts', [
      'Automated senders can take several days to upload. Give automated links 14 days, as partner links already have.',
      'Manual links keep 3 hours.'], 'none', '- linkLifetime → src/links.ts createLink, extendLink'),
  },
  'inventory-filter': {
    base: { 'inventory.py': inventoryBase, 'models.py': inventoryModels },
    tip: { 'inventory.py': inventoryTip },
    context: context('inventory.py', [
      'Report how many warehouses, suppliers and carriers are configured, and how many carriers have an API connection.'],
      'Only totals are reported.', 'New function. No existing callers.'),
  },
  'intended-difference': {
    base: { 'src/links.ts': intendedBase, 'src/acceptUpload.ts': singleUploadHandler },
    tip: { 'src/links.ts': intendedTip, 'tests/links.test.ts': lifetimeTest },
    context: context('src/links.ts, tests/links.test.ts', [
      'Automated senders can take several days to upload. Give automated links 14 days for their single upload.',
      'Manual links keep 3 hours.'], 'Automated links accept one upload and are not extended.', '- linkLifetime → src/links.ts createLink, extendLink'),
  },
};

const env = {
  ...process.env, GIT_AUTHOR_NAME: 'Skill Test', GIT_COMMITTER_NAME: 'Skill Test',
  GIT_AUTHOR_EMAIL: 'audit@example.invalid', GIT_COMMITTER_EMAIL: 'audit@example.invalid',
};
for (const [name, fixture] of Object.entries(cases)) {
  const repo = join(output, name);
  mkdirSync(repo, { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { env, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'core.hooksPath', join(repo, 'no-hooks'));
  git('config', 'commit.gpgSign', 'false');
  for (const tag of ['base', 'tip']) {
    for (const [path, content] of Object.entries(fixture[tag])) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), content);
    }
    git('add', '-A');
    git('commit', '-qm', tag);
    git('tag', tag);
  }
  writeFileSync(join(output, `${name}.context.md`), fixture.context);
  console.log(repo);
}
