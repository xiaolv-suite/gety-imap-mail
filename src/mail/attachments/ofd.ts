/**
 * OFD 发票文本提取（铁路客票/行程单/全电发票常用）。
 *
 * OFD 本质是 ZIP：OFD.xml → DocRoot → Document.xml → Pages/<page>/Content.xml，
 * 正文在 Content.xml 的 ofd:TextCode 节点中。这里只做文本读取，跳过 Signs/，
 * 不验签、不渲染版面；发票字段用标签文本的正则做轻量识别。
 */
import { unzipSync } from 'fflate';
import { assertZipWithinLimits } from './zip-guard.ts';
import { decodeXmlEntities, normalizeExtractedText } from './text.ts';

const TEXT_LIMIT = 20_000;

interface OfdFields {
	invoiceNumber?: string;
	amount?: string;
	issuer?: string;
	date?: string;
	items?: string;
}

/** 提取 OFD 文本；无文本/非 OFD ZIP 时抛错，由调用方降级为 skipped。 */
export function extractOfdText(
	bytes: Uint8Array,
	maxChars = TEXT_LIMIT,
): string {
	assertZipWithinLimits(bytes);
	const files = unzipSync(bytes, {
		filter: (file) =>
			/\.xml$/i.test(file.name) &&
			!/(^|\/)Signs\//i.test(file.name),
	});
	const names = Object.keys(files);
	const read = (name: string | undefined): string => {
		if (!name || !files[name]) return '';
		return new TextDecoder('utf-8').decode(files[name]);
	};
	const find = (suffix: string): string | undefined => {
		const target = normalizePath(suffix).toLowerCase();
		return names.find((name) => name.toLowerCase() === target) ??
			names.find((name) => name.toLowerCase().endsWith(`/${target}`));
	};

	const ofdXml = read(find('OFD.xml'));
	const docRoot = normalizePath(
		firstTag(ofdXml, 'DocRoot') || firstTag(ofdXml, 'Document') || '',
	);
	const docXml = read(find(docRoot) ?? find('Document.xml'));
	const docDir = docRoot.includes('/')
		? docRoot.slice(0, docRoot.lastIndexOf('/') + 1)
		: '';
	const baseLocs = [
		...docXml.matchAll(
			/<(?:[A-Za-z0-9]+:)?BaseLoc\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?BaseLoc>/gi,
		),
	].map((match) => {
		const raw = normalizePath(decodeXmlEntities(match[1]));
		if (!raw) return '';
		return raw.startsWith('/') ? raw.slice(1) : `${docDir}${raw}`;
	}).filter(Boolean);

	const pagePaths = baseLocs.length > 0
		? baseLocs
		: names.filter((name) => /(^|\/)Content\.xml$/i.test(name)).sort();

	const textCodes: string[] = [];
	for (const pagePath of pagePaths) {
		const pageXml = read(find(pagePath));
		for (
			const match of pageXml.matchAll(
				/<(?:[A-Za-z0-9]+:)?TextCode\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9]+:)?TextCode>/gi,
			)
		) {
			const value = normalizeExtractedText(
				decodeXmlEntities(match[1]),
			);
			if (value) textCodes.push(value);
		}
	}

	const allText = normalizeExtractedText(textCodes.join(' ')).slice(
		0,
		Math.max(1, maxChars),
	);
	if (!allText) throw new Error('OFD 无可提取文本');
	const fields = extractOfdFields(allText);
	return fields ? renderOfdInvoice(fields, allText) : allText;
}

function firstTag(xml: string, tag: string): string {
	const match = xml.match(
		new RegExp(
			`<(?:[A-Za-z0-9]+:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9]+:)?${tag}>`,
			'i',
		),
	);
	return match ? decodeXmlEntities(match[1]).trim() : '';
}

function normalizePath(raw: string): string {
	return String(raw ?? '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
}

function extractOfdFields(text: string): OfdFields | null {
	const value = (pattern: RegExp): string | undefined => {
		const match = text.match(pattern);
		return match?.[1]?.replace(/\s+/g, ' ').trim() || undefined;
	};
	const fields: OfdFields = {
		invoiceNumber: value(
			/(?:发票号码|发票号|发票代码)[：:]\s*([0-9A-Za-z]{8,32})/,
		),
		amount: value(
			/(?:价税合计(?:[（(]小写[）)])?|合计金额)[：:]\s*[¥￥]?\s*(-?\d[\d,]*\.?\d{0,2})/,
		) ??
			value(
				/(?:金额)[：:]\s*[¥￥]?\s*(-?\d[\d,]*\.?\d{0,2})/,
			),
		issuer: value(
			/(?:销售方名称|销售方|开票方|收款方)[：:]\s*([^\s：:]{2,40})/,
		),
		date: value(
			/(?:开票日期|日期)[：:]\s*(\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)/,
		),
		items: value(
			/(?:项目名称|货物或应税劳务名称|商品名称)[：:]\s*([^\n]{1,80})/,
		),
	};
	return fields.invoiceNumber || fields.amount ? fields : null;
}

function renderOfdInvoice(fields: OfdFields, fallback: string): string {
	const lines = ['## OFD 发票'];
	if (fields.invoiceNumber) lines.push(`- 发票号：${fields.invoiceNumber}`);
	if (fields.issuer) lines.push(`- 开票方：${fields.issuer}`);
	if (fields.amount) lines.push(`- 金额：${fields.amount}`);
	if (fields.items) lines.push(`- 项目：${fields.items}`);
	if (fields.date) lines.push(`- 日期：${fields.date}`);
	return lines.length > 1 ? lines.join('\n') : fallback;
}
