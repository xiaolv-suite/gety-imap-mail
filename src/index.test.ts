import { assert, assertEquals } from 'jsr:@std/assert@1';
import { __testing } from './index.ts';
import { parseServer } from './imap/provider.ts';

Deno.test('doc id is stable for the same account/folder/validity/uid', async () => {
	const first = await __testing.docIdFor('a@example.com', 'INBOX', '1', 42);
	const second = await __testing.docIdFor('a@example.com', 'INBOX', '1', 42);
	assertEquals(first, second);
	assert(first.startsWith('mail:'));
	assertEquals(first.length, 'mail:'.length + 32);
	const other = await __testing.docIdFor('a@example.com', 'INBOX', '2', 42);
	assert(first !== other);
});

Deno.test('parseServer defaults to 993 and validates input', () => {
	assertEquals(parseServer('imap.163.com'), {
		host: 'imap.163.com',
		port: 993,
	});
	assertEquals(parseServer('IMAP.QQ.COM:1993'), {
		host: 'imap.qq.com',
		port: 1993,
	});
	assertEquals(parseServer('[::1]:993'), { host: '::1', port: 993 });
	let failed = false;
	try {
		parseServer('http://imap.163.com/x');
	} catch {
		failed = true;
	}
	assert(failed);
});
