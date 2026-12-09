import {
	advanceBackfill,
	advanceIncremental,
	bumpPollCounter,
	chunkUids,
	completeFullScan,
	createFolderState,
	DEFAULT_FULL_SCAN_INTERVAL_MS,
	DEFAULT_FULL_SCAN_POLLS,
	emptyState,
	estimateStateBytes,
	filterBackfillUids,
	filterNewUids,
	finishBackfill,
	folderKey,
	isFullScanDue,
	needsUidNextReset,
	needsUidValidityReset,
	nextIncrementalRange,
	normalizeState,
} from '../../src/imap/state.ts';

function assertEquals<T>(actual: T, expected: T, message?: string): void {
	const a = JSON.stringify(actual);
	const e = JSON.stringify(expected);
	if (a !== e) {
		throw new Error(`${message ?? 'assertEquals'}: expected ${e}, got ${a}`);
	}
}

function assert(condition: boolean, message: string): void {
	if (!condition) throw new Error(message);
}

Deno.test('STATE-01 首次建基线：lastUid=UIDNEXT-1，回填从最大值往下', () => {
	const folder = createFolderState(
		1234,
		51,
		30,
		Date.parse('2026-12-07T00:00:00Z'),
	);
	assertEquals(folder.lastUid, 50);
	assertEquals(folder.uidValidity, '1234');
	assertEquals(folder.backfill, { beforeUid: 51, sinceDays: 30, active: true });
	assertEquals(folder.pollsSinceFullScan, 0);
});

Deno.test('STATE-02 增量范围与 n:* 防御过滤', () => {
	assertEquals(nextIncrementalRange(50, 51), null);
	assertEquals(nextIncrementalRange(50, 55), { from: 51, to: 54 });
	// 服务器把 lastUid 自己也返回时，必须过滤掉
	assertEquals(filterNewUids([50, 51, 52], 50), [51, 52]);
	assertEquals(filterNewUids([50], 50), []);
});

Deno.test('STATE-03 回填从新到旧，只处理 beforeUid 之前', () => {
	assertEquals(filterBackfillUids([1, 2, 3, 10, 11], 11), [10, 3, 2, 1]);
	assertEquals(filterBackfillUids([1, 2], 3), [2, 1]);
});

Deno.test('STATE-04 游标推进与回填完成', () => {
	let folder = createFolderState(7, 101, 365);
	folder = advanceIncremental(folder, [101, 102, 103]);
	assertEquals(folder.lastUid, 103);
	folder = advanceBackfill(folder, [99, 98, 97]);
	assertEquals(folder.backfill?.beforeUid, 97);
	folder = finishBackfill(folder);
	assertEquals(folder.backfill?.active, false);
	// 回填完成后再推进增量不受影响
	folder = advanceIncremental(folder, [104]);
	assertEquals(folder.lastUid, 104);
});

Deno.test('STATE-05 UIDVALIDITY / UIDNEXT 重置检测', () => {
	const state = normalizeState({
		v: 1,
		folders: {
			INBOX: { uidValidity: '10', lastUid: 5, pollsSinceFullScan: 0 },
		},
	});
	assert(
		needsUidValidityReset(state, 'INBOX', 10) === false,
		'same validity must not reset',
	);
	assert(
		needsUidValidityReset(state, 'INBOX', 11) === true,
		'changed validity must reset',
	);
	assert(
		needsUidValidityReset(state, 'Archive', 1) === true,
		'missing folder must reset',
	);
	assert(
		needsUidNextReset(createFolderState(1, 10, 0), 9) === true,
		'uidNext shrink must reset',
	);
	assert(
		needsUidNextReset(createFolderState(1, 10, 0), 11) === false,
		'uidNext growth is normal',
	);
});

Deno.test('STATE-06 全量扫描 24h / 20 轮取先到', () => {
	const now = Date.parse('2026-12-07T00:00:00Z');
	let folder = createFolderState(1, 10, 0, now);
	assert(
		isFullScanDue(folder, now + 1000) === false,
		'fresh folder is not due',
	);
	folder = {
		...folder,
		lastFullScanAt: new Date(now - DEFAULT_FULL_SCAN_INTERVAL_MS - 1)
			.toISOString(),
	};
	assert(isFullScanDue(folder, now) === true, 'interval must trigger');
	let polls = createFolderState(1, 10, 0, now);
	for (let i = 0; i < DEFAULT_FULL_SCAN_POLLS; i += 1) {
		polls = bumpPollCounter(polls);
	}
	assert(isFullScanDue(polls, now) === true, 'poll count must trigger');
	const done = completeFullScan(polls, now);
	assertEquals(done.pollsSinceFullScan, 0);
	assertEquals(done.lastFullScanAt, new Date(now).toISOString());
});

Deno.test('STATE-07 损坏 state 一律回到空状态，不猜测游标', () => {
	assertEquals(normalizeState(null), emptyState());
	assertEquals(normalizeState({ v: 99, folders: {} }), emptyState());
	assertEquals(normalizeState({ v: 1, folders: [] }), emptyState());
	const normalized = normalizeState({
		v: 1,
		folders: {
			' INBOX ': {
				uidValidity: '5',
				lastUid: 4,
				pollsSinceFullScan: -3,
				backfill: { beforeUid: 5, sinceDays: 7, active: 1 },
			},
			bad: { uidValidity: '', lastUid: 1 },
		},
	});
	assertEquals(Object.keys(normalized.folders), ['INBOX']);
	assertEquals(normalized.folders.INBOX.lastUid, 4);
	assertEquals(normalized.folders.INBOX.pollsSinceFullScan, 0);
	assertEquals(normalized.folders.INBOX.backfill?.active, true);
});

Deno.test('STATE-08 文件夹 key NFC/trim，不改变大小写', () => {
	assertEquals(folderKey('  Sent '), 'Sent');
	assertEquals(folderKey('Cafe\u0301'), 'Café');
});

Deno.test('STATE-09 批次切分保持顺序且不丢 UID', () => {
	assertEquals(chunkUids([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
	assertEquals(chunkUids([], 10), []);
});

Deno.test('STATE-10 50 个文件夹的 state 仍远小于 64KiB', () => {
	const folders: Record<string, unknown> = {};
	for (let i = 0; i < 50; i += 1) {
		folders[`Folder-${i}`] = createFolderState(1000 + i, 50000 + i, 365);
	}
	const state = normalizeState({ v: 1, folders });
	const bytes = estimateStateBytes(state);
	assert(bytes < 64 * 1024, `state size ${bytes} must stay <64KiB`);
});

Deno.test('STATE-11 账号与线程归属在 normalize 中保留并收敛', () => {
	const folder = createFolderState(1, 10, 0, Date.now(), 'a@example.com');
	assertEquals(folder.accountId, 'a@example.com');
	const state = normalizeState({
		v: 1,
		folders: { INBOX: { ...folder, accountId: 'a@example.com' } },
		threads: {
			t1: {
				subject: 'S',
				count: 60,
				lastDate: '2026-12-09T00:00:00.000Z',
				accountId: 'a@example.com',
				ids: Array.from({ length: 80 }, (_, i) => `m${i}`),
			},
		},
	});
	assertEquals(state.folders.INBOX.accountId, 'a@example.com');
	assertEquals(state.threads?.t1.accountId, 'a@example.com');
	assertEquals(state.threads?.t1.ids?.length, 50);
});
