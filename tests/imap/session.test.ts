import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { startFakeImap } from '../../dev/fake-imap/server.ts';
import { ImapSession } from '../../src/imap/session.ts';
import { profileFor, resolveFolder, roleOf } from '../../src/imap/provider.ts';

async function openSession(
	server: { port: number },
): Promise<ImapSession> {
	return await ImapSession.open({
		server: `127.0.0.1:${server.port}`,
		security: 'plain',
		verifyTls: false,
		username: 'demo@example.com',
		password: 'token',
		appVersion: '0.1.0',
	});
}

Deno.test('session: LOGIN → ID → EXAMINE order', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
		requireId: true,
	});
	try {
		const session = await openSession(server);
		const status = await session.examine('INBOX');
		assertEquals(status.uidValidity, '1');
		const indexOf = (verb: string) =>
			server.commands.findIndex((line) =>
				line.replace(/^G\d+\s+/i, '').toUpperCase().startsWith(verb)
			);
		assert(indexOf('LOGIN') >= 0, 'LOGIN sent');
		assert(indexOf('ID') > indexOf('LOGIN'), 'ID after LOGIN');
		assert(indexOf('EXAMINE') > indexOf('ID'), 'EXAMINE after ID');
		await session.close();
	} finally {
		await server.close();
	}
});

Deno.test('session: list decodes folders and resolves by role/name', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
		folders: [
			'INBOX',
			{ name: '已发送', specialUse: ['\\Sent'] },
			{ name: '垃圾邮件', specialUse: ['\\Junk'] },
		],
	});
	try {
		const session = await openSession(server);
		const folders = await session.list();
		const names = folders.map((folder) => folder.decoded);
		assert(names.includes('INBOX'));
		assert(names.includes('已发送'));
		const sent = folders.find((folder) => folder.decoded === '已发送');
		assert(sent);
		assertEquals(roleOf(sent), 'sent');
		assertEquals(resolveFolder('Sent', folders)?.wire, sent.wire);
		assertEquals(resolveFolder('已发送', folders)?.wire, sent.wire);
		assertEquals(resolveFolder('nope', folders), undefined);
		await session.close();
	} finally {
		await server.close();
	}
});

Deno.test('session: search, meta and raw fetch', async () => {
	const raw = 'Subject: =?UTF-8?B?5rWL6K+V?=\r\n\r\nbody';
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		server.append('INBOX', raw, {
			internalDate: new Date('2026-12-06T09:30:00+08:00'),
		});
		const session = await openSession(server);
		await session.examine('INBOX');
		const all = await session.searchAll();
		assertEquals(all, [1]);
		const metas = await session.fetchMeta(all);
		assertEquals(metas.length, 1);
		assertEquals(metas[0].uid, 1);
		assertEquals(metas[0].size, new TextEncoder().encode(raw).length);
		assertEquals(
			metas[0].internalDate.toISOString(),
			'2026-12-06T01:30:00.000Z',
		);
		const raws = await session.fetchRaw(all);
		assertEquals(raws.length, 1);
		assertEquals(new TextDecoder().decode(raws[0].raw), raw);
		const headers = await session.fetchHeader(all);
		assert(headers.length === 1 && headers[0].header.length > 0);
		await session.close();
	} finally {
		await server.close();
	}
});

Deno.test('session: EXAMINE failure never falls back to SELECT', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
		requireId: true,
	});
	try {
		const session = await openSession(server);
		await assertRejects(
			() => session.examine('missing-folder'),
			Error,
			'无法只读打开文件夹',
		);
		assert(
			!server.commands.some((line) => /\sSELECT\b/i.test(line)),
			'SELECT must not be sent',
		);
		await session.close();
	} finally {
		await server.close();
	}
});

Deno.test('session: ID reports the connector version', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		const session = await ImapSession.open({
			server: `127.0.0.1:${server.port}`,
			security: 'plain',
			verifyTls: false,
			username: 'demo@example.com',
			password: 'token',
			appVersion: '0.3.0',
		});
		assert(
			server.commands.some((line) =>
				/\sID\s.*"version"\s"0\.3\.0"/i.test(line)
			),
			'IMAP ID must carry version 0.3.0',
		);
		await session.close();
	} finally {
		await server.close();
	}
});

Deno.test('session: provider profiles', () => {
	assertEquals(profileFor('imap.163.com').requireId, true);
	assertEquals(profileFor('imap.126.com').requireId, true);
	assertEquals(profileFor('imap.qq.com').useXlist, true);
	assertEquals(profileFor('imap.gmail.com').requireId, false);
	assertEquals(profileFor('imap.mail.me.com').sendId, false);
	assertEquals(profileFor('imap.fastmail.com').id, 'fastmail');
	assertEquals(profileFor('mail.example.com').id, 'generic');
});
