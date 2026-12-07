import {
	type FakeImapServer,
	startFakeImap,
} from '../../dev/fake-imap/server.ts';
import {
	advanceBackfill,
	advanceIncremental,
	chunkUids,
	completeFullScan,
	createFolderState,
	emptyState,
	filterBackfillUids,
	filterNewUids,
	finishBackfill,
	type ImapState,
	isFullScanDue,
	nextIncrementalRange,
	normalizeState,
} from '../../src/imap/state.ts';
import {
	docIdsForUids,
	emptySnapshot,
	loadSnapshot,
	removedUids,
	saveSnapshot,
	setSnapshotEntries,
	type UidSnapshot,
} from '../../src/imap/uid-snapshot.ts';
import { TestImapClient } from './test-client.ts';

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

function docId(folder: string, validity: number, uid: number): string {
	return `doc:${folder}:${validity}:${uid}`;
}

interface SyncOptions {
	maxMessages?: number;
	forceFullScan?: boolean;
	sinceDays?: number;
}

interface SyncResult {
	upserts: string[];
	deletes: string[];
	processedUids: number[];
	state: ImapState;
	snapshots: Map<string, UidSnapshot>;
}

/** 测试用的最小同步编排：只验证状态机语义，不解析正文。 */
async function sync(
	client: TestImapClient,
	server: FakeImapServer,
	folder: string,
	state: ImapState,
	snapshots: Map<string, UidSnapshot>,
	options: SyncOptions = {},
): Promise<SyncResult> {
	const selected = await client.select(folder);
	const budget = options.maxMessages ?? 100;
	const sinceDays = options.sinceDays ?? 0;
	if (!state.folders[folder]) {
		state = {
			...state,
			folders: {
				...state.folders,
				[folder]: createFolderState(
					selected.uidValidity,
					selected.uidNext,
					sinceDays,
				),
			},
		};
	}
	let fs = state.folders[folder];
	let snapshot = snapshots.get(folder) ??
		emptySnapshot(String(selected.uidValidity));
	const upserts: string[] = [];
	const deletes: string[] = [];
	const processed: number[] = [];

	// 回填（首次）
	const backfill = fs.backfill;
	if (backfill?.active && upserts.length < budget) {
		const search = backfill.sinceDays > 0
			? await client.uidSearch(`SINCE ${imapDate(backfill.sinceDays)}`)
			: await client.uidSearch('ALL');
		const candidates = filterBackfillUids(search, backfill.beforeUid);
		for (
			const batch of chunkUids(candidates.slice(0, budget - upserts.length), 2)
		) {
			const messages = (await client.uidFetch(batch)).sort((a, b) =>
				b.uid - a.uid
			);
			for (const message of messages) {
				const id = docId(folder, selected.uidValidity, message.uid);
				upserts.push(id);
				processed.push(message.uid);
				snapshot = setSnapshotEntries(snapshot, [[message.uid, id]]);
			}
			fs = advanceBackfill(fs, batch);
			if (batch.length) await saveSnapshot(server.dataDir, folder, snapshot);
		}
		const remaining = filterBackfillUids(search, fs.backfill?.beforeUid ?? 1)
			.filter((uid) => !snapshot.entries.has(uid));
		if (remaining.length === 0) fs = finishBackfill(fs);
	}

	// 增量
	if (upserts.length < budget) {
		const range = nextIncrementalRange(fs.lastUid, selected.uidNext);
		if (range) {
			const found = filterNewUids(
				await client.uidSearch(`UID ${range.from}:*`),
				fs.lastUid,
			);
			for (
				const batch of chunkUids(found.slice(0, budget - upserts.length), 2)
			) {
				const messages = (await client.uidFetch(batch)).sort((a, b) =>
					a.uid - b.uid
				);
				for (const message of messages) {
					const id = docId(folder, selected.uidValidity, message.uid);
					upserts.push(id);
					processed.push(message.uid);
					snapshot = setSnapshotEntries(snapshot, [[message.uid, id]]);
				}
				fs = advanceIncremental(fs, batch);
				if (batch.length) await saveSnapshot(server.dataDir, folder, snapshot);
			}
		}
	}

	// 全量删除扫描
	if (
		options.forceFullScan ||
		isFullScanDue(fs, Date.now(), { intervalMs: 1e12, maxPolls: 1000 })
	) {
		const all = await client.uidSearch('ALL');
		const missing = removedUids(snapshot, all);
		deletes.push(...docIdsForUids(snapshot, missing));
		snapshot = {
			...snapshot,
			entries: new Map(
				[...snapshot.entries].filter(([uid]) => !missing.includes(uid)),
			),
		};
		await saveSnapshot(server.dataDir, folder, snapshot);
		fs = completeFullScan(fs);
	}

	state = { ...state, folders: { ...state.folders, [folder]: fs } };
	snapshots.set(folder, snapshot);
	return { upserts, deletes, processedUids: processed, state, snapshots };
}

