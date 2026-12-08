/**
 * 邮件附件文本提取入口（v0.3，topic#87）。
 *
 * 契约：extractAttachments(parts, opts) -> ExtractedAttachment[]
 * - 每个附件返回 filename/mime/size；成功带 text，跳过带 skipped/reason；
 * - 最多尝试 maxAttachments（默认 3）个可支持附件；
 * - 单附件 ≤10MiB、单邮件总量 ≤20MiB，超限只跳过该附件，不影响整封邮件；
 * - 单附件文本最多 20000 字符；
 * - 不依赖 IMAP/文件系统/网络，不接入主流程。
 */
import { extractDocxText } from './docx.ts';
import { extractOfdText } from './ofd.ts';
import { extractPdfText } from './pdf.ts';
import { decodeTextBytes, normalizeMime, sanitizeFilename } from './text.ts';
import type {
	AttachmentPart,
	AttachmentSkipReason,
	ExtractAttachmentsOptions,
	ExtractedAttachment,
} from './types.ts';
import { extractXlsxText } from './xlsx.ts';
import {
	TooManyZipEntriesError,
	UncompressedTooLargeError,
} from './zip-guard.ts';
import { extractXmlInvoiceText, type XmlInvoiceResult } from './xml.ts';

export type {
	AttachmentPart,
	AttachmentSkipReason,
	ExtractAttachmentsOptions,
	ExtractedAttachment,
} from './types.ts';
export { decodeRfc2047, decodeTextBytes } from './text.ts';

export const DEFAULT_MAX_ATTACHMENTS = 3;
export const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DEFAULT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const DEFAULT_MAX_CHARS = 20_000;
export const DEFAULT_MAX_PDF_PAGES = 10;
/** v0.3 安全取舍：XLSX 解析器暂不暴露给不可信邮件，v0.3.1 审计后再开。 */
export const ENABLE_XLSX = false;
export const DEFAULT_TIMEOUT_MS = 10_000;
/** XML 发票预扫描上限：超过该大小的 XML 不参与“优先 XML”判断。 */
const XML_PRESCAN_MAX_BYTES = 2 * 1024 * 1024;

export type AttachmentKind = 'pdf' | 'docx' | 'xlsx' | 'ofd' | 'text' | 'xml';

const XML_MIME = /^(application|text)\/(xml|xhtml\+xml)$/i;
const SKIP_MIME = /^(image|audio|video)\//i;
const SKIP_MIME_EXACT =
	/^(application\/(zip|x-zip-compressed|x-rar-compressed|x-7z-compressed|gzip|x-tar|msword|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.presentationml\.presentation))$/i;
const SKIP_EXT =
	/\.(pptx|ppt|doc|zip|rar|7z|gz|tgz|tar|png|jpe?g|gif|webp|bmp|svg|heic|mp4|mov|mp3|wav)$/i;

/** 根据 MIME + 扩展名判定可提取类型；不支持返回 null。 */
export function resolveAttachmentKind(
	mimeRaw: string,
	filename: string,
): AttachmentKind | null {
	const mime = normalizeMime(mimeRaw);
	const name = String(filename ?? '');
	if (
		SKIP_MIME.test(mime) || SKIP_MIME_EXACT.test(mime) || SKIP_EXT.test(name)
	) return null;

	const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
	if (mime === 'application/ofd' || ext === 'ofd') return 'ofd';
	if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
	if (
		mime ===
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
		ext === 'docx'
	) {
		return 'docx';
	}
	// 纯文本扩展名优先：部分邮件客户端把 .csv 标成 application/vnd.ms-excel
	if (ext === 'txt' || ext === 'csv' || ext === 'tsv') return 'text';
	if (
		mime ===
			'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
		mime === 'application/vnd.ms-excel' ||
		ext === 'xlsx' ||
		ext === 'xls'
	) {
		return 'xlsx';
	}
	if (
		mime === 'text/plain' ||
		mime === 'text/csv' ||
		mime === 'application/csv'
	) {
		return 'text';
	}
	if (XML_MIME.test(mime) || ext === 'xml') return 'xml';
	return null;
}

