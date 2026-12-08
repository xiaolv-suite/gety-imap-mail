export interface CleanOptions {
	maxChars: number;
	/** 表格处理：保留（清洗空行列）、整体丢弃、或压平成段落。 */
	tables?: 'keep' | 'drop' | 'flatten';
	dropGreetings?: boolean;
	dropUnsubscribe?: boolean;
	/** 长链接只保留域名，适合通知/账单，避免摘要被跟踪链接占满。 */
	linkMode?: 'keep' | 'domain';
	/** 摘要里直接去掉链接；链接统一放到模板的「链接」小节。 */
	dropLinks?: boolean;
	/** 去掉正文开头与主题重复的一行。 */
	subjectEcho?: string;
}

const UNSUBSCRIBE = /退订|取消订阅|unsubscribe|manage preferences/i;
const GREETING =
	/(?:\*{1,2})?\s*(?:尊敬的|亲爱的)\s*[^\n：:。，,]{0,24}[：:，,]\s*(?:\*{1,2})?/g;
const THANKS = /感谢您(?:使用|选择|关注)[^。！\n]{0,80}[。！]?/g;
const EMAIL_OR_LINK = /https?:\/\//i;

function normalizeKey(text: string): string {
	return text
		.replace(/[\s*_`#>|·\-—]+/g, '')
		.toLowerCase();
}

export function collapseWhitespace(text: string): string {
	return String(text ?? '')
		.replace(/\r\n?/g, '\n')
		.replace(/\u00a0/g, ' ')
		.replace(/[\u200b-\u200d\ufeff]/g, '')
		.split('\n')
		.map((line) => line.replace(/[ \t]+/g, ' ').trim())
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

export function clamp(text: string, max: number): string {
	const value = collapseWhitespace(text).replace(/\n+/g, ' ');
	if (!value) return '';
	return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
}

function isTableLine(line: string): boolean {
	return /^\s*\|.*\|\s*$/.test(line);
}

function splitCells(line: string): string[] {
	return line
		.trim()
		.replace(/^\|/, '')
		.replace(/\|$/, '')
		.split('|')
		.map((cell) => cell.trim());
}

function isSeparator(cells: string[]): boolean {
	return cells.length > 0 &&
		cells.every((cell) => /^:?-{3,}:?$/.test(cell.trim()));
}

function meaningful(cell: string | undefined): boolean {
	return Boolean((cell ?? '').replace(/[*_`\s]/g, ''));
}

function cleanTableBlock(
	lines: string[],
	mode: CleanOptions['tables'],
): string[] {
	const rows = lines.map(splitCells);
	const header = rows[0] ?? [];
	const data = rows.slice(1).filter((row) => !isSeparator(row));
	if (!data.some((row) => row.some(meaningful))) return [];

	const width = Math.max(
		header.length,
		...data.map((row) => row.length),
	);
	const keepColumns: number[] = [];
	for (let column = 0; column < width; column++) {
		const hasValue = data.some((row) => meaningful(row[column]));
		const hasHeader = meaningful(header[column]);
		if (hasValue || hasHeader) keepColumns.push(column);
	}
	if (keepColumns.length === 0) return [];

	const cleaned = [header, ...data].map((row) =>
		keepColumns.map((column) => row[column] ?? '')
	);
	const cleanedHeader = cleaned[0];
	const cleanedData = cleaned.slice(1).filter((row) => row.some(meaningful));
	if (cleanedData.length === 0) return [];

	const valueCount = cleanedData.flat().filter(meaningful).length;
	const headerHasText = cleanedHeader.some(meaningful);
	if (
		mode === 'drop' ||
		!headerHasText ||
		cleanedHeader.length > 6 ||
		valueCount < 3
	) {
		if (mode === 'drop') return [];
		return cleanedData.flatMap((row) => {
			const text = row.filter(meaningful).join(' ');
			return text ? [text] : [];
		});
	}
	return [
		`| ${cleanedHeader.join(' | ')} |`,
		`| ${cleanedHeader.map(() => '---').join(' | ')} |`,
		...cleanedData.map((row) => `| ${row.join(' | ')} |`),
	];
}

function stripSubjectEcho(text: string, subject: string | undefined): string {
	if (!subject) return text;
	const lines = text.split('\n');
	while (lines.length > 0 && normalizeKey(lines[0]) === normalizeKey(subject)) {
		lines.shift();
	}
	return lines.join('\n').trim();
}

function stripGreetings(text: string): string {
	return text
		.replace(GREETING, '')
		.replace(THANKS, '')
		.replace(/[ \t]{2,}/g, ' ');
}

function stripUnsubscribe(text: string): string {
	return text.split('\n').filter((line) => !UNSUBSCRIBE.test(line)).join('\n');
}

function stripLinks(text: string): string {
	return text
		.replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, '$1')
		.replace(/https?:\/\/[^\s)>\]]+/g, '')
		.replace(/[ \t]{2,}/g, ' ')
		.replace(/\n{3,}/g, '\n\n');
}

function hostOf(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./i, '');
	} catch {
		return url;
	}
}

function linksToDomain(text: string): string {
	return text
		.replace(
			/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g,
			(_match, label: string, url: string) =>
				`${label.trim()}（${hostOf(url)}）`,
		)
		.replace(
			/https?:\/\/[^\s)>\]]+/g,
			(url) => url.length > 48 || EMAIL_OR_LINK.test(url) ? hostOf(url) : url,
		);
}

