import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendMissingMemberEmails,
  buildActiveTeamEmails,
  buildMemberDocId,
  hydrateOrMergeRealtimeSnapshot,
  isSampleExampleEmail,
  mergeMemberEmailLists,
  mergeRealtimeCollectionSnapshot,
  normalizeEmail,
} from './realtimeSync';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

test('normalizeEmail, isSampleExampleEmail, and buildMemberDocId produce deterministic Firestore-valid IDs', () => {
  assert.equal(normalizeEmail('  Staff.Gudang@Gmail.COM '), 'staff.gudang@gmail.com');
  assert.equal(isSampleExampleEmail('hendra.w@whspace360.example'), true);
  assert.equal(isSampleExampleEmail('ahmad.yusuf@gmail.com'), false);
  assert.equal(isSampleExampleEmail(''), true);

  const id1 = buildMemberDocId('Staff.Gudang@Gmail.COM');
  const id2 = buildMemberDocId('staff.gudang@gmail.com');
  const id3 = buildMemberDocId('other.user@gmail.com');

  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
  assert.match(id1, VALID_ID_REGEX);
  assert.match(id3, VALID_ID_REGEX);
});

test('buildActiveTeamEmails always includes bootstrapped admin, excludes inactive and customer_viewer members, and caps at 50', () => {
  const emails = buildActiveTeamEmails(
    [
      { email: 'STAFF1@gmail.com', status: 'active', role: 'warehouse_pic' },
      { email: 'revoked@gmail.com', status: 'inactive', role: 'operational_user' },
      { email: 'client.viewer@gmail.com', status: 'active', role: 'customer_viewer' },
      { email: 'sales@company.co.id', status: 'active', role: 'sales_user' },
      { email: 'staff1@gmail.com', status: 'active', role: 'warehouse_pic' }, // duplicate
    ],
    'ops.pic@gmail.com'
  );

  assert.ok(emails.includes('08plastik@gmail.com'));
  assert.ok(emails.includes('staff1@gmail.com'));
  assert.ok(emails.includes('sales@company.co.id'));
  assert.ok(emails.includes('ops.pic@gmail.com'));
  assert.equal(emails.includes('revoked@gmail.com'), false);
  assert.equal(emails.includes('client.viewer@gmail.com'), false);
  assert.equal(emails.length, 4);

  const many = Array.from({ length: 80 }, (_, i) => ({
    email: `member${i}@company.com`,
    status: 'active',
    role: 'operational_user',
  }));
  assert.equal(buildActiveTeamEmails(many).length, 50);
});

test('mergeMemberEmailLists unions existing and active emails without dropping teammates', () => {
  const merged = mergeMemberEmailLists(
    ['teammate.a@gmail.com', '08plastik@gmail.com'],
    ['teammate.b@gmail.com', 'teammate.a@gmail.com']
  );

  assert.deepEqual(merged, ['08plastik@gmail.com', 'teammate.a@gmail.com', 'teammate.b@gmail.com']);
});

test('appendMissingMemberEmails preserves exact raw existing emails for Firestore hasAll rules', () => {
  const existingRaw = ['Hi.Maul89@gmail.com', '08plastik@gmail.com'];
  const appended = appendMissingMemberEmails(existingRaw, [
    '08plastik@gmail.com',
    'hi.maul89@gmail.com',
    'ops.team@gmail.com',
  ]);

  // Preserves exact legacy string so hasAll(existing().memberEmails) passes in Firestore Rules
  for (const legacy of existingRaw) {
    assert.ok(appended.includes(legacy));
  }
  assert.ok(appended.includes('ops.team@gmail.com'));
  assert.equal(appended.filter((e) => e.toLowerCase() === 'hi.maul89@gmail.com').length, 1);
});

test('mergeRealtimeCollectionSnapshot applies remote add, modify, and delete while protecting in-flight local edits and flagging deferred docs', () => {
  type Item = { id: string; name: string };
  const initial: Item[] = [
    { id: 'obj-1', name: 'Rack A' },
    { id: 'obj-2', name: 'Rack B (local edit)' },
    { id: 'obj-3', name: 'Rack C (will be deleted remotely)' },
  ];

  const pending = new Map<string, number>([['layoutObjects/obj-2', 1]]);
  const lastCommit = new Map<string, number>();

  const res = mergeRealtimeCollectionSnapshot<Item>({
    prev: initial,
    colName: 'layoutObjects',
    changes: [
      { type: 'modified', docId: 'obj-1', data: { id: 'obj-1', name: 'Rack A (remote update)' } },
      { type: 'modified', docId: 'obj-2', data: { id: 'obj-2', name: 'Rack B (stale echo)' } },
      { type: 'removed', docId: 'obj-3' },
      { type: 'added', docId: 'obj-4', data: { id: 'obj-4', name: 'Rack D (new from tablet)' } },
    ],
    deletedDocKeys: new Set<string>(),
    pendingDocCounts: pending,
    lastLocalCommitAt: lastCommit,
    nowMs: 10000,
  });

  assert.equal(res.changed, true);
  assert.deepEqual(res.removedIds, ['obj-3']);
  assert.deepEqual(res.deferredDocIds, ['obj-2']);
  assert.deepEqual(res.next, [
    { id: 'obj-1', name: 'Rack A (remote update)' },
    { id: 'obj-2', name: 'Rack B (local edit)' }, // protected!
    { id: 'obj-4', name: 'Rack D (new from tablet)' },
  ]);

  // Once pending clears and cooldown expires, deferred reconciliation applies remote state cleanly
  const reconciled = mergeRealtimeCollectionSnapshot<Item>({
    prev: res.next,
    colName: 'layoutObjects',
    changes: [{ type: 'modified', docId: 'obj-2', data: { id: 'obj-2', name: 'Rack B (teammate final)' } }],
    deletedDocKeys: new Set<string>(),
    pendingDocCounts: new Map(),
    lastLocalCommitAt: lastCommit,
    nowMs: 12000,
  });
  assert.equal(reconciled.changed, true);
  assert.deepEqual(reconciled.deferredDocIds, []);
  assert.equal(reconciled.next.find((x) => x.id === 'obj-2')?.name, 'Rack B (teammate final)');
});

