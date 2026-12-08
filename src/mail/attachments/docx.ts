/**
 * DOCX 文本提取：fflate 解压 + 解析 word/document.xml 的 <w:t>。
 *
 * 不依赖 mammoth（其 __proto__ 处理在 Deno 沙箱会失败）；只取正文文本，
 * 表格按行拼接，图片/页眉页脚不处理。
 */
import { unzipSync } from 'fflate';
import { decodeXmlEntities, normalizeExtractedText } from './text.ts';
import {
	assertZipWithinLimits,
	MAX_UNCOMPRESSED_ENTRY,
	MAX_UNCOMPRESSED_TOTAL,
	UncompressedTooLargeError,
} from './zip-guard.ts';

const DOCUMENT_XML = 'word/document.xml';

export function extractDocxText(bytes: Uint8Array): string {
	assertZipWithinLimits(bytes);
	let total = 0;
	let oversize: string | null = null;
	const files = unzipSync(bytes, {
		filter: (file) => {
			// 只解压正文；其余 entry 一律跳过，避免 zip bomb
			if (file.name !== DOCUMENT_XML) return false;
			if (
				file.originalSize > MAX_UNCOMPRESSED_ENTRY ||
				total + file.originalSize > MAX_UNCOMPRESSED_TOTAL
			) {
				oversize = file.name;
				return false;
			}
			total += file.originalSize;
			return true;
		},
	});
	if (oversize) {
		throw new UncompressedTooLargeError(
			`${oversize} uncompressed size exceeds limit`,
		);
	}
	const xmlBytes = files[DOCUMENT_XML];
	if (!xmlBytes) throw new Error('DOCX 缺少 word/document.xml');
	const xml = new TextDecoder('utf-8').decode(xmlBytes);
	return normalizeExtractedText(docxXmlToText(xml));
}

/** 把 word/document.xml 转成纯文本（保留段落/换行/制表符）。 */
export function docxXmlToText(xml: string): string {
	const token =
		/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>|<w:cr\b[^>]*\/>|<\/w:p>/g;
	let out = '';
	for (const match of xml.matchAll(token)) {
		if (match[1] !== undefined) {
			out += decodeXmlEntities(match[1]);
		} else if (match[0].startsWith('<w:tab')) {
			out += '\t';
		} else {
			// w:br / w:cr / </w:p> 都作为换行
			out += '\n';
		}
	}
	return out;
}
