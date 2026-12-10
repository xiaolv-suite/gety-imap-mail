import {
	assert,
	assertEquals,
	assertRejects,
	assertStringIncludes,
} from 'jsr:@std/assert@1';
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

function allUpserts(results: PollResult[]) {
	return results.flatMap((result) =>
		result.updates.filter((update) => update.kind === 'upsert')
	).map((update) => update.kind === 'upsert' ? update.doc : null);
}

function upserts(results: PollResult[]) {
	return allUpserts(results).filter((doc) =>
		doc != null && doc.id !== 'mail:diagnostics' &&
		doc.doc_type !== 'mail:thread'
	);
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

Deno.test('sync: 单账号失败不拖垮整轮，日志脱敏并保留成功账号', async () => {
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
	const logs: string[] = [];
	const originalInfo = console.info;
	console.info = (...args: unknown[]) => {
		logs.push(args.map(String).join(' '));
	};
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
		const results = await poll(instance);
		assertEquals(upserts(results).length, 1);
		const state = results.at(-1)?.state as {
			folders: Record<string, unknown>;
		};
		assert(Object.hasOwn(state.folders, 'INBOX'));
		const joined = logs.join('\n');
		assertStringIncludes(joined, '账号2 失败');
		assertStringIncludes(joined, '账号1 ok');
		assertEquals(joined.includes('wrong-token'), false);
	} finally {
		console.info = originalInfo;
		await first.close();
		await second.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: 全部账号失败才 throw，且错误含账号信息', async () => {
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
	const logs: string[] = [];
	const originalInfo = console.info;
	console.info = (...args: unknown[]) => {
		logs.push(args.map(String).join(' '));
	};
	try {
		const instance = connector(first.port, dataDir, null, 200, {
			username: 'one@example.com',
			password: 'bad-one',
			p2_provider: 'custom',
			p2_server: `127.0.0.1:${second.port}`,
			p2_username: 'two@example.com',
			p2_password: 'bad-two',
		});
		await assertRejects(() => poll(instance), Error, '全部 2 个账号同步失败');
		const joined = logs.join('\n');
		assertStringIncludes(joined, 'IMAP: poll done;');
		assertEquals(joined.includes('bad-one'), false);
		assertEquals(joined.includes('bad-two'), false);
	} finally {
		console.info = originalInfo;
		await first.close();
		await second.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: 失败账号下轮从原 UID 重投且不重复文档', async () => {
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
		first.append('INBOX', 'Subject: one\r\n\r\nfirst');
		second.append('INBOX', 'Subject: two\r\n\r\nsecond');
		const firstResults = await poll(connector(first.port, dataDir, null, 200, {
			username: 'one@example.com',
			password: 'one-token',
			p2_provider: 'custom',
			p2_server: `127.0.0.1:${second.port}`,
			p2_username: 'two@example.com',
			p2_password: 'wrong-token',
		}));
		const firstIds = upserts(firstResults).map((doc) => doc?.id ?? '');
		const firstState = firstResults.at(-1)?.state;

		const secondResults = await poll(connector(
			first.port,
			dataDir,
			firstState,
			200,
			{
				username: 'one@example.com',
				password: 'one-token',
				p2_provider: 'custom',
				p2_server: `127.0.0.1:${second.port}`,
				p2_username: 'two@example.com',
				p2_password: 'two-token',
			},
		));
		const secondDocs = upserts(secondResults).filter((doc) => doc != null);
		assertEquals(secondDocs.length, 1);
		assertEquals(
			(secondDocs[0].metadata as Record<string, unknown>).account_slot,
			2,
		);
		assert(!firstIds.includes(secondDocs[0].id));
		const allIds = [...firstIds, secondDocs[0].id];
		assertEquals(new Set(allIds).size, allIds.length);
	} finally {
		await first.close();
		await second.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: abort 不被吞成账号失败', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	const logs: string[] = [];
	const originalInfo = console.info;
	console.info = (...args: unknown[]) => {
		logs.push(args.map(String).join(' '));
	};
	try {
		const instance = connector(server.port, dataDir);
		(instance as unknown as { signal: AbortSignal }).signal = AbortSignal
			.abort();
		let thrown: unknown = null;
		try {
			await poll(instance);
		} catch (error) {
			thrown = error;
		}
		assertEquals((thrown as Error | null)?.name, 'AbortError');
		assertEquals(logs.some((line) => line.includes('失败')), false);
	} finally {
		console.info = originalInfo;
		await server.close();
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

Deno.test('sync: extracts text attachments and lists all names', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/mixed-attachments.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: true,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		assertEquals(docs.length, 1);
		const content = docs[0].content ?? '';
		assert(content.includes('## 附件'));
		assert(content.includes('报价.csv'));
		assert(content.includes('logo.png'));
		assert(content.includes('类型不支持提取'));
		const names = (docs[0].metadata as Record<string, unknown>)
			.attachment_names as string[];
		assertEquals(names, ['报价.csv', 'logo.png']);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: extract_attachments=false lists names without text', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/mixed-attachments.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: false,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		const content = docs[0].content ?? '';
		assert(content.includes('报价.csv'));
		assert(!content.includes('### 报价.csv 文本'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: default config lists names without attachment text', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/mixed-attachments.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		// 未配置 extract_attachments：缺省必须按关闭处理。
		const results = await poll(connector(server.port, dataDir));
		const docs = upserts(results).filter((doc) => doc != null);
		const content = docs[0].content ?? '';
		assert(content.includes('报价.csv'));
		assert(!content.includes('### 报价.csv 文本'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: extracts PDF invoice text into content', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/pdf-attachment.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: true,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		const content = docs[0].content ?? '';
		assert(content.includes('Invoice INV-2026-001'));
		assert(content.includes('invoice.pdf'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: disabled XLSX shows the note', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/xlsx-attachment.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: true,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		const content = docs[0].content ?? '';
		assert(content.includes('sheet.xlsx'));
		assert(content.includes('XLSX 提取暂未开启'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: attachment text and names are redacted', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/redact-attachment.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: true,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		const payload = JSON.stringify(docs[0]);
		assert(!payload.includes('4111111111111111'), 'card number leaked');
		assert(!payload.includes('482913'), 'OTP leaked');
		assert(payload.includes('26332000010692143566'), 'invoice number kept');
		assert(payload.includes('2026-12-07'), 'date kept');
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: OTP attachment redacts card and OTP, keeps invoice/date', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL(
				'../fixtures/mail/otp-redact-attachment.eml',
				import.meta.url,
			),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: true,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		const payload = JSON.stringify(docs[0]);
		assert(!payload.includes('4111111111111111'), 'card number leaked');
		assert(!payload.includes('482913'), 'OTP leaked');
		assert(payload.includes('26332000010692143566'), 'invoice number kept');
		assert(payload.includes('2026-12-07'), 'date kept');
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: four-digit OTP and invalid dates are redacted', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/otp-four-digit.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir, null, 200, {
			extract_attachments: true,
		}));
		const docs = upserts(results).filter((doc) => doc != null);
		const payload = JSON.stringify(docs[0]);
		assert(!payload.includes('2025'), 'four-digit OTP/invalid date leaked');
		assert(payload.includes('2026-12-07'), 'valid date kept');
		assert(payload.includes('26332000010692143566'), 'invoice number kept');
		assert(!payload.includes('abc123'), 'url token leaked');
		const metadata = docs[0].metadata as unknown as Record<string, unknown>;
		assert(String(metadata.redactions).includes('url-token'));
		assert(String(metadata.redactions).includes('otp'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: HTML images become at most 10 placeholders', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/html-images.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir));
		const docs = upserts(results).filter((doc) => doc != null);
		const content = docs[0].content ?? '';
		assertEquals((content.match(/\[图片/g) ?? []).length, 10);
		assert(!content.includes('cdn.example.com'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('mailbox links: provider-specific, none for custom', () => {
	const meta = { message_id: '<a@b>', subject: 'hello' };
	const qq = __testing.mailboxLink('imap.qq.com', meta, {});
	assert(qq.includes('https://mail.qq.com/'));
	assert(!qq.includes('rfc822msgid'));
	const gmail = __testing.mailboxLink('imap.gmail.com', meta, {});
	assert(gmail.includes('mail.google.com'));
	assert(gmail.includes('rfc822msgid'));
	const custom = __testing.mailboxLink('127.0.0.1', meta, {});
	assertEquals(custom, '');
});

Deno.test('sync: malicious image alt cannot inject links', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/html-alt-injection.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const results = await poll(connector(server.port, dataDir));
		const docs = upserts(results).filter((doc) => doc != null);
		const content = docs[0].content ?? '';
		assert(!content.includes('](https'));
		assert(!content.includes('<https://evil.test>'));
		assert(!content.includes('https://cdn.example.com'));
		assert(!content.includes('https://evil.test/raw'));
		assert((content.match(/\[图片\]/g) ?? []).length >= 2);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('mailbox links: exact Gmail hosts and subject escaping', () => {
	const meta = {
		message_id: '<a@b>',
		subject: '<https://evil.test> [x](y)',
	};
	assertEquals(__testing.mailboxLink('evilgmail.com', meta, {}), '');
	assertEquals(__testing.mailboxLink('notgooglemail.com', meta, {}), '');
	assertEquals(
		__testing.mailboxLink('imap.gmail.com', { subject: 'hi' }, {}),
		'',
	);
	const qq = __testing.mailboxLink('imap.qq.com', meta, {});
	assert(qq.includes('mail.qq.com'));
	assert(!qq.includes('<https://evil.test>'));
	assert(!qq.includes('](y)'));
	assert(qq.includes('\\<'));
});

Deno.test('sync: diagnostics doc reports accounts and folders', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: hi\r\n\r\nbody');
		const results = await poll(connector(server.port, dataDir));
		const diag = allUpserts(results).filter((doc) => doc != null).find((doc) =>
			doc.id === 'mail:diagnostics'
		);
		assert(diag);
		assertEquals(diag.doc_type, 'mail:diagnostics');
		assertEquals(diag.title, '邮件同步状态');
		assert(diag.content?.includes('账号 1'));
		assert(diag.content?.includes('INBOX'));
		const second = await poll(
			connector(server.port, dataDir, results.at(-1)?.state),
		);
		const diag2 = allUpserts(second).filter((doc) => doc != null).find((doc) =>
			doc.id === 'mail:diagnostics'
		);
		assert(diag2);
		assertEquals(diag2.doc_updated_at, diag.doc_updated_at);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: diagnostics still emitted when every account fails', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const instance = connector(server.port, dataDir, null, 200, {
			password: 'wrong-token',
		});
		const updates: { kind: string; doc?: { id: string; content?: string } }[] =
			[];
		let failed = false;
		try {
			for await (const result of instance.poll()) {
				for (const update of result.updates) {
					updates.push(update as never);
				}
			}
		} catch {
			failed = true;
		}
		assert(failed);
		const diag = updates.find((update) =>
			update.kind === 'upsert' && update.doc?.id === 'mail:diagnostics'
		);
		assert(diag);
		assert(diag.doc?.content?.includes('最近错误'));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: OTP docs are hidden and deleted after 24h idempotently', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		const raw = await Deno.readFile(
			new URL('../fixtures/mail/otp-four-digit.eml', import.meta.url),
		);
		server.append('INBOX', raw);
		const first = await poll(connector(server.port, dataDir));
		const otpDoc = upserts(first).filter((doc) => doc != null).find((doc) =>
			(doc.metadata as Record<string, unknown>).category === 'otp'
		);
		assert(otpDoc);
		assertEquals(otpDoc.hide_from_search, true);
		const state = first.at(-1)?.state as {
			otpNoise: { id: string; emittedAt: string }[];
		};
		assertEquals(state.otpNoise.length, 1);
		state.otpNoise[0].emittedAt = '2026-12-01T00:00:00.000Z';
		const second = await poll(connector(server.port, dataDir, state));
		assert(deletes(second).includes(otpDoc.id));
		const third = await poll(
			connector(server.port, dataDir, second.at(-1)?.state),
		);
		assert(!deletes(third).includes(otpDoc.id));
		assert(!allUpserts(first).some((doc) => doc?.doc_type === 'mail:thread'));
		const replayState = second.at(-1)?.state as {
			folders: Record<
				string,
				{ lastUid: number; backfill?: { active: boolean } }
			>;
		};
		replayState.folders.INBOX.lastUid = 0;
		if (replayState.folders.INBOX.backfill) {
			replayState.folders.INBOX.backfill.active = false;
		}
		const replay = await poll(connector(server.port, dataDir, replayState));
		assert(!allUpserts(replay).some((doc) => doc?.id === otpDoc.id));
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('threads: message-id dedupe survives UIDVALIDITY reset', () => {
	const state = { v: 1, folders: {} } as never;
	const first = {
		id: 'mail:a',
		title: 't',
		doc_updated_at: '2026-12-07T00:00:00.000Z',
		metadata: { thread_id: 't1', thread_subject: 'S', message_id: '<m1>' },
	} as never;
	const second = {
		id: 'mail:b',
		title: 't',
		doc_updated_at: '2026-12-08T00:00:00.000Z',
		metadata: { thread_id: 't1', thread_subject: 'S', message_id: '<m1>' },
	} as never;
	__testing.attachThread(first, state);
	__testing.attachThread(second, state);
	const threads =
		(state as { threads: Record<string, { count: number }> }).threads;
	assertEquals(threads.t1.count, 1);
});

Deno.test('threads: per-thread 50 and global 20000 id budget', () => {
	const state = { v: 1, folders: {}, threads: {} } as never;
	for (let t = 0; t < 401; t += 1) {
		const thread = {
			subject: 's',
			count: 50,
			lastDate: '2026-01-01T00:00:00.000Z',
			ids: [] as string[],
		};
		for (let i = 0; i < 50; i += 1) thread.ids.push(`m${t}-${i}`);
		(state as { threads: Record<string, typeof thread> }).threads[t] = thread;
	}
	const fresh = {
		id: 'mail:new',
		title: 't',
		doc_updated_at: '2026-12-07T00:00:00.000Z',
		metadata: { thread_id: 'new', thread_subject: 'N', message_id: '<new>' },
	} as never;
	__testing.attachThread(fresh, state);
	const total = Object.values(
		(state as { threads: Record<string, { ids?: string[] }> }).threads,
	).reduce((sum, thread) => sum + (thread.ids?.length ?? 0), 0);
	assert(total <= 20_000);
	const single = Object.values(
		(state as { threads: Record<string, { ids?: string[] }> }).threads,
	).find((thread) => thread.ids && thread.ids.length > 50);
	assertEquals(single, undefined);
});

Deno.test('threads: parent id, count updates and 2000 cap', () => {
	const state = { v: 1, folders: {} } as {
		threads?: Record<
			string,
			{ subject: string; count: number; lastDate: string }
		>;
	};
	const doc = {
		id: 'mail:x',
		title: 't',
		doc_updated_at: '2026-12-07T00:00:00.000Z',
		metadata: { thread_id: 'abc', thread_subject: '话题' },
	} as never;
	assertEquals(__testing.attachThread(doc, state as never), 'abc');
	assertEquals(__testing.attachThread(doc, state as never), 'abc');
	assertEquals(state.threads?.abc.count, 1, 'replay must not double count');
	const second = {
		id: 'mail:z',
		title: 't',
		doc_updated_at: '2026-12-08T00:00:00.000Z',
		metadata: { thread_id: 'abc', thread_subject: '话题' },
	} as never;
	__testing.attachThread(second, state as never);
	assertEquals(state.threads?.abc.count, 2);
	assertEquals((doc as { parent_id?: string }).parent_id, 'mail:thread:abc');
	const parent = __testing.threadDoc('abc', state.threads!.abc);
	assertEquals(parent.doc_type, 'mail:thread');
	assert(parent.content?.includes('2 封'));
	state.threads = {};
	for (let i = 0; i < 2000; i += 1) {
		state.threads[`t${i}`] = {
			subject: 's',
			count: 1,
			lastDate: '2026-01-01T00:00:00.000Z',
		};
	}
	const fresh = {
		id: 'mail:y',
		title: 't',
		doc_updated_at: '2026-12-07T00:00:00.000Z',
		metadata: { thread_id: 'new', thread_subject: '新' },
	} as never;
	__testing.attachThread(fresh, state as never);
	assertEquals(Object.keys(state.threads).length, 2000);
	assert(Object.hasOwn(state.threads, 'new'));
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
Deno.test('diagnostics: all-failed poll keeps the same timestamp', () => {
	const state = { v: 1, folders: {} } as never;
	const doc1 = {
		id: 'mail:diagnostics',
		title: 't',
		content: 'same',
		doc_updated_at: '1970-01-01T00:00:00.000Z',
		metadata: {},
	};
	const doc2 = { ...doc1 };
	const first = __testing.stabilizeDiagnostics(
		state,
		doc1 as never,
		'2026-12-08T00:00:00.000Z',
	);
	const second = __testing.stabilizeDiagnostics(
		state,
		doc2 as never,
		'2026-12-08T01:00:00.000Z',
	);
	assertEquals(first.doc_updated_at, second.doc_updated_at);
	assertEquals(second.doc_updated_at, '1970-01-01T00:00:00.000Z');
});
Deno.test('sync: primary account change resets the folder cursor', async () => {
	const server1 = await startFakeImap({
		tls: { cert, key },
		username: 'demo1@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server1.append('INBOX', 'Subject: old\r\n\r\nold');
		const first = await poll(
			connector(server1.port, dataDir, null, 200, {
				username: 'demo1@example.com',
			}),
		);
		const firstState = first.at(-1)?.state as {
			folders: Record<string, { accountId?: string }>;
		};
		assertEquals(
			firstState.folders.INBOX.accountId,
			'demo1@example.com@127.0.0.1',
		);
		await server1.close();

		const server2 = await startFakeImap({
			tls: { cert, key },
			username: 'demo2@example.com',
			password: 'test-token',
		});
		try {
			server2.append('INBOX', 'Subject: a\r\n\r\nA');
			server2.append('INBOX', 'Subject: b\r\n\r\nB');
			server2.append('INBOX', 'Subject: c\r\n\r\nC');
			const second = await poll(
				connector(server2.port, dataDir, firstState, 200, {
					username: 'demo2@example.com',
				}),
			);
			assertEquals(upserts(second).length, 3);
			const secondState = second.at(-1)?.state as {
				folders: Record<string, { accountId?: string }>;
			};
			assertEquals(
				secondState.folders.INBOX.accountId,
				'demo2@example.com@127.0.0.1',
			);
		} finally {
			await server2.close();
		}
	} finally {
		await server1.close().catch(() => undefined);
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: removing a backup account deletes its docs and state', async () => {
	const server1 = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const server2 = await startFakeImap({
		tls: { cert, key },
		username: 'backup@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server1.append('INBOX', 'Subject: primary\r\n\r\nP');
		server2.append('INBOX', 'Subject: backup\r\n\r\nB');
		const first = await poll(
			connector(server1.port, dataDir, null, 200, {
				p2_provider: 'custom',
				p2_username: 'backup@example.com',
				p2_password: 'test-token',
				p2_server: `127.0.0.1:${server2.port}`,
			}),
		);
		const firstDocs = upserts(first).filter((
			doc,
		): doc is NonNullable<typeof doc> => doc != null);
		assertEquals(firstDocs.length, 2);
		const backupIds = firstDocs
			.filter((doc) =>
				(doc.metadata as Record<string, unknown>).account_slot === 2
			)
			.map((doc) => doc.id);
		assertEquals(backupIds.length, 1);
		const firstState = first.at(-1)?.state;

		const second = await poll(
			connector(server1.port, dataDir, firstState),
		);
		const deleted = new Set(deletes(second));
		for (const id of backupIds) assert(deleted.has(id));
		const secondState = second.at(-1)?.state as {
			folders: Record<string, unknown>;
			diagnostics: { accounts: Record<string, unknown> };
			threads?: Record<string, { accountId?: string }>;
		};
		assertEquals(Object.keys(secondState.folders), ['INBOX']);
		assertEquals(Object.keys(secondState.diagnostics.accounts), ['1']);
		const threads = Object.values(secondState.threads ?? {});
		assert(
			threads.every((thread) =>
				thread.accountId !== 'backup@example.com@127.0.0.1'
			),
		);
		const diagnostics = allUpserts(second).find((doc) =>
			doc?.id === 'mail:diagnostics'
		);
		assert(diagnostics);
		assert(
			!String(diagnostics.content).includes('backup@example.com'),
			'diagnostics must drop the removed account',
		);
	} finally {
		await server1.close();
		await server2.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});
Deno.test('sync: removing a configured folder deletes its docs', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
		folders: ['INBOX', 'Sent'],
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: inbox\r\n\r\nI');
		server.append('Sent', 'Subject: sent\r\n\r\nS');
		const first = await poll(
			connector(server.port, dataDir, null, 200, {
				folders: 'INBOX,Sent',
			}),
		);
		const docs = upserts(first).filter((
			doc,
		): doc is NonNullable<typeof doc> => doc != null);
		assertEquals(docs.length, 2);
		const sentIds = docs
			.filter((doc) =>
				(doc.metadata as Record<string, unknown>).folder === 'Sent'
			)
			.map((doc) => doc.id);
		assertEquals(sentIds.length, 1);
		const firstState = first.at(-1)?.state;

		const second = await poll(
			connector(server.port, dataDir, firstState),
		);
		const deleted = new Set(deletes(second));
		for (const id of sentIds) assert(deleted.has(id));
		const secondState = second.at(-1)?.state as {
			folders: Record<string, unknown>;
			diagnostics: {
				accounts: Record<string, { folders: Record<string, unknown> }>;
			};
		};
		assertEquals(Object.keys(secondState.folders), ['INBOX']);
		const folderNames = Object.keys(
			secondState.diagnostics.accounts['1'].folders,
		);
		assertEquals(folderNames, ['INBOX']);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});
Deno.test('sync: changing a backup account clears the old account', async () => {
	const server1 = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const serverA = await startFakeImap({
		tls: { cert, key },
		username: 'backup1@example.com',
		password: 'test-token',
	});
	const serverB = await startFakeImap({
		tls: { cert, key },
		username: 'backup2@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server1.append('INBOX', 'Subject: primary\r\n\r\nP');
		serverA.append('INBOX', 'Subject: old backup\r\n\r\nA');
		serverB.append('INBOX', 'Subject: new backup\r\n\r\nB');
		const first = await poll(
			connector(server1.port, dataDir, null, 200, {
				p2_provider: 'custom',
				p2_username: 'backup1@example.com',
				p2_password: 'test-token',
				p2_server: `127.0.0.1:${serverA.port}`,
			}),
		);
		const firstDocs = upserts(first).filter((
			doc,
		): doc is NonNullable<typeof doc> => doc != null);
		const oldIds = firstDocs
			.filter((doc) =>
				(doc.metadata as Record<string, unknown>).account_slot === 2
			)
			.map((doc) => doc.id);
		assertEquals(oldIds.length, 1);
		const firstState = first.at(-1)?.state as {
			threads?: Record<string, { accountId?: string }>;
		};
		const oldThreads = Object.entries(firstState.threads ?? {})
			.filter(([, thread]) =>
				thread.accountId === 'backup1@example.com@127.0.0.1'
			)
			.map(([id]) => `mail:thread:${id}`);
		assert(oldThreads.length > 0);

		const second = await poll(
			connector(server1.port, dataDir, firstState, 200, {
				p2_provider: 'custom',
				p2_username: 'backup2@example.com',
				p2_password: 'test-token',
				p2_server: `127.0.0.1:${serverB.port}`,
			}),
		);
		const deleted = new Set(deletes(second));
		for (const id of [...oldIds, ...oldThreads]) assert(deleted.has(id));
		const newDocs = upserts(second).filter((
			doc,
		): doc is NonNullable<typeof doc> => doc != null).filter((doc) =>
			(doc.metadata as Record<string, unknown>).account_slot === 2
		);
		assertEquals(newDocs.length, 1);
		const secondState = second.at(-1)?.state as {
			folders: Record<string, unknown>;
			diagnostics: {
				accounts: Record<string, { username?: string }>;
			};
			threads?: Record<string, { accountId?: string }>;
		};
		const oldNamespace = 'backup1@example.com@127.0.0.1#2#INBOX';
		const newNamespace = 'backup2@example.com@127.0.0.1#2#INBOX';
		assert(!(oldNamespace in secondState.folders));
		assert(newNamespace in secondState.folders);
		assertEquals(
			secondState.diagnostics.accounts['2'].username,
			'backup2@example.com',
		);
		const threads = Object.values(secondState.threads ?? {});
		assert(
			threads.every((thread) =>
				thread.accountId !== 'backup1@example.com@127.0.0.1'
			),
		);
	} finally {
		await server1.close();
		await serverA.close();
		await serverB.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});

Deno.test('sync: changing only the password keeps the account', async () => {
	const server = await startFakeImap({
		tls: { cert, key },
		username: 'demo@example.com',
		password: 'test-token',
	});
	const dataDir = await Deno.makeTempDir();
	try {
		server.append('INBOX', 'Subject: keep\r\n\r\nK');
		const first = await poll(connector(server.port, dataDir));
		const firstState = first.at(-1)?.state;
		const instance = connector(server.port, dataDir, firstState, 200, {
			password: 'changed-token',
		});
		const results: PollResult[] = [];
		let failed = false;
		try {
			for await (const result of instance.poll()) results.push(result);
		} catch {
			failed = true;
		}
		assert(failed, 'wrong password must fail the poll');
		assertEquals(deletes(results).length, 0);
	} finally {
		await server.close();
		await Deno.remove(dataDir, { recursive: true });
	}
});