test('mergeRealtimeCollectionSnapshot ignores deleted seed tombstones on remote re-add', () => {
  type Item = { id: string; name: string };
  const res = mergeRealtimeCollectionSnapshot<Item>({
    prev: [{ id: 'cust-1', name: 'Active Customer' }],
    colName: 'customers',
    changes: [{ type: 'added', docId: 'cust-deleted', data: { id: 'cust-deleted', name: 'Zombie' } }],
    deletedDocKeys: new Set<string>(['customers/cust-deleted']),
    pendingDocCounts: new Map(),
    lastLocalCommitAt: new Map(),
    nowMs: 10000,
  });

  assert.equal(res.changed, false);
  assert.equal(res.next.length, 1);
  assert.deepEqual(res.deferredDocIds, []);
});

test('hydrateOrMergeRealtimeSnapshot prunes seed items deleted on another device on initial Cloud load', () => {
  type Item = { id: string; name: string };
  const localSeeds: Item[] = [
    { id: 'obj-1', name: 'Rack A (seed)' },
    { id: 'obj-deleted-on-pc', name: 'Deleted On PC' },
    { id: 'obj-local-pending', name: 'Created Offline Locally' },
  ];

  const pending = new Map<string, number>([['layoutObjects/obj-local-pending', 1]]);

  const res = hydrateOrMergeRealtimeSnapshot<Item>({
    isInitialSnapshot: true,
    allSnapshotDocs: [
      { docId: 'obj-1', data: { id: 'obj-1', name: 'Rack A (updated on PC)' } },
      { docId: 'obj-new-pc', data: { id: 'obj-new-pc', name: 'New Rack from PC' } },
    ],
    prev: localSeeds,
    colName: 'layoutObjects',
    changes: [],
    deletedDocKeys: new Set(),
    pendingDocCounts: pending,
    lastLocalCommitAt: new Map(),
    nowMs: 10000,
  });

  assert.equal(res.changed, true);
  assert.deepEqual(res.removedIds, ['obj-deleted-on-pc']);
  assert.deepEqual(res.deferredDocIds, ['obj-local-pending']);
  assert.deepEqual(res.next, [
    { id: 'obj-1', name: 'Rack A (updated on PC)' },
    { id: 'obj-new-pc', name: 'New Rack from PC' },
    { id: 'obj-local-pending', name: 'Created Offline Locally' },
  ]);
});

test('dirtyDocKeys protects failed local edits and failed new docs from snapshot revert even after cooldown', () => {
  type Item = { id: string; name: string };
  const dirtyKeys = new Set(['layoutObjects/obj-failed-edit', 'layoutObjects/obj-failed-new']);

  const incremental = mergeRealtimeCollectionSnapshot<Item>({
    prev: [
      { id: 'obj-failed-edit', name: 'Local Unsynced Rename' },
      { id: 'obj-clean', name: 'Old Clean' },
    ],
    colName: 'layoutObjects',
    changes: [
      { type: 'modified', docId: 'obj-failed-edit', data: { id: 'obj-failed-edit', name: 'Cloud Old Name' } },
      { type: 'modified', docId: 'obj-clean', data: { id: 'obj-clean', name: 'Cloud New Clean' } },
    ],
    deletedDocKeys: new Set(),
    dirtyDocKeys: dirtyKeys,
    pendingDocCounts: new Map(),
    lastLocalCommitAt: new Map([['layoutObjects/obj-failed-edit', 1000]]),
    nowMs: 99999,
  });

  assert.equal(incremental.next.find((x) => x.id === 'obj-failed-edit')?.name, 'Local Unsynced Rename');
  assert.equal(incremental.next.find((x) => x.id === 'obj-clean')?.name, 'Cloud New Clean');
  assert.deepEqual(incremental.deferredDocIds, ['obj-failed-edit']);

  const hydrated = hydrateOrMergeRealtimeSnapshot<Item>({
    isInitialSnapshot: true,
    allSnapshotDocs: [
      { docId: 'obj-failed-edit', data: { id: 'obj-failed-edit', name: 'Cloud Old Name' } },
    ],
    prev: [
      { id: 'obj-failed-edit', name: 'Local Unsynced Rename' },
      { id: 'obj-failed-new', name: 'Locally Created Failed Write' },
    ],
    colName: 'layoutObjects',
    changes: [],
    deletedDocKeys: new Set(),
    dirtyDocKeys: dirtyKeys,
    pendingDocCounts: new Map(),
    lastLocalCommitAt: new Map(),
    nowMs: 99999,
  });

  assert.equal(hydrated.next.find((x) => x.id === 'obj-failed-edit')?.name, 'Local Unsynced Rename');
  assert.equal(hydrated.next.find((x) => x.id === 'obj-failed-new')?.name, 'Locally Created Failed Write');
  assert.deepEqual(hydrated.deferredDocIds, ['obj-failed-edit', 'obj-failed-new']);
});
