import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesContent = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8'));

test('firestore.rules enforces global default deny and rules_version 2', () => {
  assert.match(rulesContent, /rules_version = '2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
});

test('every collection in firebase-blueprint.json has an explicit match block', () => {
  const collectionNames = Object.keys(blueprint.firestore).map((p) => p.split('/')[1]);
  for (const col of collectionNames) {
    assert.ok(
      rulesContent.includes(`match /${col}/`),
      `Missing match block for collection /${col}`
    );
  }
});

test('Dirty Dozen security invariants are enforced in firestore.rules', () => {
  // Verified email check
  assert.ok(rulesContent.includes('request.auth.token.email_verified == true'));
  // Path variable hardening
  assert.ok(rulesContent.includes('isValidId('));
  // No blanket signed-in reads
  assert.equal(/allow\s+(read|list|get)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rulesContent), false);
  // Strict key validation on create and update
  assert.ok(rulesContent.includes('.keys().hasOnly('));
  assert.ok(rulesContent.includes('.affectedKeys().hasOnly('));
  // Immutable audit logs
  assert.match(rulesContent, /match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
  // Temporal integrity
  assert.ok(rulesContent.includes('incoming().createdAt == request.time'));
  assert.ok(rulesContent.includes('incoming().updatedAt == request.time'));
});

test('layoutSimulations rules allow collaborator updates with baseline fields and non-shrinking memberEmails', () => {
  const simMatch = rulesContent.match(/match \/layoutSimulations\/\{simulationId\}[\s\S]*?\n    \}/)?.[0] || '';
  assert.ok(simMatch.length > 0, 'layoutSimulations match block must exist');
  assert.ok(rulesContent.includes('data.simulatedObjects.size() <= 1000'));
  for (const field of [
    'baselineNetUsableArea',
    'baselineTotalPP',
    'baselineAvailableSqm',
    'baselineAvailablePP',
    'createdBy',
    'memberEmails',
  ]) {
    assert.ok(simMatch.includes(`'${field}'`), `layoutSimulations update allow-list missing '${field}'`);
  }
  assert.ok(simMatch.includes('incoming().memberEmails.hasAll(existing().memberEmails)'));
});