export async function extractAttachments(
	parts: readonly AttachmentPart[],
	opts: ExtractAttachmentsOptions = {},
): Promise<ExtractedAttachment[]> {
	const maxAttachments = Math.max(
		0,
		opts.maxAttachments ?? DEFAULT_MAX_ATTACHMENTS,
	);
	const maxFileBytes = Math.max(1, opts.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES);
	const maxTotalBytes = Math.max(
		1,
		opts.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES,
	);
	const maxChars = Math.max(1, opts.maxCharsPerAttachment ?? DEFAULT_MAX_CHARS);
	const maxPdfPages = Math.max(1, opts.maxPdfPages ?? DEFAULT_MAX_PDF_PAGES);
	const timeoutMs = Math.max(1, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
	const preferredXml = findPreferredXml(
		parts,
		Math.min(maxFileBytes, XML_PRESCAN_MAX_BYTES),
	);

	const slots = selectExtractionSlots(
		parts,
		preferredXml,
		maxAttachments,
		maxFileBytes,
	);
	const out: ExtractedAttachment[] = [];
	let totalBytes = 0;

	for (let index = 0; index < (parts?.length ?? 0); index++) {
		const part = parts[index];
		const filename = sanitizeFilename(part?.filename ?? '');
		const mime = normalizeMime(part?.mime ?? '');
		const content = part?.content instanceof Uint8Array
			? part.content
			: new Uint8Array(0);
		const size = content.byteLength;
		const base = { filename, mime, size };

		if (size === 0) {
			out.push({ ...base, skipped: true, reason: 'empty' });
			continue;
		}

		const kind = resolveAttachmentKind(mime, filename);
		if (!kind) {
			// 图片/压缩包等不可提取类型不计入附件预算，避免挤掉 PDF/XML
			out.push({ ...base, skipped: true, reason: 'unsupported-type' });
			continue;
		}
		if (kind === 'xlsx' && !ENABLE_XLSX) {
			out.push({
				...base,
				skipped: true,
				reason: 'unsupported-type',
				note: 'XLSX 提取在 v0.3 暂停，v0.3.1 再开',
			});
			continue;
		}

		totalBytes += size;
		if (size > maxFileBytes) {
			out.push({ ...base, skipped: true, reason: 'too-large-file' });
			continue;
		}
		if (totalBytes > maxTotalBytes) {
			out.push({ ...base, skipped: true, reason: 'too-large-total' });
			continue;
		}

		if (kind === 'xml') {
			const isPreferred = preferredXml?.index === index;
			let result: XmlInvoiceResult;
			try {
				result = isPreferred
					? preferredXml!.result
					: extractXmlInvoiceText(content);
			} catch {
				out.push({ ...base, skipped: true, reason: 'extract-failed' });
				continue;
			}
			if (!result.invoice) {
				// 普通 XML（配置/数据）不索引，避免把任意 XML 当正文
				out.push({ ...base, skipped: true, reason: 'unsupported-type' });
				continue;
			}
			if (!slots.has(index)) {
				out.push({ ...base, skipped: true, reason: 'attachment-limit' });
				continue;
			}
			out.push({ ...base, text: result.text.slice(0, maxChars) });
			continue;
		}

		// 同封邮件已有 XML 发票：PDF 只保留附件名，优先使用 XML 的结构化字段
		if (kind === 'pdf' && preferredXml) {
			out.push({ ...base, skipped: true, reason: 'xml-preferred' });
			continue;
		}

		if (!slots.has(index)) {
			out.push({ ...base, skipped: true, reason: 'attachment-limit' });
			continue;
		}

		const result = await extractOne(kind, content, {
			maxPdfPages,
			maxChars,
			timeoutMs,
		});
		if (result.reason) {
			out.push({
				...base,
				skipped: true,
				reason: result.reason,
				...(result.note ? { note: result.note } : {}),
			});
			continue;
		}
		const text = result.text?.slice(0, maxChars) ?? '';
		if (!text.trim()) {
			out.push({
				...base,
				skipped: true,
				reason: kind === 'pdf' ? 'scanned-pdf' : 'empty-text',
			});
			continue;
		}
		out.push({ ...base, text });
	}

	return out;
}

interface PreferredXml {
	index: number;
	result: XmlInvoiceResult;
}

/**
 * 选出最多 maxAttachments 个提取槽：优先 XML 发票先占 1 个槽，再按输入顺序
 * 选其他可提取附件；被 XML 优先覆盖的 PDF、已禁用的 XLSX 不占槽。
 */
function selectExtractionSlots(
	parts: readonly AttachmentPart[],
	preferredXml: PreferredXml | null,
	maxAttachments: number,
	maxFileBytes: number,
): Set<number> {
	const slots = new Set<number>();
	if (maxAttachments <= 0) return slots;
	if (preferredXml) slots.add(preferredXml.index);
	for (let index = 0; index < (parts?.length ?? 0); index++) {
		if (slots.size >= maxAttachments) break;
		if (slots.has(index)) continue;
		const part = parts[index];
		const content = part?.content instanceof Uint8Array
			? part.content
			: new Uint8Array(0);
		if (!content.byteLength || content.byteLength > maxFileBytes) continue;
		const filename = sanitizeFilename(part.filename ?? '');
		const mime = normalizeMime(part.mime ?? '');
		const kind = resolveAttachmentKind(mime, filename);
		if (!kind || kind === 'xlsx') continue;
		if (kind === 'pdf' && preferredXml) continue;
		if (kind === 'xml') {
			if (preferredXml?.index === index) {
				slots.add(index);
				continue;
			}
			try {
				if (!extractXmlInvoiceText(content).invoice) continue;
			} catch {
				continue;
			}
		}
		slots.add(index);
	}
	return slots;
}

function findPreferredXml(
	parts: readonly AttachmentPart[],
	maxBytes: number,
): PreferredXml | null {
	for (let index = 0; index < (parts?.length ?? 0); index++) {
		const part = parts[index];
		const content = part?.content instanceof Uint8Array
			? part.content
			: new Uint8Array(0);
		if (!content.byteLength || content.byteLength > maxBytes) continue;
		const filename = sanitizeFilename(part.filename ?? '');
		const mime = normalizeMime(part.mime ?? '');
		if (resolveAttachmentKind(mime, filename) !== 'xml') continue;
		try {
			const result = extractXmlInvoiceText(content);
			if (result.invoice) return { index, result };
		} catch {
			// 损坏 XML 不参与优先判断
		}
	}
	return null;
}

interface ExtractOneOptions {
	maxPdfPages: number;
	maxChars: number;
	timeoutMs: number;
}

interface ExtractOneResult {
	text?: string;
	reason?: AttachmentSkipReason;
	note?: string;
}

async function extractOne(
	kind: AttachmentKind,
	content: Uint8Array,
	opts: ExtractOneOptions,
): Promise<ExtractOneResult> {
	const task = runExtractor(kind, content, opts).catch(
		(error): ExtractOneResult => ({
			reason: error instanceof UncompressedTooLargeError
				? 'too-large-uncompressed'
				: error instanceof TooManyZipEntriesError
				? 'too-many-entries'
				: 'extract-failed',
		}),
	);
	const raced = await withTimeout(task, opts.timeoutMs);
	if (raced === 'timeout') return { reason: 'timeout' };
	return raced;
}

async function runExtractor(
	kind: AttachmentKind,
	content: Uint8Array,
	opts: ExtractOneOptions,
): Promise<ExtractOneResult> {
	switch (kind) {
		case 'pdf':
			return await extractPdfText(
				content,
				opts.maxPdfPages,
				opts.maxChars,
			);
		case 'docx':
			return { text: extractDocxText(content) };
		case 'ofd':
			try {
				return { text: extractOfdText(content, opts.maxChars) };
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error);
				return {
					reason: error instanceof UncompressedTooLargeError
						? 'too-large-uncompressed'
						: error instanceof TooManyZipEntriesError
						? 'too-many-entries'
						: 'extract-failed',
					note: `OFD 解析失败：${reason.slice(0, 120)}`,
				};
			}
		case 'xlsx':
			return { text: extractXlsxText(content) };
		case 'text':
			return { text: decodeTextBytes(content) };
		case 'xml':
			return { text: extractXmlInvoiceText(content).text };
	}
}

async function withTimeout<T>(
	task: Promise<T>,
	timeoutMs: number,
): Promise<T | 'timeout'> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			task,
			new Promise<'timeout'>((resolve) => {
				timer = setTimeout(() => resolve('timeout'), timeoutMs);
			}),
		]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}
