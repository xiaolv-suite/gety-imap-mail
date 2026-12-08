/**
 * 中文电子发票 XML 解析（高德/滴滴/12306 等常随邮件附带）。
 *
 * 只做轻量标签扫描：提取发票号/金额/开票方/项目/日期；命中发票信号时
 * 生成固定字段文本，供调用方优先于同封 PDF 使用。
 */
import {
	decodeTextBytes,
	decodeXmlEntities,
	normalizeExtractedText,
} from './text.ts';

export interface XmlInvoiceFields {
	invoiceNumber?: string;
	amount?: string;
	issuer?: string;
	items?: string;
	date?: string;
}

export interface XmlInvoiceResult {
	/** 是否识别为发票 XML */
	invoice: boolean;
	fields: XmlInvoiceFields;
	/** 发票命中时为固定字段文本；否则为全部叶子文本 */
	text: string;
}

const FIELD_TAGS: Record<keyof XmlInvoiceFields, string[]> = {
	invoiceNumber: [
		'invoicenumber',
		'invoiceno',
		'invoiceid',
		'invoicecode',
		'fphm',
		'fpdm',
		'发票号码',
		'发票号',
		'发票代码',
		'号码',
	],
	amount: [
		'totalamwithtax',
		'totalamountwithtax',
		'totalamount',
		'taxinclusivetotalamount',
		'totaltaxincludedamount',
		'amount',
		'total',
		'价税合计',
		'合计金额',
		'金额',
	],
	issuer: [
		'sellername',
		'seller',
		'issuer',
		'开票方',
		'销售方名称',
		'销售方',
		'收款方',
		'开票单位',
	],
	items: [
		'itemname',
		'goodsname',
		'servicename',
		'项目名称',
		'货物或应税劳务名称',
		'商品名称',
		'项目',
	],
	date: [
		'issuedate',
		'invoicedate',
		'invoiceday',
		'billdate',
		'开票日期',
		'日期',
	],
};

export function extractXmlInvoiceText(bytes: Uint8Array): XmlInvoiceResult {
	const xml = decodeTextBytes(bytes);
	const values = collectLeafValues(xml);
	const fields: XmlInvoiceFields = {};
	for (const key of Object.keys(FIELD_TAGS) as (keyof XmlInvoiceFields)[]) {
		for (const tag of FIELD_TAGS[key]) {
			const value = values.get(tag);
			if (value) {
				fields[key] = value;
				break;
			}
		}
	}
	const fieldCount = Object.keys(fields).length;
	const invoice = Boolean(fields.invoiceNumber || fields.amount) &&
		fieldCount >= 2;
	return {
		invoice,
		fields,
		text: invoice
			? renderInvoice(fields)
			: normalizeExtractedText([...values.values()].join('\n')),
	};
}

function renderInvoice(fields: XmlInvoiceFields): string {
	const lines = ['## XML 发票'];
	if (fields.invoiceNumber) lines.push(`- 发票号：${fields.invoiceNumber}`);
	if (fields.issuer) lines.push(`- 开票方：${fields.issuer}`);
	if (fields.amount) lines.push(`- 金额：${fields.amount}`);
	if (fields.items) lines.push(`- 项目：${fields.items}`);
	if (fields.date) lines.push(`- 日期：${fields.date}`);
	return lines.join('\n');
}

function collectLeafValues(xml: string): Map<string, string> {
	const out = new Map<string, string>();
	const leaf =
		/<([^\s/>]+)(?:\s[^>]*)?>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))\s*<\/\1>/g;
	for (const match of xml.matchAll(leaf)) {
		const tag = normalizeTag(match[1]);
		const value = normalizeValue(match[2] ?? match[3] ?? '');
		if (tag && value && !out.has(tag)) out.set(tag, value);
	}
	return out;
}

function normalizeTag(raw: string): string {
	return String(raw ?? '')
		.split(':')
		.pop()!
		.toLowerCase()
		.replace(/[_\-\s]/g, '');
}

function normalizeValue(raw: string): string {
	return decodeXmlEntities(raw).replace(/\s+/g, ' ').trim();
}
