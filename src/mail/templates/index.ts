import type { EmailMetadata, ParsedEmail } from '../parse/types.ts';
import {
	type Category,
	type Classification,
	classifyEmail,
} from '../classify.ts';
import {
	clamp,
	cleanMarkdown,
	firstParagraphs,
	formatDate,
	formatMoney,
	moneyValue,
	pickDateLike,
} from './clean.ts';
import { hideOtpDigits, redactSensitive, redactUrlSecrets } from './redact.ts';

export type EmailCategory = Category;

export interface RenderedEmail {
	title: string;
	content: string;
	metadata: EmailMetadata & {
		category: Category;
		category_confidence: Classification['confidence'];
	};
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}/;

function dateOf(parsed: ParsedEmail): string {
	const value = parsed.metadata.date ?? '';
	return DATE_ONLY.test(value) ? value.slice(0, 10) : '未知日期';
}

function domainOf(parsed: ParsedEmail): string {
	const address = parsed.metadata.from?.address ?? '';
	return (address.split('@')[1] ?? '').replace(/^mail\./i, '');
}

const DOMAIN_NAMES: Array<[RegExp, string]> = [
	[/rails\.com\.cn|12306/i, '中国铁路 12306'],
	[/amap\.com|ridesharing/i, '高德打车'],
	[/feizhu\.com/i, '飞猪旅行'],
	[/sinopec\.com/i, '中国石化'],
	[/cloudflare\.com/i, 'Cloudflare'],
	[/qiniu\.com/i, '七牛云'],
];

function domainDisplay(parsed: ParsedEmail): string {
	const domain = domainOf(parsed);
	for (const [pattern, name] of DOMAIN_NAMES) {
		if (pattern.test(domain)) return name;
	}
	return domain;
}

function sourceOf(parsed: ParsedEmail): string {
	const from = parsed.metadata.from;
	const name = (from?.name ?? '').trim();
	if (name && !name.includes('@')) {
		if (/^12306$/i.test(name)) return '中国铁路 12306';
		if (/高德/.test(name)) return '高德打车';
		if (/飞猪/.test(name)) return '飞猪旅行';
		if (/石化/.test(name)) return '中国石化';
		return name.slice(0, 60);
	}
	return (domainDisplay(parsed) || from?.address || '未知发件人').trim().slice(
		0,
		60,
	);
}

function field(label: string, value: string | undefined): string | null {
	return value && value.trim() ? `- ${label}：${value.trim()}` : null;
}

function compose(
	kind: string,
	source: string,
	fields: (string | null)[],
	body: string,
): string {
	const lines = [`> ${kind} · ${source}`, ...fields.filter(Boolean)];
	if (body) lines.push('', '## 摘要', body);
	return lines.join('\n').trim();
}

function moneyMatch(flags = 'i'): RegExp {
	return new RegExp(
		`(?:US\\$|HK\\$|[$¥￥€£])\\s?-?\\d[\\d,]*(?:\\.\\d{1,2})?|-?\\d[\\d,]*(?:\\.\\d{1,2})?\\s*(?:元|CNY|RMB)?`,
		flags,
	);
}

function pickLabeledMoney(
	text: string,
	labels: string,
): string | undefined {
	const pattern = new RegExp(
		`(?:${labels})[^0-9\\n]{0,28}?(${moneyMatch().source})`,
		'i',
	);
	const match = text.match(pattern);
	if (!match) return undefined;
	const value = match[1].trim();
	const hasMarker = /^(?:US\$|HK\$|[$¥￥€£])/.test(value) ||
		/(?:元|CNY|RMB)\s*$/i.test(value);
	const hasDecimal = /\.\d{1,2}\s*(?:元|CNY|RMB)?$/i.test(value);
	if (!hasMarker && !hasDecimal) return undefined;
	const digits = value.replace(/[^\d]/g, '');
	if (!hasMarker && digits.length > 7) return undefined;
	return formatMoney(value);
}

