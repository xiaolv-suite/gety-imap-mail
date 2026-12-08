import PostalMime, { type Address, type Email } from 'postal-mime';
import {
	buildEmailTitle,
	normalizeMarkdown,
	splitQuotedAndSignature,
	truncateText,
} from './clean.ts';
import { htmlToMarkdown } from './html.ts';
import { buildThreadMetadata } from './thread.ts';
import {
	type AttachmentMeta,
	type EmailAddress,
	type EmailMetadata,
	EmailParseError,
	type ParseContext,
	type ParsedEmail,
} from './types.ts';

const DEFAULT_MAX_RAW_BYTES = 25 * 1024 * 1024;
const DEFAULT_MAX_CONTENT_CHARS = 1_000_000;
const MAX_ATTACHMENTS = 50;
const PLAIN_SPARSE_CHARS = 80;

function toAddress(address: Address | undefined): EmailAddress | undefined {
	if (!address) return undefined;
	return {
		name: (address.name ?? '').trim(),
		address: (address.address ?? '').trim(),
	};
}

function toAddressList(list: Address[] | undefined): EmailAddress[] {
	if (!Array.isArray(list)) return [];
	return list.map(toAddress).filter((item): item is EmailAddress =>
		Boolean(item)
	);
}

function attachmentSize(content: unknown): number {
	if (typeof content === 'string') {
		return new TextEncoder().encode(content).length;
	}
	if (content instanceof Uint8Array) return content.byteLength;
	if (content instanceof ArrayBuffer) return content.byteLength;
	return 0;
}

function safeFilename(name: string | undefined): string {
	const base = String(name ?? '').split(/[\\/]/).pop() ?? '';
	// deno-lint-ignore no-control-regex
	return base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200);
}

function attachmentMetadata(email: Email): AttachmentMeta[] {
	const out: AttachmentMeta[] = [];
	for (const item of email.attachments ?? []) {
		if (out.length >= MAX_ATTACHMENTS) break;
		out.push({
			filename: safeFilename(item.filename ?? ''),
			mime: (item.mimeType ?? 'application/octet-stream').trim(),
			size: attachmentSize(item.content),
			...(item.disposition ? { disposition: item.disposition } : {}),
			...(item.contentId ? { cid: item.contentId } : {}),
		});
	}
	return out;
}

function replacementRatio(text: string): number {
	if (!text) return 0;
	const chars = [...text];
	if (chars.length === 0) return 0;
	let bad = 0;
	for (const char of chars) if (char === '\uFFFD') bad += 1;
	return bad / chars.length;
}

function normalizeReferences(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.map((item) => String(item ?? '').trim()).filter(Boolean);
	}
	if (typeof value === 'string' && value.trim()) {
		return value.split(/\s+/).map((item) => item.trim()).filter(Boolean);
	}
	return [];
}

