import { startFakeImap } from '../../dev/fake-imap/server.ts';
import { decodeMailbox, encodeMailbox } from '../../dev/fake-imap/utf7.ts';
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

Deno.test('UTF7-01 已发送 ↔ &XfJT0ZAB-，ASCII 与 & 转义', () => {
	assertEquals(encodeMailbox('已发送'), '&XfJT0ZAB-');
	assertEquals(decodeMailbox('&XfJT0ZAB-'), '已发送');
	assertEquals(encodeMailbox('INBOX'), 'INBOX');
	assertEquals(encodeMailbox('A&B'), 'A&-B');
	assertEquals(decodeMailbox('A&-B'), 'A&B');
	assertEquals(
		decodeMailbox(encodeMailbox('旅行 2026 / 计划')),
		'旅行 2026 / 计划',
	);
});

Deno.test('FAKE-06 requireId：163 模式 LOGIN 后未发 ID 时 SELECT 失败，发 ID 后成功', async () => {
	const server = await startFakeImap({ requireId: true });
	server.append('INBOX', 'Hello');
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login();
		let failed = false;
		try {
			await client.select('INBOX');
		} catch (error) {
			failed = true;
			assert(
				String(error).includes('Unsafe Login'),
				'must explain ID requirement',
			);
		}
		assert(failed, 'SELECT must fail before ID');
		await client.id();
		const selected = await client.select('INBOX');
		assertEquals(selected.exists, 1);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-07 LIST/XLIST 与 RFC 6154 SPECIAL-USE', async () => {
	const server = await startFakeImap({
		folders: ['INBOX', { name: '已发送', specialUse: ['\\Sent'] }, 'Archive', {
			name: 'Trash',
			specialUse: ['\\Trash'],
		}],
	});
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login();
		const listed = await client.list('LIST');
		const byName = new Map(listed.map((item) => [item.name, item.attributes]));
		assert(
			byName.get('INBOX')?.includes('\\Inbox') === true,
			'INBOX must carry \\Inbox',
		);
		assert(
			byName.get('已发送')?.includes('\\Sent') === true,
			'Sent must carry \\Sent',
		);
		assert(
			byName.get('Archive')?.includes('\\Archive') === true,
			'Archive must carry \\Archive',
		);
		assert(
			byName.get('Trash')?.includes('\\Trash') === true,
			'Trash must carry \\Trash',
		);

		const xlisted = await client.list('XLIST');
		const xNames = new Set(xlisted.map((item) => item.name));
		assertEquals(
			[...xNames].sort(),
			['Archive', 'INBOX', 'Trash', '已发送'].sort(),
		);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-08 UTF-7 文件夹：SELECT 编码名可命中 Unicode 文件夹', async () => {
	const server = await startFakeImap({ folders: ['INBOX', '已发送'] });
	const sentUid = server.append('已发送', 'sent message');
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login();
		const selected = await client.select('&XfJT0ZAB-');
		assertEquals(selected.exists, 1);
		const listed = await client.list();
		assert(
			listed.some((item) => item.name === '已发送'),
			'LIST must encode/decode mailbox names',
		);
		assertEquals(await client.uidSearch('ALL'), [sentUid]);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-09 超大邮件：RFC822.SIZE >20MB 但只回 header', async () => {
	const server = await startFakeImap();
	const raw =
		'Subject: Huge\r\nFrom: a@example.com\r\nMessage-ID: <huge@example.com>\r\n\r\nbody';
	const uid = server.append('INBOX', raw, { advertisedSize: 21 * 1024 * 1024 });
	const client = await TestImapClient.connect(server.port);
	try {
		await client.login();
		await client.select('INBOX');
		const [meta] = await client.uidFetchWith([uid], 'BODY.PEEK[HEADER]');
		assertEquals(meta.uid, uid);
		const header = new TextDecoder().decode(meta.raw);
		assert(
			header.includes('Subject: Huge'),
			'header stub must include Subject',
		);
		assert(!header.includes('body'), 'header fetch must not include the body');
		assert(header.length < 1024, 'header-only response must stay tiny');

		// 完整 FETCH 仍返回真实大小（供核心判断 >20MB 后不取正文）
		const full = await client.uidFetchWith([uid], 'BODY.PEEK[]');
		assertEquals(full.length, 1);
	} finally {
		await client.close();
		await server.close();
	}
});

Deno.test('FAKE-10 SELECT 前未认证返回 NO；只读命令日志无写操作', async () => {
	const server = await startFakeImap();
	server.append('INBOX', 'x');
	const client = await TestImapClient.connect(server.port);
	try {
		let failed = false;
		try {
			await client.select('INBOX');
		} catch {
			failed = true;
		}
		assert(failed, 'SELECT before LOGIN must fail');
		await client.login();
		await client.select('INBOX');
		assert(
			server.commands.every((line) =>
				!/\b(STORE|COPY|MOVE|EXPUNGE|APPEND|CREATE|DELETE|RENAME)\b/i.test(line)
			),
			'read-only test path must not issue write commands',
		);
	} finally {
		await client.close();
		await server.close();
	}
});