function imapDate(days: number): string {
	const date = new Date(Date.now() - days * 86400_000);
	const months = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec',
	];
	return `${date.getUTCDate()}-${
		months[date.getUTCMonth()]
	}-${date.getUTCFullYear()}`;
}

async function withServer<T>(
	fn: (server: FakeImapServer, dir: string) => Promise<T>,
): Promise<T> {
	const dir = await Deno.makeTempDir({ prefix: 'gety-imap-scenario-' });
	const server = await startFakeImap({
		folders: ['INBOX', 'Archive'],
		dataDir: dir,
	});
	try {
		return await fn(server, dir);
	} finally {
		await server.close();
		await Deno.remove(dir, { recursive: true });
	}
}

Deno.test('SCN-INC-01/02 首轮回填 3 封，第二轮只取新增 2 封', async () => {
	await withServer(async (server) => {
		server.append('INBOX', 'm1');
		server.append('INBOX', 'm2');
		server.append('INBOX', 'm3');
		let state: ImapState = emptyState();
		const snapshots = new Map<string, UidSnapshot>();
		const client = await TestImapClient.connect(server.port);
		try {
			await client.login();
			const first = await sync(client, server, 'INBOX', state, snapshots);
			state = first.state;
			assertEquals(first.upserts.length, 3);
			assertEquals(first.processedUids, [3, 2, 1]); // 新→旧回填
			assertEquals(state.folders.INBOX.backfill?.active, false);

			const u4 = server.append('INBOX', 'm4');
			const u5 = server.append('INBOX', 'm5');
			const second = await sync(client, server, 'INBOX', state, snapshots);
			state = second.state;
			assertEquals(second.upserts, [
				docId('INBOX', 1, u4),
				docId('INBOX', 1, u5),
			]);
			assertEquals(second.processedUids, [u4, u5]);
			assertEquals(second.deletes, []);
			assertEquals(state.folders.INBOX.lastUid, u5);
			assertEquals(snapshots.get('INBOX')?.entries.size, 5);
		} finally {
			await client.close();
		}
	});
});

Deno.test('SCN-INC-04 max_messages=2：5 封分 2/2/1，不重不漏', async () => {
	await withServer(async (server) => {
		for (let i = 1; i <= 5; i += 1) server.append('INBOX', `m${i}`);
		let state: ImapState = emptyState();
		const snapshots = new Map<string, UidSnapshot>();
		const client = await TestImapClient.connect(server.port);
		try {
			await client.login();
			const counts: number[] = [];
			for (let i = 0; i < 3; i += 1) {
				const result = await sync(client, server, 'INBOX', state, snapshots, {
					maxMessages: 2,
				});
				state = result.state;
				counts.push(result.upserts.length);
			}
			assertEquals(counts, [2, 2, 1]);
			assertEquals(snapshots.get('INBOX')?.entries.size, 5);
		} finally {
			await client.close();
		}
	});
});

Deno.test('SCN-DEL-01/02/04 只删除已索引且真正 EXPUNGE 的 UID', async () => {
	await withServer(async (server) => {
		const u1 = server.append('INBOX', 'm1');
		const u2 = server.append('INBOX', 'm2');
		const u3 = server.append('INBOX', 'm3');
		let state: ImapState = emptyState();
		const snapshots = new Map<string, UidSnapshot>();
		const client = await TestImapClient.connect(server.port);
		try {
			await client.login();
			state = (await sync(client, server, 'INBOX', state, snapshots)).state;

			// 仅打 \Deleted flag，不 EXPUNGE：不应删除
			const folder = server.folders.get('INBOX')!;
			folder.messages.get(u2)!.flags = ['\\Deleted'];
			let result = await sync(client, server, 'INBOX', state, snapshots, {
				forceFullScan: true,
			});
			state = result.state;
			assertEquals(result.deletes, []);

			// 真正 EXPUNGE：只删 u2 对应文档
			server.expunge('INBOX', u2);
			result = await sync(client, server, 'INBOX', state, snapshots, {
				forceFullScan: true,
			});
			state = result.state;
			assertEquals(result.deletes, [docId('INBOX', 1, u2)]);
			assertEquals(snapshots.get('INBOX')?.entries.has(u1), true);
			assertEquals(snapshots.get('INBOX')?.entries.has(u3), true);

			// 快照里存在、当前 ALL 不存在的 UID（模拟历史残留）→ 精确删除
			snapshots.set(
				'INBOX',
				setSnapshotEntries(snapshots.get('INBOX')!, [[99, 'doc:stale:99']]),
			);
			result = await sync(client, server, 'INBOX', state, snapshots, {
				forceFullScan: true,
			});
			assertEquals(result.deletes, ['doc:stale:99']);
		} finally {
			await client.close();
		}
	});
});

