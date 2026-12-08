import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { startFakeImap } from '../../dev/fake-imap/server.ts';
import {
	ImapConnection,
	ImapError,
	ImapTimeoutError,
} from '../../src/imap/client.ts';

function open(
	server: { port: number },
	options: { commandTimeoutMs?: number } = {},
): Promise<ImapConnection> {
	return ImapConnection.open({
		host: '127.0.0.1',
		port: server.port,
		security: 'plain',
		commandTimeoutMs: options.commandTimeoutMs,
	});
}

Deno.test('client: greeting, login, ID, logout', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		const client = await open(server);
		assert(client.greeting.startsWith('* OK'));
		const capability = await client.command('CAPABILITY');
		assertEquals(capability.status, 'OK');
		assertEquals(
			(await client.login('demo@example.com', 'token')).status,
			'OK',
		);
		assertEquals((await client.id({ name: 'Gety' })).status, 'OK');
		await client.logout();
	} finally {
		await server.close();
	}
});

Deno.test('client: rejects write commands before they reach the server', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		const client = await open(server);
		await client.login('demo@example.com', 'token');
		const forbidden = [
			'STORE 1 +FLAGS (\\Seen)',
			'COPY 1 Sent',
			'MOVE 1 Sent',
			'EXPUNGE',
			'APPEND INBOX {2}',
			'CREATE test',
			'DELETE test',
			'RENAME test test2',
			'UID COPY 1 Sent',
			'UID STORE 1 +FLAGS (\\Deleted)',
		];
		for (const command of forbidden) {
			await assertRejects(
				() => client.command(command),
				ImapError,
				'只读',
			);
		}
		for (const line of server.commands) {
			assert(
				!/STORE|COPY|MOVE|EXPUNGE|APPEND|CREATE|DELETE|RENAME/i.test(line),
			);
		}
		await client.logout();
	} finally {
		await server.close();
	}
});

Deno.test('client: literal-aware UID FETCH returns raw bytes', async () => {
	const raw = 'Subject: test\r\n\r\nhello literal';
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		server.append('INBOX', raw);
		const client = await open(server);
		await client.login('demo@example.com', 'token');
		const examine = await client.command('EXAMINE INBOX');
		assertEquals(examine.status, 'OK');
		const fetch = await client.command(
			'UID FETCH 1 (UID BODY.PEEK[])',
		);
		assertEquals(fetch.status, 'OK');
		const literal = fetch.lines.flatMap((line) => line.literals)[0];
		assert(literal);
		assertEquals(new TextDecoder().decode(literal), raw);
		await client.logout();
	} finally {
		await server.close();
	}
});

Deno.test('client: rejects non-PEEK FETCH and SELECT', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		const client = await open(server);
		await client.login('demo@example.com', 'token');
		await assertRejects(
			() => client.command('SELECT "INBOX"'),
			ImapError,
			'EXAMINE',
		);
		await assertRejects(
			() => client.command('UID FETCH 1 (UID BODY[])'),
			ImapError,
			'PEEK',
		);
		await assertRejects(
			() => client.command('UID FETCH 1 (UID BODY.PEEK[] BODY[TEXT])'),
			ImapError,
			'PEEK',
		);
		await assertRejects(
			() => client.command('UID FETCH 1 (UID RFC822)'),
			ImapError,
			'RFC822',
		);
		await assertRejects(
			() => client.command('UID FETCH 1 (UID BINARY[])'),
			ImapError,
			'BINARY',
		);
		await assertRejects(
			() => client.command('UID FETCH 1 (UID RFC822.TEXT)'),
			ImapError,
			'RFC822',
		);
		const sent = server.commands.join('\n');
		assert(!/\bBODY\[/i.test(sent), 'non-PEEK BODY reached the server');
		assert(!/\bBINARY\[/i.test(sent), 'BINARY reached the server');
		assert(!/\bRFC822\b/i.test(sent), 'RFC822 reached the server');
		await client.logout();
	} finally {
		await server.close();
	}
});

Deno.test('client: oversized literal fails the command and closes', async () => {
	const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
	const port = (listener.addr as Deno.NetAddr).port;
	const encoder = new TextEncoder();
	const accept = (async () => {
		const conn = await listener.accept();
		await conn.write(encoder.encode('* OK ready\r\n'));
		await conn.write(
			encoder.encode('* 1 FETCH (UID 1 BODY[] {26214401}\r\n'),
		);
		await new Promise((resolve) => setTimeout(resolve, 200));
		try {
			conn.close();
		} catch { /* closed by client */ }
	})();
	try {
		const client = await ImapConnection.open({
			host: '127.0.0.1',
			port,
			security: 'plain',
			commandTimeoutMs: 1000,
		});
		await assertRejects(
			() => client.command('UID FETCH 1 (UID BODY.PEEK[])'),
			ImapError,
			'literal',
		);
		client.close();
	} finally {
		await accept.catch(() => {});
		listener.close();
	}
});

Deno.test('client: single line over 1MB fails the command', async () => {
	const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
	const port = (listener.addr as Deno.NetAddr).port;
	const encoder = new TextEncoder();
	const accept = (async () => {
		const conn = await listener.accept();
		await conn.write(encoder.encode('* OK ready\r\n'));
		const chunk = encoder.encode('x'.repeat(1024 * 1024));
		await conn.write(chunk);
		await conn.write(chunk);
		await new Promise((resolve) => setTimeout(resolve, 300));
		try {
			conn.close();
		} catch { /* closed by client */ }
	})();
	try {
		const client = await ImapConnection.open({
			host: '127.0.0.1',
			port,
			security: 'plain',
			commandTimeoutMs: 1000,
		});
		await assertRejects(
			() => client.command('CAPABILITY'),
			ImapError,
			'单行',
		);
		client.close();
	} finally {
		await accept.catch(() => {});
		listener.close();
	}
});

Deno.test('client: rejects CRLF/NUL command injection', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
	});
	try {
		const client = await open(server);
		await client.login('demo@example.com', 'token');
		await assertRejects(
			() => client.command('NOOP\r\nSTORE 1 +FLAGS (\\Seen)'),
			ImapError,
			'注入',
		);
		await assertRejects(
			() => client.command('NOOP\nSTORE 1 +FLAGS (\\Seen)'),
			ImapError,
			'注入',
		);
		await assertRejects(
			() => client.command('NOOP\0STORE 1 +FLAGS (\\Seen)'),
			ImapError,
			'注入',
		);
		assert(
			!server.commands.some((line) => /\bSTORE\b/i.test(line)),
			'STORE must not reach the server',
		);
		client.close();
	} finally {
		await server.close();
	}
});

Deno.test('client: LOGIN errors never expose credentials', () => {
	const error = new ImapError('LOGIN "user@example.com" "secret-pass" failed', {
		command: 'LOGIN "user@example.com" "secret-pass"',
	});
	const payload = JSON.stringify(error);
	for (const value of [error.message, error.command ?? '', payload]) {
		assert(!value.includes('secret-pass'));
		assert(!value.includes('user@example.com'));
	}
	assert(payload.includes('***'));
});

Deno.test('client: command timeout closes the connection', async () => {
	const server = await startFakeImap({
		username: 'demo@example.com',
		password: 'token',
		commandDelayMs: 300,
	});
	try {
		const client = await open(server, { commandTimeoutMs: 50 });
		await assertRejects(
			() => client.login('demo@example.com', 'token'),
			ImapTimeoutError,
		);
		client.close();
	} finally {
		await server.close();
	}
});
