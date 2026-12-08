import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import { parseEmail } from '../../src/mail/parse/index.ts';
import { stripThreadSubjectPrefixes } from '../../src/mail/parse/thread.ts';
import { renderEmail } from '../../src/mail/templates/index.ts';

const encoder = new TextEncoder();

function rawEmail(options: {
	subject: string;
	from?: string;
	messageId?: string;
	inReplyTo?: string;
	references?: string;
	body?: string;
}): Uint8Array {
	const lines = [
		`From: ${options.from ?? 'sender@example.com'}`,
		'To: me@example.com',
		`Subject: ${options.subject}`,
		'Date: Mon, 07 Dec 2026 10:00:00 +0800',
		'MIME-Version: 1.0',
		'Content-Type: text/plain; charset=utf-8',
		'Content-Transfer-Encoding: 8bit',
	];
	if (options.messageId) lines.push(`Message-ID: ${options.messageId}`);
	if (options.inReplyTo) lines.push(`In-Reply-To: ${options.inReplyTo}`);
	if (options.references) lines.push(`References: ${options.references}`);
	lines.push('', options.body ?? '正文内容');
	return encoder.encode(`${lines.join('\r\n')}\r\n`);
}

Deno.test('thread：原始/回复/转发共享 thread_id，前缀去干净', async () => {
	const original = await parseEmail(rawEmail({
		subject: 'Project   Update',
		messageId: '<Root-ID@Example.com>',
	}));
	const reply = await parseEmail(rawEmail({
		subject: 'Re: Project Update',
		messageId: '<reply@example.com>',
		inReplyTo: '<root-id@example.com>',
		references: ' <ROOT-ID@EXAMPLE.COM>   <reply-parent@example.com> ',
	}));
	const forward = await parseEmail(rawEmail({
		subject: 'Fwd: Re:  Project Update',
		messageId: '<forward@example.com>',
		references: '<root-id@example.com>',
	}));

	const ids = [original, reply, forward].map((item) => item.metadata.thread_id);
	for (const id of ids) assertMatch(id ?? '', /^[0-9a-f]{16}$/);
	assertEquals(ids[1], ids[0]);
	assertEquals(ids[2], ids[0]);
	for (const item of [original, reply, forward]) {
		assertEquals(item.metadata.thread_subject, 'Project Update');
	}
});

Deno.test('thread：无 Message-ID 时回退主题+域，大小写/空白/前缀一致', async () => {
	const first = await parseEmail(rawEmail({
		subject: 'Re:  Fallback   Topic',
		from: 'first@Example.COM',
	}));
	const second = await parseEmail(rawEmail({
		subject: 'Fwd:fallback topic',
		from: 'second@example.com',
	}));
	const otherDomain = await parseEmail(rawEmail({
		subject: 'Fallback Topic',
		from: 'third@other.example',
	}));

	assertMatch(first.metadata.thread_id ?? '', /^[0-9a-f]{16}$/);
	assertEquals(first.metadata.thread_id, second.metadata.thread_id);
	assertEquals(first.metadata.thread_subject, 'Fallback Topic');
	assert(!first.metadata.thread_subject?.includes('Re:'));
	assert(!first.metadata.thread_subject?.includes('Fwd:'));
	assert(
		first.metadata.thread_id !== otherDomain.metadata.thread_id,
		'不同发件域不应合并到同一会话',
	);
});

Deno.test('thread：同一 Message-ID 跨账号不合并', async () => {
	const raw = rawEmail({
		subject: 'Cross Account Thread',
		messageId: '<same@example.com>',
	});
	const first = await parseEmail(raw, { accountId: 'account-a' });
	const second = await parseEmail(raw, { accountId: 'account-b' });
	const again = await parseEmail(raw, { accountId: 'account-a' });

	assertMatch(first.metadata.thread_id ?? '', /^[0-9a-f]{16}$/);
	assert(
		first.metadata.thread_id !== second.metadata.thread_id,
		'不同账号同一 Message-ID 不应共用 thread_id',
	);
	assertEquals(again.metadata.thread_id, first.metadata.thread_id);
});

Deno.test('thread：中文前缀与 OTP 会话标题脱敏', async () => {
	assertEquals(
		stripThreadSubjectPrefixes('回复：转发: Re: 项目进展'),
		'项目进展',
	);
	assertEquals(stripThreadSubjectPrefixes('Fwd:  Fwd: 账单'), '账单');

	const parsed = await parseEmail(rawEmail({
		subject: 'Your verification code 482913',
		messageId: '<otp@example.com>',
		body: 'Your verification code is 482913, valid for 5 minutes.',
	}));
	const rendered = renderEmail(parsed);
	assertEquals(rendered.metadata.category, 'otp');
	assertEquals(rendered.metadata.thread_id, parsed.metadata.thread_id);
	assertEquals(rendered.metadata.thread_subject, '验证码邮件');
});
