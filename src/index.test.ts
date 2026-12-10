import { assert, assertEquals } from 'jsr:@std/assert@1';
import manifest from '../manifest.json' with { type: 'json' };
import { __testing } from './index.ts';
import { MANIFEST_VERSION } from './gen/version.ts';
import { parseServer } from './imap/provider.ts';
import type { ManifestConfig } from './gen/manifest.d.ts';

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

Deno.test('version: IMAP ID reports the manifest version', () => {
	assertEquals(MANIFEST_VERSION, manifest.version);
	const config = __testing.normalizeConfig({
		provider: 'custom',
		username: 'a@example.com',
		password: 'test-token',
		server: 'imap.example.com:993',
		folders: 'INBOX',
		since_days: 90,
		max_messages: 200,
		verify_tls: true,
		extract_attachments: false,
	} as unknown as ManifestConfig);
	assertEquals(config.appVersion, manifest.version);
});

Deno.test('attachment extraction is off unless explicitly enabled', () => {
	const base = {
		provider: 'custom',
		username: 'a@example.com',
		password: 'test-token',
		server: 'imap.example.com:993',
		folders: 'INBOX',
		since_days: 90,
		max_messages: 200,
		verify_tls: true,
	} as unknown as ManifestConfig;

	// 缺省（未配置）按关闭处理，不能回落到开启。
	assertEquals(__testing.normalizeConfig(base).extractAttachments, false);
	assertEquals(
		__testing.normalizeConfig({
			...base,
			extract_attachments: false,
		} as unknown as ManifestConfig).extractAttachments,
		false,
	);
	assertEquals(
		__testing.normalizeConfig({
			...base,
			extract_attachments: true,
		} as unknown as ManifestConfig).extractAttachments,
		true,
	);

	// manifest 默认值也必须是关闭，描述说明需勾选才提取。
	const fields = manifest.config.fields as Array<Record<string, unknown>>;
	const field = fields.find((item) => item.id === 'extract_attachments');
	assert(field);
	assertEquals(field.default_value, false);
	assert(String(field.description).includes('勾选后才提取'));
});
