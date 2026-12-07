import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { startFakeImap } from '../../dev/fake-imap/server.ts';
import ImapMailConnector, { __testing } from '../../src/index.ts';
import type { ManifestConfig } from '../../src/gen/manifest.d.ts';
import type { PollResult } from '@gety-ai/connector-sdk';

const cert = await Deno.readTextFile(
	new URL('../fixtures/tls/cert.pem', import.meta.url),
);
const key = await Deno.readTextFile(
	new URL('../fixtures/tls/key.pem', import.meta.url),
);

interface ConnectorInternals {
	config: ManifestConfig;
	lastState: unknown;
	dataDir: string;
	signal: AbortSignal;
}

function connector(
	port: number,
	dataDir: string,
	lastState: unknown = null,
	maxMessages = 200,
	extra: Record<string, unknown> = {},
): ImapMailConnector {
	const instance = new ImapMailConnector() as unknown as ConnectorInternals;
	instance.config = {
		server: `127.0.0.1:${port}`,
		security: 'ssl',
		username: 'demo@example.com',
		password: 'test-token',
		folders: 'INBOX',
		since_days: 90,
		max_messages: maxMessages,
		verify_tls: false,
		provider: 'custom',
		...extra,
	} as unknown as ManifestConfig;
	instance.lastState = lastState;
	instance.dataDir = dataDir;
	instance.signal = new AbortController().signal;
	return instance as unknown as ImapMailConnector;
}

async function poll(
	instance: ImapMailConnector,
): Promise<PollResult[]> {
	const results: PollResult[] = [];
	for await (const result of instance.poll()) results.push(result);
	return results;
}

function upserts(results: PollResult[]) {
	return results.flatMap((result) =>
		result.updates.filter((update) => update.kind === 'upsert')
	).map((update) => update.kind === 'upsert' ? update.doc : null);
}

function deletes(results: PollResult[]): string[] {
	return results.flatMap((result) =>
		result.updates.filter((update) => update.kind === 'delete')
	).map((update) => update.kind === 'delete' ? update.id : '');
}