function dedupeText(text: string): string {
	const seen = new Set<string>();
	const blocks = text.split(/\n{2,}/);
	const out: string[] = [];
	for (const block of blocks) {
		const blockText = block.trim();
		if (!blockText) continue;
		const blockKey = normalizeKey(blockText);
		if (blockKey.length >= 30 && seen.has(blockKey)) continue;
		const keptLines: string[] = [];
		for (const line of block.split('\n')) {
			const key = normalizeKey(line);
			if (key.length >= 24 && seen.has(key)) continue;
			if (key.length >= 24) seen.add(key);
			if (
				keptLines.length > 0 &&
				key &&
				normalizeKey(keptLines[keptLines.length - 1]) === key
			) {
				continue;
			}
			keptLines.push(line);
		}
		const kept = keptLines.join('\n').trim();
		if (kept) out.push(kept);
		if (blockKey.length >= 30) seen.add(blockKey);
	}
	return out.join('\n\n');
}

/** 通用正文清洗：空表/宽表/重复行/问候/退订/长链接/空白。 */
export function cleanMarkdown(
	text: string,
	options: CleanOptions,
): string {
	let value = collapseWhitespace(text);
	if (options.subjectEcho) {
		value = stripSubjectEcho(value, options.subjectEcho);
	}

	const lines = value.split('\n');
	const out: string[] = [];
	for (let index = 0; index < lines.length;) {
		if (!isTableLine(lines[index])) {
			out.push(lines[index].replace(/^\|\s+/, ''));
			index += 1;
			continue;
		}
		const block: string[] = [];
		while (index < lines.length && isTableLine(lines[index])) {
			block.push(lines[index]);
			index += 1;
		}
		out.push(...cleanTableBlock(block, options.tables ?? 'keep'));
	}
	value = out.join('\n');

	if (options.dropGreetings) value = stripGreetings(value);
	if (options.dropUnsubscribe) value = stripUnsubscribe(value);
	if (options.dropLinks) value = stripLinks(value);
	if (options.linkMode === 'domain') value = linksToDomain(value);
	value = dedupeText(value);
	value = collapseWhitespace(value);

	if (value.length > options.maxChars) {
		value = `${value.slice(0, options.maxChars).trimEnd()}…`;
	}
	return value;
}

/** Newsletter/营销摘要：取前 N 段，每段限长，避免整封 HTML 正文灌入。 */
export function firstParagraphs(
	text: string,
	maxParagraphs: number,
	maxCharsEach: number,
): string {
	const paragraphs = cleanMarkdown(text, {
		maxChars: maxCharsEach * maxParagraphs,
		tables: 'flatten',
		dropGreetings: true,
		dropUnsubscribe: true,
		dropLinks: true,
	}).split(/\n{2,}/).map((paragraph) => clamp(paragraph, maxCharsEach))
		.filter(Boolean);
	return paragraphs.slice(0, maxParagraphs).join('\n\n');
}

export function formatMoney(raw: string): string {
	let value = raw
		.replace(/\*+/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	value = value
		.replace(/^人民币\s*/i, '')
		.replace(/^CNY\s*/i, '¥')
		.replace(/^RMB\s*/i, '¥')
		.replace(/^￥\s*/, '¥')
		.replace(/^US\$\s*/i, 'US$')
		.replace(/^HK\$\s*/i, 'HK$')
		.replace(/^([¥$€£])\s+/, '$1')
		.replace(/\s*(?:元|CNY|RMB)$/i, '');
	if (!/^(?:US\$|HK\$|[$¥€£])/.test(value) && /^-?\d/.test(value)) {
		value = value.startsWith('-') ? `-¥${value.slice(1)}` : `¥${value}`;
	}
	return value;
}

export function moneyValue(value: string): number {
	const number = Number(value.replace(/[^\d.-]/g, ''));
	return Number.isFinite(number) ? number : 0;
}

export function formatDate(raw: string): string {
	const value = raw.trim();
	const cn = value.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/);
	if (cn) {
		return `${cn[1]}-${cn[2].padStart(2, '0')}-${cn[3].padStart(2, '0')}`;
	}
	const slash = value.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
	if (slash) {
		return `${slash[1]}-${slash[2].padStart(2, '0')}-${
			slash[3].padStart(2, '0')
		}`;
	}
	const months: Record<string, string> = {
		jan: '01',
		feb: '02',
		mar: '03',
		apr: '04',
		may: '05',
		jun: '06',
		jul: '07',
		aug: '08',
		sep: '09',
		oct: '10',
		nov: '11',
		dec: '12',
	};
	const en = value.match(
		/(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(\d{4})/i,
	);
	if (en) {
		const month = months[en[1].slice(0, 3).toLowerCase()] ?? '01';
		return `${en[3]}-${month}-${en[2].padStart(2, '0')}`;
	}
	return value;
}

export function pickDateLike(text: string): string | undefined {
	const match = text.match(
		/(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}\s*日?(?:\s*\d{1,2}[:：]\d{2})?)/,
	);
	if (match) return match[0];
	const english = text.match(
		/(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2},?\s+\d{4}/i,
	);
	return english?.[0];
}
