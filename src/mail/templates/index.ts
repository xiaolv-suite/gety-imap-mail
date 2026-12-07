import type { EmailMetadata, ParsedEmail } from '../parse/types.ts';
import {
	type Category,
	type Classification,
	classifyEmail,
} from '../classify.ts';
import { hideOtpDigits, redactSensitive } from './redact.ts';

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

function sourceOf(parsed: ParsedEmail): string {
	const from = parsed.metadata.from;
	return (
		(from?.name || from?.address || '未知发件人').trim().slice(0, 60) ||
		'未知发件人'
	);
}

function domainOf(parsed: ParsedEmail): string {
	const address = parsed.metadata.from?.address ?? '';
	const domain = address.split('@')[1] ?? '';
	return domain.replace(/^mail\./i, '');
}

function clamp(text: string, max: number): string {
	const value = String(text ?? '').replace(/\s+/g, ' ').trim();
	return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
}

function summary(text: string, max: number): string {
	const redacted = redactSensitive(text).text.trim();
	if (!redacted) return '';
	const clipped = redacted.slice(0, max).trimEnd();
	return clipped + (redacted.length > max ? '…' : '');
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

function pickAmount(text: string): string | undefined {
	const match = text.match(
		/(?:[¥￥$€£]\s?[\d,]+(?:\.\d{1,2})?|(?:金额|total|amount|应付|实付)[:：]?\s*[¥￥$€£]?\s?[\d,]+(?:\.\d{1,2})?)/i,
	);
	return match?.[0]
		.replace(/^(?:金额|total|amount|应付|实付)[:：]?\s*/i, '')
		.trim();
}

function pickOrder(text: string): string | undefined {
	const match = text.match(
		/(?:订单号|订单编号|order\s*(?:#|no\.?|number)|invoice\s*(?:#|no\.?)|交易号)[:：\s#]*([A-Z0-9-]{4,})/i,
	);
	return match?.[1];
}

function pickDue(text: string): string | undefined {
	const match = text.match(
		/(?:到期|还款日|截止|due(?:\s*date)?)[:：\s]*(\d{4}[-/年]\d{1,2}[-/月]\d{1,2})/i,
	);
	return match?.[1]?.replace(/年|月/g, '-').replace(/日/g, '');
}

function pickCardLast4(text: string): string | undefined {
	const match = text.match(
		/(?:\*{4}[ -]?){3}\s?(\d{4})|(?:尾号|ending(?:\s*in)?|last\s*4)[^0-9]{0,8}(\d{4})/i,
	);
	return match?.[1] ?? match?.[2];
}

function pickDateLike(text: string): string | undefined {
	const match = text.match(
		/(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}(?:\s*\d{1,2}[:：]\d{2})?)/,
	);
	return match?.[1];
}

function linkList(text: string, max = 5): string[] {
	const urls = [...text.matchAll(/https?:\/\/[^\s)<>\]]+/gi)].map((m) =>
		m[0].replace(/[.,;，。；]+$/, '')
	);
	const cleaned: string[] = [];
	for (const raw of urls) {
		try {
			const url = new URL(raw);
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
			// 保留无法解析的原始链接没有意义，跳过。
		}
		if (cleaned.length >= max) break;
	}
	return cleaned;
}

function renderBill(parsed: ParsedEmail): { title: string; content: string } {
	const text = `${parsed.metadata.subject}\n${parsed.content}`;
	const merchant = sourceOf(parsed);
	const amount = pickAmount(text);
	const order = pickOrder(text);
	const due = pickDue(text);
	const card = pickCardLast4(text);
	const title = ['账单', merchant, amount, dateOf(parsed)]
		.filter(Boolean)
		.join(' · ')
		.slice(0, 120);
	const fields = [
		field('商户/来源', merchant),
		field('金额', amount),
		field('订单号', order),
		field('到期/还款日', due),
		field('卡号', card ? `**** **** **** ${card}` : undefined),
	];
	return {
		title,
		content: compose('账单/收据', merchant, fields, summary(text, 500)),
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
		content: compose('验证码邮件', source, fields, summary(text, 300)),
	};
}