function toIsoDate(value: string | undefined): string | undefined {
	if (!value) return undefined;
	const time = Date.parse(value);
	return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

/**
 * 把一封 RFC822 原始邮件解析为 Gety 可索引的 Markdown 文档。
 *
 * 默认行为（topic#87 拍板）：
 * - 引用回复与签名从 content 剥离，仅索引新内容；剥离后正文 <40 字符时回退完整正文；
 * - metadata 只记录 has_quoted / original_length，不存引用全文；
 * - 附件只出元数据，正文不内嵌图片。
 */
export async function parseEmail(
	raw: Uint8Array,
	ctx: ParseContext = {},
): Promise<ParsedEmail> {
	const maxRaw = ctx.maxRawBytes ?? DEFAULT_MAX_RAW_BYTES;
	if (!(raw instanceof Uint8Array) || raw.byteLength === 0) {
		throw new EmailParseError('邮件内容为空', 'empty-raw');
	}
	if (raw.byteLength > maxRaw) {
		throw new EmailParseError(
			`邮件原始大小 ${raw.byteLength} 超过上限 ${maxRaw}`,
			'too-large',
		);
	}

	let email: Email;
	try {
		// maxNestingDepth 由 postal-mime 支持；旧版本忽略未知选项，不影响解析。
		email = await PostalMime.parse(raw, {
			attachmentEncoding: 'base64',
			maxNestingDepth: 10,
		} as never);
	} catch (error) {
		throw new EmailParseError(
			`MIME 解析失败：${
				error instanceof Error ? error.message : String(error)
			}`,
			'mime-parse-failed',
		);
	}

	const warnings: string[] = [];
	const plain = (email.text ?? '').trim();
	const html = (email.html ?? '').trim();
	let htmlResult: ReturnType<typeof htmlToMarkdown> | null = null;
	if (html) {
		htmlResult = htmlToMarkdown(html, {
			keepImageAlt: ctx.keepImageAlt === true,
			maxImageCount: ctx.maxImageCount ?? 10,
		});
	}
	if (htmlResult?.warnings.length) warnings.push(...htmlResult.warnings);

	const htmlMarkdown = htmlResult?.markdown.trim() ?? '';
	// 严格 plain 优先；仅当 plain 是“请用 HTML 查看”这类短壳且 HTML 明显更丰富时改用 HTML。
	const useHtml = Boolean(
		htmlMarkdown &&
			(!plain ||
				(plain.length < PLAIN_SPARSE_CHARS &&
					htmlMarkdown.length > plain.length * 3)),
	);
	const selected = useHtml ? htmlMarkdown : plain;
	if (!selected) {
		throw new EmailParseError('邮件没有可索引的正文', 'empty-body');
	}
	if (useHtml) warnings.push('html-body');
	if (replacementRatio(selected) > 0.02) warnings.push('encoding-replacement');

	const normalized = normalizeMarkdown(selected);
	const cleaned = splitQuotedAndSignature(normalized, {
		quotedFallbackChars: ctx.quotedFallbackChars ?? 40,
	});
	const fallback = cleaned.bodyFromQuote ||
		cleaned.body.length < (ctx.quotedFallbackChars ?? 40);
	let content = ctx.stripQuoted === false
		? [cleaned.body, cleaned.quoted].filter(Boolean).join(
			'\n\n---\n\n## 引用\n\n',
		)
		: fallback
		? [cleaned.body, cleaned.quoted].filter(Boolean).join('\n\n')
		: cleaned.body;
	if (!content) content = cleaned.quoted || normalized;
	const truncated = truncateText(
		content,
		ctx.maxContentChars ?? DEFAULT_MAX_CONTENT_CHARS,
	);
	if (truncated.truncated) warnings.push('content-truncated');
	content = truncated.text;

	const from = toAddress(email.from);
	const subject = (email.subject ?? '').replace(/\s+/g, ' ').trim();
	const date = toIsoDate(email.date ?? undefined);
	const uidValidity = ctx.uidValidity === undefined
		? undefined
		: String(ctx.uidValidity);
	if (!email.messageId) warnings.push('missing-message-id');
	const references = normalizeReferences(email.references);
	const thread = await buildThreadMetadata({
		messageId: email.messageId ?? undefined,
		inReplyTo: email.inReplyTo ?? undefined,
		references,
		subject,
		fromAddress: from?.address,
		accountId: ctx.accountId,
	});
	const metadata: EmailMetadata = {
		...(email.messageId ? { message_id: email.messageId } : {}),
		...(email.inReplyTo ? { in_reply_to: email.inReplyTo } : {}),
		references,
		...(from ? { from } : {}),
		to: toAddressList(email.to),
		cc: toAddressList(email.cc),
		subject,
		...(date ? { date } : {}),
		...(ctx.folder ? { folder: ctx.folder } : {}),
		...(ctx.uid !== undefined ? { uid: ctx.uid } : {}),
		...(uidValidity ? { uid_validity: uidValidity } : {}),
		...(ctx.accountId ? { account_id: ctx.accountId } : {}),
		has_quoted: cleaned.hasQuoted,
		signature_stripped: cleaned.signatureStripped,
		original_length: cleaned.originalLength,
		attachments: attachmentMetadata(email),
		truncated: truncated.truncated,
		warnings: [...new Set(warnings)],
		thread_id: thread.thread_id,
		...(thread.thread_subject ? { thread_subject: thread.thread_subject } : {}),
	};

	return {
		title: buildEmailTitle(subject, from, date),
		content,
		metadata,
	};
}
