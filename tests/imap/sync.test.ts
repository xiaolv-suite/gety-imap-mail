import { assert, assertEquals } from 'jsr:@std/assert@1';
import { startFakeImap } from '../../dev/fake-imap/server.ts';
import ImapMailConnector from '../../src/index.ts';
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
