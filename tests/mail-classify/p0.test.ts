import { assert, assertEquals } from 'jsr:@std/assert@1';
import { redactSensitive } from '../../src/mail/templates/redact.ts';
import {
	categoryHintFor,
	renderEmail,
} from '../../src/mail/templates/index.ts';
import type { ParsedEmail } from '../../src/mail/parse/types.ts';

function parsed(overrides: Partial<ParsedEmail['metadata']>): ParsedEmail {
	return {
		title: 't',
		content: 'hello',
		metadata: {
			subject: 'random',
			references: [],
			to: [],
			cc: [],
			attachments: [],
			has_quoted: false,
			signature_stripped: false,
			original_length: 5,
			truncated: false,
			warnings: [],
			...overrides,
		},
	} as unknown as ParsedEmail;
}

Deno.test('redactUrlSecrets: token/code removed, other params kept', () => {
	const result = redactSensitive(
		'点击 https://example.com/reset?token=abc123&code=987654&id=42 完成',
	);
	assert(!result.text.includes('abc123'));
	assert(!result.text.includes('987654'));
	assert(result.text.includes('id=42'));
	assert(result.redactions.includes('url-token'));
});

Deno.test('redactUrlSecrets: malformed URL keeps non-secret params', () => {
	const result = redactSensitive(
		'https://exa mple.com/cb?token=secret-token&id=7',
	);
	assert(!result.text.includes('secret-token'));
	assert(result.text.includes('id=7'));
});

Deno.test('redactUrlSecrets: nested and encoded redirect tokens removed', () => {
	const single = redactSensitive(
		'https://x.com/?redirect=https%3A%2F%2Fevil%2F%3Ftoken%3Dabc123',
	);
	assert(!single.text.includes('abc123'));
	const double = redactSensitive(
		'https://x.com/?redirect=https%253A%252F%252Fevil%252F%253Ftoken%253Dabc123',
	);
	assert(!double.text.includes('abc123'));
	const nested = redactSensitive(
		'https://x.com/?next=https://evil/?code=987654&id=42',
	);
	assert(!nested.text.includes('987654'));
	const plain = redactSensitive('https://x.com/?id=42');
	assert(plain.text.includes('id=42'));
});

Deno.test('low confidence exposes category candidates', () => {
	const rendered = renderEmail(parsed({}));
	const metadata = rendered.metadata as unknown as Record<string, unknown>;
	assertEquals(metadata.category, 'other');
	assertEquals(metadata.category_confidence, 'low');
	assert(typeof metadata.category_candidates === 'string');
	assert(String(metadata.category_candidates).includes('personal:'));
	assert(rendered.content.startsWith('> 分类：其他'));
});

Deno.test('high confidence has no hint or candidates', () => {
	const base = parsed({
		subject: '您的验证码是 482913',
	});
	base.content = '验证码 482913，5 分钟内有效。';
	const rendered = renderEmail(base);
	const metadata = rendered.metadata as unknown as Record<string, unknown>;
	assertEquals(metadata.category, 'otp');
	assertEquals(metadata.category_candidates, undefined);
	assert(!rendered.content.startsWith('> 分类：'));
});

Deno.test('low confidence non-other gets no "其他" hint', () => {
	const hint = categoryHintFor({
		category: 'invoice',
		confidence: 'low',
		score: 55,
		candidates: [{ category: 'invoice', score: 55 }],
		reasons: [],
	});
	assertEquals(hint, '');
	assert(
		categoryHintFor({
			category: 'other',
			confidence: 'low',
			score: 55,
			candidates: [{ category: 'invoice', score: 55 }],
			reasons: [],
		}).includes('分类：其他'),
	);
});