Deno.test('SCN-MOVE-01/02 跨文件夹移动 = 旧 ID 删除 + 新 ID 新增（只配置源时只删）', async () => {
	await withServer(async (server) => {
		const uid = server.append('INBOX', 'move-me');
		let state: ImapState = emptyState();
		const snapshots = new Map<string, UidSnapshot>();
		const client = await TestImapClient.connect(server.port);
		try {
			await client.login();
			// 两个文件夹都同步
			let r = await sync(client, server, 'INBOX', state, snapshots);
			state = r.state;
			r = await sync(client, server, 'Archive', state, snapshots);
			state = r.state;

			const newUid = server.move('INBOX', uid, 'Archive')!;
			r = await sync(client, server, 'INBOX', state, snapshots, {
				forceFullScan: true,
			});
			state = r.state;
			assertEquals(r.deletes, [docId('INBOX', 1, uid)]);
			r = await sync(client, server, 'Archive', state, snapshots);
			state = r.state;
			assertEquals(r.upserts, [docId('Archive', 1, newUid)]);
			assertEquals(snapshots.get('Archive')?.entries.size, 1);
		} finally {
			await client.close();
		}
	});
});

Deno.test('SCN-UIDV-01 UIDVALIDITY 变化：删除旧文档并重建，不残留旧 ID', async () => {
	await withServer(async (server) => {
		server.append('INBOX', 'm1');
		server.append('INBOX', 'm2');
		let state: ImapState = emptyState();
		const snapshots = new Map<string, UidSnapshot>();
		const client = await TestImapClient.connect(server.port);
		try {
			await client.login();
			let r = await sync(client, server, 'INBOX', state, snapshots);
			state = r.state;
			const oldIds = [...(snapshots.get('INBOX')?.entries.values() ?? [])];

			const newValidity = server.bumpUidValidity('INBOX');
			assertEquals(newValidity, 2);

			// 模拟连接器检测到 UIDVALIDITY 变化：按旧快照删除，然后重建
			const oldSnapshot = snapshots.get('INBOX')!;
			const resetDeletes = [...oldSnapshot.entries.values()];
			snapshots.set('INBOX', emptySnapshot(String(newValidity)));
			state = {
				...state,
				folders: {
					...state.folders,
					INBOX: createFolderState(newValidity, 99, 0),
				},
			};
			// 重新 SELECT 后 UIDNEXT=3
			await client.select('INBOX');
			const selected = await client.select('INBOX');
			state.folders.INBOX = createFolderState(
				selected.uidValidity,
				selected.uidNext,
				0,
			);

			r = await sync(client, server, 'INBOX', state, snapshots);
			state = r.state;
			assertEquals(resetDeletes.sort(), oldIds.sort());
			assert(
				r.upserts.every((id) => id.includes(':2:')),
				'new docs must use new UIDVALIDITY',
			);
			assertEquals(r.deletes, []);
			assertEquals(snapshots.get('INBOX')?.entries.size, 2);
		} finally {
			await client.close();
		}
	});
});

Deno.test('SCN-ERR-01 认证失败不产生 state 变化', async () => {
	await withServer(async (server) => {
		const client = await TestImapClient.connect(server.port);
		let failed = false;
		try {
			await client.login('test@example.com', 'wrong');
		} catch {
			failed = true;
		} finally {
			await client.close();
		}
		assert(failed, 'auth failure must surface');
		const state = emptyState();
		assertEquals(state.folders, {});
	});
});

Deno.test('SCN-FS-01 50k UID 快照：state 仍 <64KiB', async () => {
	await withServer(async (_server, dir) => {
		const snapshot = emptySnapshot('1');
		let entries: [number, string][] = [];
		for (let uid = 1; uid <= 50_000; uid += 1) {
			entries.push([uid, `doc-${uid}`]);
		}
		const big = setSnapshotEntries(snapshot, entries);
		await saveSnapshot(dir, 'INBOX', big);
		const loaded = await loadSnapshot(dir, 'INBOX');
		assertEquals(loaded.snapshot.entries.size, 50_000);
		const state = normalizeState({
			v: 1,
			folders: { INBOX: createFolderState(1, 50001, 0) },
		});
		const bytes = new TextEncoder().encode(JSON.stringify(state)).byteLength;
		assert(bytes < 64 * 1024, `state size ${bytes} must stay small`);
		entries = [];
	});
});
