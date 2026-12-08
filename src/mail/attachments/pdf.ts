/**
 * 文本型 PDF 提取（unpdf 的 serverless PDF.js 构建）。
 *
 * - 逐页调用 PDF document API，最多 maxPages 页；达到文本预算即停，
 *   不依赖 unpdf.extractText 的 pages 参数（2.2.3 实际会解析全部页）；
 * - 中文 CID 字体通过打包的 cMap 解析，不依赖 cMapUrl 网络/文件路径；
 * - 加密 PDF 抛 PasswordException → encrypted-pdf；
 * - cMap/字体仍缺失 → cjk-font-missing；
 * - 无可提取文本（扫描件/纯图片页）→ scanned-pdf；
 * - 其他解析异常 → extract-failed，不向调用方抛出。
 */
import { getDocumentProxy } from 'unpdf';
import { getBundledCMap } from './cmaps.ts';
import { normalizeExtractedText } from './text.ts';
import type { AttachmentSkipReason } from './types.ts';

export interface PdfTextResult {
	text?: string;
	reason?: AttachmentSkipReason;
}

/** 少于该数量的非空白字符视为扫描件（无可索引文本）。 */
const MIN_PDF_TEXT_CHARS = 5;
const DEFAULT_MAX_CHARS = 20_000;

/**
 * PDF.js 6.x 的 BinaryDataFactory：按需返回打包 cMap。
 * kind 为 'cMapUrl'（PDF.js 内部命名），filename 形如 UniGB-UCS2-H.bcmap。
 */
class BundledBinaryDataFactory {
	fetch(
		{ kind, filename }: { kind: string; filename: string },
	): Promise<Uint8Array> {
		if (kind === 'cMapUrl') {
			const bytes = getBundledCMap(filename);
			if (bytes) return Promise.resolve(bytes);
		}
		return Promise.reject(
			new Error(`missing bundled binary data: ${kind}/${filename}`),
		);
	}
}

export async function extractPdfText(
	bytes: Uint8Array,
	maxPages = 10,
	maxChars = DEFAULT_MAX_CHARS,
): Promise<PdfTextResult> {
	let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
	try {
		pdf = await getDocumentProxy(bytes, {
			// 附件来自外部邮件：禁用 eval，限制单张图片解码内存；
			// useWorkerFetch=false 让 PDF.js 使用主线程 BinaryDataFactory。
			isEvalSupported: false,
			maxImageSize: 16 * 1024 * 1024,
			useWorkerFetch: false,
			BinaryDataFactory: BundledBinaryDataFactory,
		} as never);
		const pageCount = Math.max(
			1,
			Math.min(pdf.numPages, Math.max(1, maxPages)),
		);
		const budget = Math.max(1, maxChars);
		let text = '';
		for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
			const page = await pdf.getPage(pageNumber);
			try {
				const content = await page.getTextContent();
				for (
					const item of content.items as Array<{
						str?: string;
						hasEOL?: boolean;
					}>
				) {
					if (typeof item.str !== 'string') continue;
					text += item.str;
					if (item.hasEOL) text += '\n';
				}
			} finally {
				page.cleanup();
			}
			if (text.length >= budget) break;
		}
		const normalized = normalizeExtractedText(text).slice(0, budget);
		if (normalized.replace(/\s+/g, '').length < MIN_PDF_TEXT_CHARS) {
			return { reason: 'scanned-pdf' };
		}
		return { text: normalized };
	} catch (error) {
		return { reason: classifyPdfError(error) };
	} finally {
		if (pdf) {
			try {
				const task = (pdf as unknown as {
					loadingTask?: { destroy: () => Promise<void> };
				}).loadingTask;
				await task?.destroy();
			} catch {
				// 释放失败不影响已提取文本
			}
		}
	}
}

export function classifyPdfError(error: unknown): AttachmentSkipReason {
	const name = (error as { name?: string } | null)?.name ?? '';
	const message = error instanceof Error ? error.message : String(error ?? '');
	if (name === 'PasswordException' || /password/i.test(message)) {
		return 'encrypted-pdf';
	}
	if (/cMap|CMap|translateFont|CIDFont|missing bundled binary/i.test(message)) {
		return 'cjk-font-missing';
	}
	return 'extract-failed';
}
