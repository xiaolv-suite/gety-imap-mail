/**
 * 附件文本解码工具：RFC 2047 文件名、字符集探测（UTF-8/GB18030）、
 * 文本规范化。全部为纯函数，方便单测。
 */

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const UTF16LE_BOM = [0xff, 0xfe];
const UTF16BE_BOM = [0xfe, 0xff];

export function normalizeMime(raw: string): string {
	const value = String(raw ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
	return value || 'application/octet-stream';
}

/** RFC 2047 encoded-word（B/Q）解码；无法解码时保留原文。 */
export function decodeRfc2047(raw: string): string {
	const input = String(raw ?? '');
	if (!input || !input.includes('=?')) return input;
	// 相邻 encoded-word 之间的折行空白应被忽略
	const joined = input.replace(/\?=\s+=\?/g, '?==?');
	return joined.replace(
		/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
		(_match, charset: string, encoding: string, data: string) => {
			try {
				const bytes = encoding.toLowerCase() === 'b'
					? decodeBase64Bytes(data)
					: decodeQBytes(data);
				return new TextDecoder(charsetLabel(charset)).decode(bytes);
			} catch {
				return data;
			}
		},
	);
}

/** 文件名清洗：解 RFC 2047、去路径与控制字符、限长。 */
export function sanitizeFilename(raw: string): string {
	const decoded = decodeRfc2047(String(raw ?? ''));
	const base = decoded.split(/[\\/]/).pop() ?? '';
	// deno-lint-ignore no-control-regex
	const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
	return clean.slice(0, 200) || 'attachment';
}

/** 字节解码：BOM → UTF-8；失败/乱码时回退 GB18030（取替换率更低者）。 */
export function decodeTextBytes(bytes: Uint8Array): string {
	if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return '';
	if (startsWith(bytes, UTF8_BOM)) {
		return normalizeExtractedText(
			new TextDecoder('utf-8').decode(bytes.subarray(UTF8_BOM.length)),
		);
	}
	if (startsWith(bytes, UTF16LE_BOM)) {
		return normalizeExtractedText(
			new TextDecoder('utf-16le').decode(bytes.subarray(2)),
		);
	}
	if (startsWith(bytes, UTF16BE_BOM)) {
		return normalizeExtractedText(
			new TextDecoder('utf-16be').decode(bytes.subarray(2)),
		);
	}

	const utf8 = new TextDecoder('utf-8').decode(bytes);
	const utf8Bad = replacementRatio(utf8);
	if (utf8Bad <= 0.005) return normalizeExtractedText(utf8);

	try {
		const gb = new TextDecoder('gb18030').decode(bytes);
		const gbBad = replacementRatio(gb);
		return normalizeExtractedText(gbBad < utf8Bad ? gb : utf8);
	} catch {
		return normalizeExtractedText(utf8);
	}
}

export function normalizeExtractedText(text: string): string {
	return String(text ?? '')
		.replace(/\r\n?/g, '\n')
		// deno-lint-ignore no-control-regex
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function replacementRatio(text: string): number {
	if (!text) return 0;
	let bad = 0;
	let total = 0;
	for (const char of text) {
		total += 1;
		if (char === '\uFFFD') bad += 1;
	}
	return total === 0 ? 0 : bad / total;
}

/** 解码 XML 文本节点实体（含数字实体）。 */
export function decodeXmlEntities(text: string): string {
	return String(text ?? '')
		.replace(
			/&#x([0-9a-fA-F]+);/g,
			(_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)),
		)
		.replace(
			/&#([0-9]+);/g,
			(_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)),
		)
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&');
}

function charsetLabel(raw: string): string {
	const label = raw.trim().toLowerCase().replace(/^["']|["']$/g, '');
	if (/^(gb2312|gbk|gb18030|cp936|ms936)$/.test(label)) return 'gb18030';
	if (label === 'utf8') return 'utf-8';
	if (label === 'latin1' || label === 'iso8859-1') return 'iso-8859-1';
	return label;
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
	if (bytes.byteLength < prefix.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (bytes[i] !== prefix[i]) return false;
	}
	return true;
}

function decodeBase64Bytes(data: string): Uint8Array {
	const clean = data.replace(/\s+/g, '');
	const binary = atob(clean);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

function decodeQBytes(data: string): Uint8Array {
	const bytes: number[] = [];
	const encoder = new TextEncoder();
	for (let i = 0; i < data.length; i++) {
		const char = data[i];
		if (char === '_') {
			bytes.push(0x20);
			continue;
		}
		if (char === '=' && i + 2 < data.length) {
			const hex = data.slice(i + 1, i + 3);
			if (/^[0-9a-fA-F]{2}$/.test(hex)) {
				bytes.push(parseInt(hex, 16));
				i += 2;
				continue;
			}
		}
		const code = char.charCodeAt(0);
		if (code < 0x80) {
			bytes.push(code);
		} else {
			bytes.push(...encoder.encode(char));
		}
	}
	return new Uint8Array(bytes);
}