function pickAnyMoney(text: string): string | undefined {
	const values = [...text.matchAll(moneyMatch('gi'))]
		.map((match) => formatMoney(match[0]))
		.filter((value) => value && /^[¥$€£]|^(?:US\$|HK\$)|^-?¥/.test(value));
	if (values.length === 0) return undefined;
	const nonZero = values.filter((value) => moneyValue(value) !== 0);
	return nonZero.find((value) => value.startsWith('¥')) ??
		nonZero[0] ?? values[0];
}

function pickOrder(text: string): string | undefined {
	const match = text.match(
		/(?:订单号|订单编号|order\s*(?:#|no\.?|number)|invoice\s*(?:#|no\.?)|交易号)[:：\s#]*([A-Z0-9-]{4,})/i,
	);
	return match?.[1];
}

function pickCardLast4(text: string): string | undefined {
	const match = text.match(
		/(?:\*{4}[ -]?){3}\s?(\d{4})|(?:尾号|ending(?:\s*in)?|last\s*4|后四位)[^0-9]{0,8}(\d{4})|卡号[^\d]{0,8}(\d{4})(?!\d)/i,
	);
	return match?.[1] ?? match?.[2] ?? match?.[3];
}

function dateTimeOf(raw: string): string {
	const time = raw.match(/\d{1,2}[:：]\d{2}/)?.[0].replace('：', ':');
	const date = formatDate(raw);
	return time ? `${date} ${time}` : date;
}

function pickDueDate(text: string): string | undefined {
	const match = text.match(
		/(?:到期还款日|到期日|还款日|due\s*date|payment\s*due|due)[:：\s]*([^\n|]{4,48})/i,
	);
	if (!match) return undefined;
	const date = pickDateLike(match[1]);
	return date ? formatDate(date) : undefined;
}

function pickBillPeriod(
	text: string,
	fallbackDate: string,
): string | undefined {
	const yearMonth = text.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月/);
	if (yearMonth) {
		return `${yearMonth[1]}-${yearMonth[2].padStart(2, '0')}`;
	}
	const monthOnly = text.match(
		/(\d{1,2})\s*月[^\d\n]{0,8}?(?:对账单|账单|消费)/,
	);
	if (monthOnly) {
		return `${fallbackDate.slice(0, 4)}-${monthOnly[1].padStart(2, '0')}`;
	}
	const period = text.match(
		/(?:statement\s*period|billing\s*period)[:：]?\s*([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i,
	);
	if (period) {
		const date = formatDate(period[1]);
		if (/^\d{4}-\d{2}/.test(date)) return date.slice(0, 7);
	}
	return undefined;
}

function pickInvoiceNo(text: string): string | undefined {
	const patterns = [
		/(?:发票号码|发票号|发票代码)\s*[:：#]?\s*([A-Z0-9][A-Z0-9-]{7,24})/i,
		/(?:发票号码|发票号|发票代码)[^\d]{0,80}(\d{13,24})/,
		/(?:invoice\s*(?:#|no\.?|number))\s*[:：#]?\s*([A-Z0-9][A-Z0-9-]{3,24})/i,
	];
	for (const pattern of patterns) {
		const match = text.match(pattern);
		if (match?.[1]) return match[1];
	}
	return undefined;
}

function pickInvoiceIssuer(text: string, parsed: ParsedEmail): string {
	const match = text.match(
		/(?:开票方|销方名称|销售方名称|销售方|开票单位|seller)[:：]\s*([^\n|]{2,40})/i,
	);
	if (match?.[1]?.trim()) return clamp(match[1], 40);
	return sourceOf(parsed);
}

function pickInvoiceAmount(
	text: string,
	parsed: ParsedEmail,
): string | undefined {
	for (
		const labels of [
			'合计金额|价税合计|开票金额',
			'票价',
			'金额|amount|total',
		]
	) {
		const value = pickLabeledMoney(text, labels);
		if (value && moneyValue(value) !== 0) return value;
	}
	for (const item of parsed.metadata.attachments) {
		const match = item.filename.match(/(\d+(?:\.\d{1,2}))\s*元/);
		if (match) return formatMoney(`${match[1]}元`);
	}
	const any = pickAnyMoney(text);
	return any && moneyValue(any) !== 0 ? any : undefined;
}

function pickInvoiceDate(text: string): string | undefined {
	const labeled = text.match(
		/(?:开票日期|发票日期|issue\s*date|date\s*of\s*issue)[:：\s]*([^\n|]{4,48})/i,
	);
	if (labeled) {
		const date = pickDateLike(labeled[1]);
		if (date) return formatDate(date);
	}
	const ride = text.match(
		/乘车日期[\s\S]{0,120}?(\d{4}年\d{1,2}月\d{1,2}日)/,
	);
	if (ride) return formatDate(ride[1]);
	return undefined;
}

function pickInvoiceItem(
	text: string,
	parsed: ParsedEmail,
): string | undefined {
	const direct = text.match(
		/(?:发票项目|项目名称|项目|品名|服务名称)[:：]\s*([^\n|]{2,80})/,
	);
	if (direct?.[1] && !/^(?:开票|金额|发票号)/.test(direct[1].trim())) {
		return clamp(direct[1], 80);
	}

	const train = text.match(
		/\b([GDCZTK]\d{1,4})\s+([\u4e00-\u9fa5]{2,12}\s*[-—→]\s*[\u4e00-\u9fa5]{2,12})/i,
	);
	if (train) {
		const ride = text.match(
			/乘车日期[\s\S]{0,120}?(\d{4}年\d{1,2}月\d{1,2}日)/,
		);
		return `铁路旅客运输（${train[1]} ${train[2]}${
			ride ? `，${formatDate(ride[1])}` : ''
		}）`;
	}

	const attachment =
		parsed.metadata.attachments.find((item) =>
			/发票|行程单|报销凭证|invoice|receipt/i.test(item.filename)
		)?.filename ?? '';
	const provider = attachment.match(/【([^】]+)】/)?.[1];
	if (provider) {
		const parts = provider.split('-').map((part) => part.trim()).filter(
			Boolean,
		);
		const trips = provider.match(/(\d+)\s*个行程/)?.[1];
		const who = parts[0] || sourceOf(parsed);
		return `${sourceOf(parsed)}（${who}${trips ? `，${trips}个行程` : ''}）`;
	}
	if (/飞猪|报销/.test(`${parsed.metadata.subject}\n${attachment}`)) {
		return '差旅报销凭证';
	}
	if (/中国石化|sinopec/i.test(`${parsed.metadata.subject} ${attachment}`)) {
		return '数字化电子发票';
	}
	return undefined;
}

function attachmentSummary(parsed: ParsedEmail, max = 3): string | undefined {
	const names = parsed.metadata.attachments.slice(0, max).map((item) => {
		const size = item.size > 0 ? `（${Math.ceil(item.size / 1024)}KB）` : '';
		return `${clamp(item.filename, 60)}${size}`;
	});
	return names.length > 0 ? names.join('、') : undefined;
}

function headerLabels(parsed: ParsedEmail): string {
	return parsed.metadata.subject;
}

function billNarrative(
	amount: string | undefined,
	minimum: string | undefined,
	due: string | undefined,
): string {
	const parts: string[] = [];
	if (amount) parts.push(`本期应还 ${amount}`);
	if (minimum) parts.push(`最低还款 ${minimum}`);
	if (due) parts.push(`到期还款日 ${due}`);
	if (parts.length === 0) return '';
	let text = `${parts.join('；')}。`;
	if (minimum) {
		text += '请至少还足最低还款额，以免影响信用记录。';
	} else if (amount) {
		text += '请在到期还款日前完成还款。';
	}
	return text;
}

function renderBill(parsed: ParsedEmail): { title: string; content: string } {
	const raw = `${headerLabels(parsed)}\n${parsed.content}`;
	const text = redactSensitive(raw).text;
	const merchant = sourceOf(parsed);
	const amount = pickLabeledMoney(
		text,
		'本期应还(?:金额)?|应还金额|本期账单金额|total\\s*due|amount\\s*due|current\\s*balance|new\\s*balance',
	) ?? pickAnyMoney(text);
	const due = pickDueDate(text);
	const minimum = pickLabeledMoney(
		text,
		'最低还款(?:额)?|本期最低应还(?:金额)?|minimum\\s*payment|min\\s*payment',
	);
	const period = pickBillPeriod(text, dateOf(parsed));
	const order = pickOrder(text);
	const card = pickCardLast4(text);
	const displayAmount = amount && moneyValue(amount) !== 0 ? amount : undefined;
	const fields = [
		field('商户/来源', merchant),
		field('账单周期', period),
		field('本期应还', displayAmount),
		field('最低还款', minimum),
		field('到期还款日', due),
		field('订单号', order),
		field('卡号', card ? `**** **** **** ${card}` : undefined),
	];
	const filled = fields.filter(Boolean).length;
	const details = filled >= 2
		? billNarrative(displayAmount, minimum, due)
		: cleanMarkdown(text, {
			maxChars: 600,
			tables: 'flatten',
			dropGreetings: true,
			dropUnsubscribe: true,
			linkMode: 'domain',
			subjectEcho: merchant,
		});
	const title = ['账单', merchant, displayAmount, dateOf(parsed)]
		.filter(Boolean)
		.join(' · ')
		.slice(0, 120);
	return {
		title,
		content: compose('账单', merchant, fields, details),
	};
}

function renderInvoice(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const raw = `${headerLabels(parsed)}\n${parsed.content}`;
	const text = redactSensitive(raw).text;
	const issuer = pickInvoiceIssuer(text, parsed);
	const invoiceNo = pickInvoiceNo(text);
	const amount = pickInvoiceAmount(text, parsed);
	const date = pickInvoiceDate(text);
	const item = pickInvoiceItem(text, parsed);
	const attachments = attachmentSummary(parsed);
	const fields = [
		field('发票号', invoiceNo),
		field('开票方', issuer),
		field('金额', amount),
		field('项目', item),
		field('日期', date),
		field('附件', attachments),
	];
	const filled = fields.filter(Boolean).length;
	const details = filled >= 2
		? '电子发票已开具，可在原邮件中查看或下载附件。'
		: cleanMarkdown(text, {
			maxChars: 500,
			tables: 'drop',
			dropGreetings: true,
			dropUnsubscribe: true,
			linkMode: 'domain',
			subjectEcho: parsed.metadata.subject,
		});
	const title = ['发票', issuer, amount, date ?? dateOf(parsed)]
		.filter(Boolean)
		.join(' · ')
		.slice(0, 120);
	return {
		title,
		content: compose('电子发票', issuer, fields, details),
	};
}

function renderOtp(parsed: ParsedEmail): { title: string; content: string } {
	const source = sourceOf(parsed);
	const text = hideOtpDigits(`${parsed.metadata.subject}\n${parsed.content}`);
	const purpose = /支付|payment|pay/i.test(text)
		? '支付'
		: /注册|sign\s*up|register/i.test(text)
		? '注册'
		: /重置|reset/i.test(text)
		? '重置密码'
		: '登录/身份验证';
	const validity = text.match(
		/(\d{1,3})\s*(分钟|秒|小时|minutes?|mins?|seconds?)/i,
	);
	const fields = [
		field('用途', purpose),
		field('有效期', validity ? `${validity[1]} ${validity[2]}` : undefined),
		'原文提示：验证码已隐藏，请在原邮件中查看',
	];
	return {
		title: `验证码 · ${source} · ${dateOf(parsed)}`.slice(0, 120),
		content: compose('验证码邮件', source, fields, clamp(text, 300)),
	};
}

function renderNotification(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const raw = `${headerLabels(parsed)}\n${parsed.content}`;
	const text = redactSensitive(raw).text;
	const source = sourceOf(parsed);
	const action = clamp(
		redactSensitive(parsed.metadata.subject).text || '通知',
		60,
	);
	const deadline = pickDateLike(text);
	const tracking = text.match(
		/(?:单号|tracking(?:\s*(?:#|no\.?))?)[:：\s]*([A-Z0-9-]{4,})/i,
	)?.[1];
	const ip = text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/)?.[0];
	const needs = /无需|不需要|no action|no further action/i.test(text)
		? '无需操作'
		: /请|please|需要|完成|处理|验证|确认|更新|支付/i.test(text)
		? '按邮件提示处理'
		: undefined;
	const fields = [
		field('来源', source),
		field('事项', action),
		field('需要做什么', needs),
		field('截止/时间', deadline ? dateTimeOf(deadline) : undefined),
		field('单号/对象', tracking ?? (ip ? `IP ${ip}` : undefined)),
	];
	const summary = cleanMarkdown(text, {
		maxChars: 400,
		tables: 'flatten',
		dropGreetings: true,
		dropUnsubscribe: true,
		linkMode: 'domain',
		subjectEcho: action,
	});
	return {
		title: `通知 · ${source} · ${action} · ${dateOf(parsed)}`.slice(0, 120),
		content: compose('通知', source, fields, summary),
	};
}

function linkList(text: string, max = 3): string[] {
	const urls = [...text.matchAll(/https?:\/\/[^\s)<>\]]+/gi)].map((match) =>
		match[0].replace(/[.,;，。；]+$/, '')
	);
	const cleaned: string[] = [];
	for (const raw of urls) {
		try {
			const url = new URL(redactUrlSecrets(raw).text);
			for (const key of [...url.searchParams.keys()]) {
				if (/^(utm_|fbclid|gclid|mc_eid|ref|source)/i.test(key)) {
					url.searchParams.delete(key);
				}
			}
			const value = url.toString();
			if (
				!cleaned.includes(value) && !/\.(png|jpe?g|gif|webp)(\?|$)/i.test(value)
			) {
				cleaned.push(value);
			}
		} catch {
			// 无法解析的链接不进入正文。
		}
		if (cleaned.length >= max) break;
	}
	return cleaned;
}

function renderNewsletter(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const raw = `${headerLabels(parsed)}\n${parsed.content}`;
	const text = redactSensitive(raw).text;
	const source = sourceOf(parsed);
	const safeSubject = redactSensitive(parsed.metadata.subject).text;
	const issue = text.match(/issue\s*#?\s*(\d+)/i)?.[1];
	const links = linkList(text, 3);
	const fields = [
		field('本期', issue ? `Issue #${issue}` : undefined),
		field('主题', clamp(safeSubject, 80)),
	];
	const summary = firstParagraphs(text, 2, 200);
	const linkLines = links.length
		? ['## 链接', ...links.map((url) => `- ${url}`)]
		: [];
	return {
		title: `订阅 · ${clamp(safeSubject || source, 70)} · ${dateOf(parsed)}`
			.slice(0, 120),
		content: [
			compose('Newsletter', source, fields, summary),
			...linkLines,
		]
			.filter(Boolean)
			.join('\n\n'),
	};
}

function renderMarketing(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const raw = `${headerLabels(parsed)}\n${parsed.content}`;
	const text = redactSensitive(raw).text;
	const brand = sourceOf(parsed) || domainDisplay(parsed);
	const links = linkList(text, 1);
	const safeSubject = redactSensitive(parsed.metadata.subject).text;
	const fields = [
		field('优惠/主题', clamp(safeSubject, 80)),
		field('有效期', pickDateLike(text)),
		field('主链接', links[0]),
	];
	const summary = cleanMarkdown(text, {
		maxChars: 300,
		tables: 'flatten',
		dropGreetings: true,
		dropUnsubscribe: true,
		subjectEcho: safeSubject,
	});
	return {
		title: `推广 · ${brand} · ${dateOf(parsed)}`.slice(0, 120),
		content: compose('营销邮件', brand, fields, summary),
	};
}

function renderCalendar(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const raw = `${headerLabels(parsed)}\n${parsed.content}`;
	const text = redactSensitive(raw).text;
	const source = sourceOf(parsed);
	const start = text.match(
		/(\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:\s*(\d{1,2}[:：]\d{2}))?/,
	);
	const location = text.match(/地点|location[:：]\s*([^\n]{1,80})/i)?.[1];
	const organizer = text.match(/组织者|organizer[:：]\s*([^\n]{1,60})/i)?.[1];
	const fields = [
		field(
			'时间',
			start
				? `${start[1].replace(/\//g, '-')}${start[2] ? ` ${start[2]}` : ''}`
				: undefined,
		),
		field('地点', location),
		field('组织者', organizer),
		field(
			'附件',
			parsed.metadata.attachments.map((item) => item.filename).join('、'),
		),
	];
	const summary = cleanMarkdown(text, {
		maxChars: 400,
		tables: 'flatten',
		dropGreetings: true,
		dropUnsubscribe: true,
		subjectEcho: parsed.metadata.subject,
	});
	return {
		title: `日程 · ${
			clamp(redactSensitive(parsed.metadata.subject).text || source, 60)
		} · ${start?.[1] ?? dateOf(parsed)}`.slice(0, 120),
		content: compose('日程邀请', source, fields, summary),
	};
}

function renderPersonal(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const source = sourceOf(parsed);
	const text = cleanMarkdown(redactSensitive(parsed.content).text, {
		maxChars: 800,
		tables: 'flatten',
		dropUnsubscribe: true,
	});
	const fields = [
		field('发件人', source),
		field(
			'收件人',
			parsed.metadata.to.map((item) => item.name || item.address).join('、'),
		),
		field('时间', dateOf(parsed)),
		field('线程', parsed.metadata.in_reply_to ? '回复' : undefined),
	];
	return {
		title: parsed.title.slice(0, 120),
		content: [...fields.filter(Boolean), '', '## 摘要', text]
			.join('\n')
			.trim(),
	};
}

function renderGeneric(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const source = sourceOf(parsed);
	const text = cleanMarkdown(redactSensitive(parsed.content).text, {
		maxChars: 600,
		tables: 'flatten',
		dropGreetings: true,
		dropUnsubscribe: true,
		linkMode: 'domain',
	});
	const fields = [
		field('发件人', source),
		field(
			'主题',
			redactSensitive(parsed.metadata.subject).text || '(无主题)',
		),
		field(
			'附件',
			parsed.metadata.attachments.length
				? parsed.metadata.attachments.map((item) => item.filename).join('、')
				: undefined,
		),
	];
	return {
		title: parsed.title.slice(0, 120),
		content: compose('邮件', source, fields, text),
	};
}

interface StructuredFields {
	merchant?: string;
	amount?: string;
	currency?: string;
	order_id?: string;
	tracking_no?: string;
	due_date?: string;
	invoice_no?: string;
}

/** 金额只保留数字/小数点/负号；币种单独存。 */
function numericAmount(value: string | undefined): string | undefined {
	if (!value) return undefined;
	const digits = value.replace(/[^\d.-]/g, '');
	return /\d/.test(digits) ? digits : undefined;
}

function currencyOf(value: string | undefined): string | undefined {
	if (!value) return undefined;
	if (/^HK\$/i.test(value)) return 'HKD';
	if (/^US\$/i.test(value)) return 'USD';
	if (/^[¥￥]/.test(value) || /(?:CNY|RMB|元)\s*$/i.test(value)) {
		return 'CNY';
	}
	if (/^€/.test(value)) return 'EUR';
	if (/^£/.test(value)) return 'GBP';
	if (/^\$/.test(value)) return 'USD';
	return undefined;
}

function pickStructuredAmount(
	text: string,
	parsed: ParsedEmail,
	category: Category,
): string | undefined {
	let value: string | undefined;
	if (category === 'invoice') {
		value = pickInvoiceAmount(text, parsed);
	} else if (category === 'bill') {
		value = pickLabeledMoney(
			text,
			'本期应还(?:金额)?|应还金额|本期账单金额|total\\s*due|amount\\s*due|current\\s*balance|new\\s*balance',
		) ?? pickAnyMoney(text);
	} else {
		value = pickLabeledMoney(
			text,
			'订单金额|实付金额|支付金额|付款金额|续费金额|订阅金额|票价|金额|total|amount',
		);
	}
	return value && moneyValue(value) !== 0 ? value : undefined;
}

function pickStructuredOrderNo(text: string): string | undefined {
	return text.match(
		/(?:订单号|订单编号|交易号|order\s*(?:#|no\.?|number))[:：\s#]*([A-Z0-9-]{4,})/i,
	)?.[1];
}

function pickStructuredTrackingNo(
	text: string,
	category: Category,
): string | undefined {
	const specific = text.match(
		/(?:快递单号|运单号|物流单号|包裹单号|tracking\s*(?:#|no\.?|number))[:：\s]*([A-Z0-9][A-Z0-9-]{5,})/i,
	);
	if (specific?.[1]) return specific[1];
	// 只有通知类允许裸「单号」，避免把账单号/工单号误当快递单号。
	if (category !== 'notification' && category !== 'other') return undefined;
	const generic = text.match(/单号[:：\s]*([A-Z0-9][A-Z0-9-]{5,})/i);
	if (!generic?.[1]) return undefined;
	const index = generic.index ?? 0;
	const prefix = text.slice(Math.max(0, index - 1), index);
	if (prefix === '订' || prefix === '账' || prefix === '工') {
		return undefined;
	}
	return generic[1];
}

function pickStructuredDueDate(text: string): string | undefined {
	const due = pickDueDate(text);
	if (due) return due;
	const renewal = text.match(
		/(?:下次续费日|续费日期|下次扣费日|renewal\s*date|next\s*billing\s*date)[:：\s]*([^\n|]{4,48})/i,
	);
	if (!renewal) return undefined;
	const date = pickDateLike(renewal[1]);
	return date ? formatDate(date) : undefined;
}

/** 从模板同源的抽取规则落扁平 metadata；抽不到不写空键。 */
function extractStructuredFields(
	parsed: ParsedEmail,
	category: Category,
): StructuredFields {
	const text = redactSensitive(
		`${parsed.metadata.subject}\n${parsed.content}`,
	).text;
	const out: StructuredFields = {};
	const merchant = category === 'invoice'
		? pickInvoiceIssuer(text, parsed)
		: sourceOf(parsed);
	if (merchant && merchant !== '未知发件人') {
		out.merchant = clamp(merchant, 60);
	}
	const amount = pickStructuredAmount(text, parsed, category);
	const amountDigits = numericAmount(amount);
	if (amountDigits) {
		out.amount = amountDigits;
		const currency = currencyOf(amount);
		if (currency) out.currency = currency;
	}
	const orderID = pickStructuredOrderNo(text);
	if (orderID) out.order_id = orderID;
	const trackingNo = pickStructuredTrackingNo(text, category);
	if (trackingNo) out.tracking_no = trackingNo;
	const dueDate = pickStructuredDueDate(text);
	if (dueDate) out.due_date = dueDate;
	const invoiceNo = pickInvoiceNo(text);
	if (invoiceNo) out.invoice_no = invoiceNo;
	return out;
}

const RENDERERS: Record<
	Category,
	(parsed: ParsedEmail) => { title: string; content: string }
> = {
	bill: renderBill,
	invoice: renderInvoice,
	otp: renderOtp,
	notification: renderNotification,
	newsletter: renderNewsletter,
	personal: renderPersonal,
	calendar: renderCalendar,
	marketing: renderMarketing,
	other: renderGeneric,
};

/** 按类别渲染标题/正文；不改变 parseEmail 的事实与 metadata。 */
export function renderTemplate(
	category: Category,
	parsed: ParsedEmail,
): { title: string; content: string } {
	return (RENDERERS[category] ?? renderGeneric)(parsed);
}

/** metadata 里也不保留验证码/卡号等敏感值；OTP 统一为「验证码邮件」。 */
export function sanitizeEmailSubject(
	subject: string,
	category: EmailCategory,
): string {
	if (category === 'otp') return '验证码邮件';
	return redactSensitive(subject).text.trim();
}

/** 标题同样进入索引：OTP 额外隐藏数字，其他类别走通用敏感脱敏。 */
export function sanitizeEmailTitle(
	title: string,
	category: EmailCategory,
): string {
	// OTP 标题只做验证码数字隐藏，不走 OTP_CONTEXT，避免把日期年份当验证码。
	const safe = category === 'otp'
		? hideOtpDigits(title)
		: redactSensitive(title).text;
	return safe.trim().slice(0, 120);
}

/** 核心入口：分类 + 渲染 + 标题/元数据脱敏 + category/confidence。 */
export function renderEmail(parsed: ParsedEmail): RenderedEmail {
	const classification = classifyEmail(parsed);
	const rendered = renderTemplate(classification.category, parsed);
	const contentWithImages = classification.category === 'personal' ||
			classification.category === 'other'
		? rendered.content
		: rendered.content.replace(/\[图片(?::[^\]]*)?\]/g, '');
	const lowHint = categoryHintFor(classification);
	const structured = extractStructuredFields(parsed, classification.category);
	const threadSubject = parsed.metadata.thread_subject === undefined
		? undefined
		: classification.category === 'otp'
		? '验证码邮件'
		: redactSensitive(parsed.metadata.thread_subject).text.trim();
	return {
		...rendered,
		title: sanitizeEmailTitle(rendered.title, classification.category),
		content: lowHint ? `${lowHint}\n\n${contentWithImages}` : contentWithImages,
		metadata: {
			...parsed.metadata,
			subject: sanitizeEmailSubject(
				parsed.metadata.subject,
				classification.category,
			),
			...(threadSubject !== undefined ? { thread_subject: threadSubject } : {}),
			category: classification.category,
			...structured,
			category_confidence: classification.confidence,
			...(classification.confidence === 'low'
				? {
					category_score: classification.score,
					category_candidates: classification.candidates
						.slice(0, 3)
						.map((item) => `${item.category}:${item.score}`)
						.join(','),
				}
				: {}),
		},
	};
}

const CATEGORY_NAMES: Record<string, string> = {
	bill: '账单',
	invoice: '发票',
	otp: '验证码',
	notification: '通知',
	newsletter: '订阅',
	personal: '个人',
	calendar: '日程',
	marketing: '营销',
	other: '其他',
};

/** 只有低置信且最终归类为 other 时才在正文提示候选。 */
export function categoryHintFor(classification: Classification): string {
	return classification.confidence === 'low' &&
			classification.category === 'other'
		? renderCategoryHint(classification)
		: '';
}

function renderCategoryHint(classification: Classification): string {
	const candidates = classification.candidates
		.filter((item) => item.score > 0)
		.slice(0, 3)
		.map((item) =>
			`${CATEGORY_NAMES[item.category] ?? item.category} ${item.score}`
		)
		.join(' / ');
	return candidates ? `> 分类：其他（可能是：${candidates}）` : '> 分类：其他';
}