Deno.test('sync: first poll indexes messages and commits state', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: one\r\n\r\nfirst');
		server.append('INBOX', 'Subject: two\r\n\r\nsecond');
		const instance = connector(server.port, dataDir);
		const results = await poll(instance);
		const docs = upserts(results).filter((doc) => doc != null);
		assertEquals(docs.length, 2);
		for (const doc of docs) {
			assert(doc.id.startsWith('mail:'));
			assertEquals(doc.content_format, 'markdown');
			assertEquals((doc.metadata as Record<string, unknown>).folder, 'INBOX');
			assert(doc.content?.length);
		}
		const state = results.at(-1)?.state as {
			folders: Record<string, { lastUid: number; uidValidity: string }>;
		};
		assertEquals(state.folders.INBOX.lastUid, 2);
		assertEquals(state.folders.INBOX.uidValidity, '1');
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: second poll indexes only new mail', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: one\r\n\r\nfirst');
		const first = await poll(connector(server.port, dataDir));
		const firstState = first.at(-1)?.state;
		assertEquals(upserts(first).length, 1);

		server.append('INBOX', 'Subject: two\r\n\r\nsecond');
		const second = await poll(
			connector(server.port, dataDir, firstState),
		);
		const docs = upserts(second).filter((doc) => doc != null);
		assertEquals(docs.length, 1);
		assertEquals(
			(docs[0].metadata as Record<string, unknown>).uid,
			2,
		);

		const third = await poll(
			connector(server.port, dataDir, second.at(-1)?.state),
		);
		assertEquals(upserts(third).length, 0);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: full scan deletes documents for expunged UIDs', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: one\r\n\r\nfirst');
		server.append('INBOX', 'Subject: two\r\n\r\nsecond');
		const first = await poll(connector(server.port, dataDir));
		const docs = upserts(first).filter((doc) => doc != null);
		const removedDoc = docs.find((doc) =>
			(doc.metadata as Record<string, unknown>).uid === 1
		);
		assert(removedDoc);
		assertEquals(server.expunge('INBOX', 1), true);

		const state = first.at(-1)?.state as {
			folders: Record<string, Record<string, unknown>>;
		};
		state.folders.INBOX.lastFullScanAt = '2000-01-01T00:00:00.000Z';
		const second = await poll(connector(server.port, dataDir, state));
		assertEquals(deletes(second), [removedDoc.id]);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: UIDVALIDITY change deletes old docs and rebuilds', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: one\r\n\r\nfirst');
		const first = await poll(connector(server.port, dataDir));
		const docs = upserts(first).filter((doc) => doc != null);
		const oldIds = docs.map((doc) => doc.id);
		server.bumpUidValidity('INBOX');
		const second = await poll(
			connector(server.port, dataDir, first.at(-1)?.state),
		);
		assertEquals(deletes(second).sort(), oldIds.sort());
		const state = second.at(-1)?.state as {
			folders: Record<string, { uidValidity: string }>;
		};
		assertEquals(state.folders.INBOX.uidValidity, '2');
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: max_messages caps a single poll', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		for (let i = 0; i < 12; i += 1) {
			server.append('INBOX', `Subject: mail ${i}\r\n\r\nbody ${i}`);
		}
		const results = await poll(connector(server.port, dataDir, null, 5));
		assertEquals(upserts(results).length, 5);
		const state = results.at(-1)?.state as {
			folders: Record<string, { backfill?: { beforeUid: number } }>;
		};
		assert(state.folders.INBOX.backfill);
		assertEquals(state.folders.INBOX.backfill.beforeUid, 8);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: concurrent expunge never exceeds budget and loses nothing', async () => {
	let server: Awaited<ReturnType<typeof startFakeImap>> | null = null;
	let armed = true;
	server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
		onCommand: (line) => {
			if (!armed || !server) return;
			const match = /UID FETCH (\d+)/i.exec(line);
			if (!match) return;
			armed = false;
			server.expunge('INBOX', Number(match[1]));
		},
	});
	const dataDir = await Deno.makeTempDir();
	try {
		for (let i = 0; i < 12; i += 1) {
			server.append('INBOX', `Subject: mail ${i}\r\n\r\nbody ${i}`);
		}
		const first = await poll(connector(server.port, dataDir, null, 5));
		const firstDocs = upserts(first).filter((doc) => doc != null);
		assert(firstDocs.length <= 5);
		assertEquals(firstDocs.length, 4);

		const second = await poll(
			connector(server.port, dataDir, first.at(-1)?.state, 5),
		);
		const secondDocs = upserts(second).filter((doc) => doc != null);
		assert(secondDocs.length <= 5);
		assertEquals(secondDocs.length, 5);

		const third = await poll(
			connector(server.port, dataDir, second.at(-1)?.state, 5),
		);
		const thirdDocs = upserts(third).filter((doc) => doc != null);
		assert(thirdDocs.length <= 5);
		assertEquals(thirdDocs.length, 2);

		const ids = new Set([
			...firstDocs.map((doc) => doc.id),
			...secondDocs.map((doc) => doc.id),
			...thirdDocs.map((doc) => doc.id),
		]);
		assertEquals(ids.size, 11);
		for (const doc of [...firstDocs, ...secondDocs, ...thirdDocs]) {
			assertEquals((doc.metadata as Record<string, unknown>).uid === 12, false);
		}
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: oversized mail becomes a stub with skipped_large', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const header = 'Subject: big one\r\nFrom: a@example.com\r\n\r\n';
		const body = 'x'.repeat(20 * 1024 * 1024 + 1024);
		server.append('INBOX', header + body);
		const results = await poll(connector(server.port, dataDir));
		const docs = upserts(results).filter((doc) => doc != null);
		assertEquals(docs.length, 1);
		const metadata = docs[0].metadata as Record<string, unknown>;
		assertEquals(metadata.skipped_large, true);
		assertEquals(metadata.subject, 'big one');
		assert(docs[0].title.includes('big one'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: three account slots sync independently', async () => {
	const servers = await Promise.all([
		startFakeImap({
			tls: { cert, key },
			username: 'one@example.com',
			password: 'one-token',
		}),
		startFakeImap({
			tls: { cert, key },
			username: 'two@example.com',
			password: 'two-token',
		}),
		startFakeImap({
			tls: { cert, key },
			username: 'three@example.com',
			password: 'three-token',
		}),
	]);
	const dataDir = await Deno.makeTempDir();
	try {
		servers[0].append('INBOX', 'Subject: one\r\n\r\nfirst');
		servers[1].append('INBOX', 'Subject: two-a\r\n\r\na');
		servers[1].append('INBOX', 'Subject: two-b\r\n\r\nb');
		servers[2].append('INBOX', 'Subject: three\r\n\r\nthird');
		const results = await poll(connector(
			servers[0].port,
			dataDir,
			null,
			200,
			{
				username: 'one@example.com',
				password: 'one-token',
				p2_provider: 'custom',
				p2_server: `127.0.0.1:${servers[1].port}`,
				p2_username: 'two@example.com',
				p2_password: 'two-token',
				p3_provider: 'custom',
				p3_server: `127.0.0.1:${servers[2].port}`,
				p3_username: 'three@example.com',
				p3_password: 'three-token',
			},
		));
		const docs = upserts(results).filter((doc) => doc != null);
		assertEquals(docs.length, 4);
		const slots = new Set(
			docs.map((doc) => (doc.metadata as Record<string, unknown>).account_slot),
		);
		assertEquals([...slots].sort(), [1, 2, 3]);
		const state = results.at(-1)?.state as {
			folders: Record<string, unknown>;
		};
		assert(Object.hasOwn(state.folders, 'INBOX'));
		assert(
			Object.hasOwn(
				state.folders,
				'two@example.com@127.0.0.1#2#INBOX',
			),
		);
		assert(
			Object.hasOwn(
				state.folders,
				'three@example.com@127.0.0.1#3#INBOX',
			),
		);
		const snapshots = [...Deno.readDirSync(`${dataDir}/uid/`)];
		assertEquals(snapshots.length, 3);
	} finally {
		for (const server of servers) await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: account error names the slot', async () => {
	const first = await startFakeImap({
		tls: { cert, key },
		username: 'one@example.com',
		password: 'one-token',
	});
	const second = await startFakeImap({
		tls: { cert, key },
		username: 'two@example.com',
		password: 'two-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		first.append('INBOX', 'Subject: ok\r\n\r\nok');
		const instance = connector(first.port, dataDir, null, 200, {
			username: 'one@example.com',
			password: 'one-token',
			p2_provider: 'custom',
			p2_server: `127.0.0.1:${second.port}`,
			p2_username: 'two@example.com',
			p2_password: 'wrong-token',
		});
		await assertRejects(() => poll(instance), Error, '账号 2');
	} finally {
		await first.close();
		await second.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: one account budget is shared across folders', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
		folders: ['INBOX', 'Sent'],
	});
	const dataDir = await Deno.makeTempDir();
	try {
		for (let i = 0; i < 3; i += 1) {
			server.append('INBOX', `Subject: inbox ${i}\r\n\r\nbody`);
			server.append('Sent', `Subject: sent ${i}\r\n\r\nbody`);
		}
		const results = await poll(connector(server.port, dataDir, null, 3, {
			folders: 'INBOX,Sent',
		}));
		assert(upserts(results).length <= 3);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: OTP digits are absent from document metadata', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append(
			'INBOX',
			'Subject: 您的验证码是 482913\r\nFrom: bank@example.com\r\n\r\n验证码 482913，5 分钟内有效。',
		);
		const results = await poll(connector(server.port, dataDir));
		const docs = upserts(results).filter((doc) => doc != null);
		assertEquals(docs.length, 1);
		const payload = JSON.stringify(docs[0]);
		assert(!payload.includes('482913'), 'OTP digits leaked');
		assertEquals(docs[0].title.includes('482913'), false);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: connection errors map to the actionable message', async () => {
	const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
	const port = (listener.addr as Deno.NetAddr).port;
	listener.close();
	const dataDir = await Deno.makeTempDir();
	try {
		const instance = connector(port, dataDir);
		await assertRejects(
			() => poll(instance),
			Error,
			'无法连接 127.0.0.1',
		);
	} finally {
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('config: provider preset and duplicate accounts', () => {
	const base = {
		server: '',
		security: 'ssl',
		username: 'a@qq.com',
		password: 'token',
		folders: 'INBOX',
		since_days: 90,
		max_messages: 200,
		verify_tls: true,
		provider: 'qq',
	};
	const normalized = __testing.normalizeConfig(
		base as unknown as ManifestConfig,
	);
	assertEquals(normalized.accounts.length, 1);
	assertEquals(normalized.accounts[0].host, 'imap.qq.com');
	assertEquals(normalized.accounts[0].port, 993);

	let failed = false;
	try {
		__testing.normalizeConfig({
			...base,
			p2_provider: 'qq',
			p2_username: 'a@qq.com',
			p2_password: 'token',
		} as unknown as ManifestConfig);
	} catch (error) {
		failed = /同一个邮箱/.test(String(error));
	}
	assert(failed);

	const off = __testing.normalizeConfig({
		...base,
		p2_provider: 'off',
	} as unknown as ManifestConfig);
	assertEquals(off.accounts.length, 1);
});
