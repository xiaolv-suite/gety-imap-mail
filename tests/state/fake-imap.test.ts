import { startFakeImap } from '../../dev/fake-imap/server.ts';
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

Deno.test('FAKE-01 CAPABILITY/LOGIN/SELECT/SEARCH/FETCH 最小链路', async () => {
	const server = await startFakeImap({
		username: 'u@example.com',
		password: 'token',
	});
	const uid = server.append('INBOX', 'Subject: Hello\r\n\r\nBody text');
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login('u@example.com', 'token');
		const selected = await client.select('INBOX');
		assertEquals(selected.uidValidity, 1);
		assertEquals(selected.uidNext, 2);
		assertEquals(selected.exists, 1);

		assertEquals(await client.uidSearch('ALL'), [uid]);
		const fetched = await client.uidFetch([uid]);
		assertEquals(fetched.length, 1);
		assertEquals(fetched[0].uid, uid);
		assert(
			new TextDecoder().decode(fetched[0].raw).includes('Body text'),
			'raw message body must round-trip',
		);
		assert(
			server.commands.every((line) =>
				!/\b(STORE|EXPUNGE|APPEND|COPY)\b/i.test(line)
			),
			'connector test must stay read-only',
		);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-02 认证失败明确 NO', async () => {
	const server = await startFakeImap({
		username: 'u@example.com',
		password: 'token',
	});
	const client = await TestImapClient.connect(server.port);
	try {
		let failed = false;
		try {
			await client.login('u@example.com', 'wrong');
		} catch (error) {
			failed = true;
			assert(
				String(error).includes('AUTHENTICATIONFAILED'),
				'auth failure must be explicit',
			);
		}
		assert(failed, 'wrong password must fail');
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-03 append / expunge / move / bumpUidValidity', async () => {
	const server = await startFakeImap({ folders: ['INBOX', 'Archive'] });
	const a = server.append('INBOX', 'A');
	const b = server.append('INBOX', 'B');
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login();
		await client.select('INBOX');
		assertEquals(await client.uidSearch('ALL'), [a, b]);

		server.expunge('INBOX', a);
		assertEquals(await client.uidSearch('ALL'), [b]);

		const moved = server.move('INBOX', b, 'Archive');
		assertEquals(moved, 1);
		assertEquals(await client.uidSearch('ALL'), []);
		await client.select('Archive');
		assertEquals(await client.uidSearch('ALL'), [1]);

		server.bumpUidValidity('Archive');
		const res = await client.select('Archive');
		assertEquals(res.uidValidity, 2);
		assertEquals(await client.uidSearch('ALL'), [1]);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-04 限流返回 NO [LIMIT] 后恢复', async () => {
	const server = await startFakeImap({
		rateLimit: { afterCommands: 2, rejectFor: 1, message: 'slow down' },
	});
	server.append('INBOX', 'hello');
	const client = await TestImapClient.connect(server.port);
	try {
		let limited = false;
		await client.login();
		// LOGIN 通常是第 1 条命令；SELECT 第 2 条；随后的 SEARCH 会被限流一次
		await client.select('INBOX');
		try {
			await client.uidSearch('ALL');
		} catch (error) {
			limited = true;
			assert(String(error).includes('LIMIT'), 'rate limit must carry [LIMIT]');
		}
		assert(limited, 'rate limit must trigger exactly once');
		assertEquals(await client.uidSearch('ALL'), [1]);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-05 SEARCH SINCE / UID 范围 / 只读 BODY.PEEK', async () => {
	const server = await startFakeImap();
	const oldUid = server.append('INBOX', 'old', {
		internalDate: new Date('2026-01-01T00:00:00Z'),
	});
	const newUid = server.append('INBOX', 'new', {
		internalDate: new Date('2026-12-01T00:00:00Z'),
	});
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login();
		await client.select('INBOX');
		assertEquals(await client.uidSearch('SINCE 1-Dec-2026'), [newUid]);
		assertEquals(await client.uidSearch(`UID ${oldUid}:${oldUid}`), [oldUid]);
		assertEquals(await client.uidSearch('UID 999:*'), [newUid]);
		const fetched = await client.uidFetch([newUid]);
		assertEquals(fetched.length, 1);
		assert(
			server.commands.some((line) => /BODY\.PEEK\[\]/i.test(line)),
			'fetch must use BODY.PEEK[]',
		);
	} finally {
		await client.close();
		await server.close();
	}
});
