import {
	docIdsForUids,
	emptySnapshot,
	formatSnapshot,
	loadSnapshot,
	parseSnapshot,
	removedUids,
	removeSnapshot,
	removeSnapshotEntries,
	resetSnapshot,
	saveSnapshot,
	setSnapshotEntries,
	snapshotFileName,
} from '../../src/imap/uid-snapshot.ts';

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

Deno.test('SNAP-01 快照 roundtrip：排序、去重、Header 保留', () => {
	const snapshot = setSnapshotEntries(emptySnapshot('123'), [
		[3, 'doc-3'],
		[1, 'doc-1'],
		[2, 'doc-2'],
		[1, 'doc-1b'],
	]);
	const text = formatSnapshot(snapshot);
	assert(text.startsWith('# uidvalidity 123\n'), 'header must be first line');
	assert(
		text.indexOf('1\tdoc-1b') < text.indexOf('2\tdoc-2'),
		'UID must be sorted ascending',
	);
	const parsed = parseSnapshot(text);
	assertEquals(parsed.status, 'ok');
	assertEquals(parsed.snapshot.uidValidity, '123');
	assertEquals([...parsed.snapshot.entries.entries()], [[1, 'doc-1b'], [
		2,
		'doc-2',
	], [3, 'doc-3']]);
});

Deno.test('SNAP-02 缺 Header/坏行：invalid 或跳过，不抛异常', () => {
	const missingHeader = parseSnapshot('1\tdoc-1\n');
	assertEquals(missingHeader.status, 'invalid');
	assertEquals(missingHeader.snapshot.entries.size, 0);

	const withBadLine = parseSnapshot(
		'# uidvalidity 9\n1\tdoc-1\nnot-a-line\n2\t\n',
	);
	assertEquals(withBadLine.status, 'ok');
	assertEquals(withBadLine.skippedLines, 2);
	assertEquals([...withBadLine.snapshot.entries.keys()], [1]);
});

Deno.test('SNAP-03 删除只针对快照内 UID，不按缺口猜', () => {
	const snapshot = setSnapshotEntries(emptySnapshot('1'), [[1, 'a'], [2, 'b'], [
		5,
		'e',
	]]);
	// 当前 UID 为 1,3,5：2 消失 → 删除 b；3 是新 UID，不属于「缺口」也不删任何东西
	assertEquals(removedUids(snapshot, [1, 3, 5]), [2]);
	assertEquals(docIdsForUids(snapshot, [2]), ['b']);
});

Deno.test('SNAP-04 原子保存/读取/删除 + 文件名稳定', async () => {
	const dir = await Deno.makeTempDir({ prefix: 'gety-imap-snap-' });
	try {
		const folder = ' 已发送 ';
		const fileA = await snapshotFileName(folder);
		const fileB = await snapshotFileName('已发送');
		assertEquals(fileA, fileB);
		assert(
			/^[a-f0-9]{64}\.tsv$/.test(fileA),
			'snapshot file name must be sha256 hex',
		);

		const snapshot = setSnapshotEntries(emptySnapshot('77'), [[10, 'm10'], [
			11,
			'm11',
		]]);
		await saveSnapshot(dir, folder, snapshot);
		const loaded = await loadSnapshot(dir, folder);
		assertEquals(loaded.status, 'ok');
		assertEquals(loaded.snapshot.uidValidity, '77');
		assertEquals(loaded.snapshot.entries.size, 2);

		const reset = await resetSnapshot(dir, folder, '78');
		assertEquals(reset.entries.size, 0);
		const afterReset = await loadSnapshot(dir, folder);
		assertEquals(afterReset.snapshot.uidValidity, '78');

		await removeSnapshot(dir, folder);
		assertEquals((await loadSnapshot(dir, folder)).status, 'missing');
	} finally {
		await Deno.remove(dir, { recursive: true });
	}
});

Deno.test('SNAP-05 50k UID 快照读写有界（state 不装大列表）', async () => {
	const dir = await Deno.makeTempDir({ prefix: 'gety-imap-snap-large-' });
	try {
		const entries: [number, string][] = [];
		for (let uid = 1; uid <= 50_000; uid += 1) {
			entries.push([uid, `doc-${uid}`]);
		}
		const snapshot = setSnapshotEntries(emptySnapshot('1'), entries);
		const started = performance.now();
		await saveSnapshot(dir, 'INBOX', snapshot);
		const loaded = await loadSnapshot(dir, 'INBOX');
		const elapsed = performance.now() - started;
		assertEquals(loaded.snapshot.entries.size, 50_000);
		assert(
			elapsed < 10_000,
			`50k snapshot IO should stay <10s, got ${Math.round(elapsed)}ms`,
		);
		assertEquals(formatSnapshot(loaded.snapshot).length > 500_000, true);
	} finally {
		await Deno.remove(dir, { recursive: true });
	}
});

Deno.test('SNAP-06 删除条目与合并条目返回新对象', () => {
	const base = setSnapshotEntries(emptySnapshot('1'), [[1, 'a'], [2, 'b']]);
	const removed = removeSnapshotEntries(base, [1]);
	assertEquals([...removed.entries.keys()], [2]);
	assertEquals([...base.entries.keys()], [1, 2]);
	const merged = setSnapshotEntries(base, [[3, 'c']]);
	assertEquals([...merged.entries.keys()], [1, 2, 3]);
});