function renderNotification(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const text = redactSensitive(
		`${parsed.metadata.subject}\n${parsed.content}`,
	).text;
	const source = sourceOf(parsed);
	const action = clamp(
		redactSensitive(parsed.metadata.subject).text || '通知',
		60,
	);
	const deadline = pickDateLike(text);
	const tracking = text.match(
		/(?:单号|tracking(?:\s*(?:#|no\.?))?)[:：\s]*([A-Z0-9-]{4,})/i,
	)?.[1];
	const fields = [
		field('事项', action),
		field(
			'需要做什么',
			/无需|不需要|no action/i.test(text) ? '无需操作' : undefined,
		),
		field('截止/时间', deadline),
		field('单号/对象', tracking),
	];
	return {
		title: `通知 · ${source} · ${action} · ${dateOf(parsed)}`.slice(0, 120),
		content: compose('通知', source, fields, summary(text, 500)),
	};
}

function digestText(text: string): string {
	return text
		.split('\n')
		.filter((line) =>
			!/退订|取消订阅|unsubscribe|manage preferences/i.test(line) &&
			!/https?:\/\//i.test(line)
		)
		.join('\n');
}

function renderNewsletter(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const text = redactSensitive(
		`${parsed.metadata.subject}\n${parsed.content}`,
	).text;
	const source = sourceOf(parsed);
	const safeSubject = redactSensitive(parsed.metadata.subject).text;
	const issue = text.match(/issue\s*#?\s*(\d+)/i)?.[1];
	const links = linkList(text, 5);
	const fields = [
		field('本期', issue ? `Issue #${issue}` : safeSubject),
		field('主题', clamp(safeSubject, 80)),
	];
	const linkLines = links.length
		? ['## 链接', ...links.map((url) => `- ${url}`)]
		: [];
	return {
		title: `订阅 · ${clamp(safeSubject || source, 70)} · ${dateOf(parsed)}`
			.slice(0, 120),
		content: [
			compose('Newsletter', source, fields, summary(digestText(text), 500)),
			...linkLines,
		]
			.filter(Boolean)
			.join('\n\n'),
	};
}

function renderMarketing(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const text = redactSensitive(
		`${parsed.metadata.subject}\n${parsed.content}`,
	).text;
	const brand = sourceOf(parsed) || domainOf(parsed);
	const links = linkList(text, 1);
	const fields = [
		field(
			'优惠/主题',
			clamp(redactSensitive(parsed.metadata.subject).text, 80),
		),
		field('有效期', pickDateLike(text)),
		field('主链接', links[0]),
	];
	return {
		title: `推广 · ${brand} · ${dateOf(parsed)}`.slice(0, 120),
		content: compose('营销邮件', brand, fields, summary(text, 200)),
	};
}

function renderCalendar(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const text = redactSensitive(
		`${parsed.metadata.subject}\n${parsed.content}`,
	).text;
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
			parsed.metadata.attachments.map((a) => a.filename).join('、'),
		),
	];
	return {
		title: `日程 · ${
			clamp(redactSensitive(parsed.metadata.subject).text || source, 60)
		} · ${start?.[1] ?? dateOf(parsed)}`.slice(0, 120),
		content: compose('日程邀请', source, fields, summary(text, 400)),
	};
}

function renderPersonal(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const source = sourceOf(parsed);
	const text = redactSensitive(parsed.content).text;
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
		content: compose('往来', source, fields, summary(text, 800)),
	};
}

function renderGeneric(
	parsed: ParsedEmail,
): { title: string; content: string } {
	const source = sourceOf(parsed);
	const text = redactSensitive(parsed.content).text;
	const fields = [
		field('发件人', source),
		field(
			'主题',
			redactSensitive(parsed.metadata.subject).text || '(无主题)',
		),
		field(
			'附件',
			parsed.metadata.attachments.length
				? parsed.metadata.attachments.map((a) => a.filename).join('、')
				: undefined,
		),
	];
	return {
		title: parsed.title.slice(0, 120),
		content: compose('邮件', source, fields, summary(text, 600)),
	};
}

const RENDERERS: Record<
	Category,
	(parsed: ParsedEmail) => { title: string; content: string }
> = {
	bill: renderBill,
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
	return {
		...rendered,
		title: sanitizeEmailTitle(rendered.title, classification.category),
		metadata: {
			...parsed.metadata,
			subject: sanitizeEmailSubject(
				parsed.metadata.subject,
				classification.category,
			),
			category: classification.category,
			category_confidence: classification.confidence,
		},
	};
}
