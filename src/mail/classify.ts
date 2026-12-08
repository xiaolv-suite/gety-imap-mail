import type { EmailMetadata, ParsedEmail } from './parse/types.ts';

export const CATEGORIES = [
	'bill',
	'invoice',
	'otp',
	'notification',
	'newsletter',
	'personal',
	'calendar',
	'marketing',
	'other',
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface Classification {
	category: Category;
	confidence: 'high' | 'low';
	score: number;
	candidates: { category: Category; score: number }[];
	reasons: string[];
}

const CATEGORY_LABELS: Record<Category, string> = {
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

/** 发件人域/名称里的银行、支付、信用卡机构。 */
const BILL_DOMAIN =
	/alipay|wechat|unionpay|bank|visa|mastercard|amex|citibank|chase|cmbchina|icbc|ccb\.com|abchina|boc\.cn|pingan|spdb|cebbank|citic|cmbc|paypal|stripe|credit\s*card|平安|招商|工商|建设银行|中国银行|交通银行|浦发|中信|民生|光大|兴业/i;
/** 发票/报销类发件人域。 */
const INVOICE_DOMAIN =
	/invoice|billing|fapiao|tax|rails\.com\.cn|12306|amap|feizhu|sinopec|didi|滴滴|高德|飞猪|石化|铁路/i;

const BILL_SUBJECT =
	/账单|对账单|电子账单|statement|billing statement|credit card statement/i;
const BILL_SUBJECT_HINT = /信用卡|credit\s*card/i;
const BILL_DETAIL =
	/本期应还|应还金额|本期账单|最低还款|本期最低|到期还款|还款日|账单周期|对账周期|statement period|total due|amount due|minimum payment|current balance|new balance/i;
const INVOICE_SUBJECT =
	/电子发票|发票通知|发票|报销凭证|开票|invoice|receipt|tax invoice/i;
const INVOICE_DETAIL =
	/电子发票|发票号码|发票号|发票代码|开票日期|开票金额|合计金额|价税合计|报销凭证|行程单|invoice\s*(?:#|no\.?|number)|tax invoice/i;
const INVOICE_ATTACHMENT = /发票|行程单|报销凭证|invoice|receipt/i;
const OTP_WORD =
	/验证码|校验码|动态码|安全码|verification code|security code|one-time code|one time code|\botp\b/i;
const OTP_CODE = /(?<!\d)\d{4,8}(?!\d)/;
const CALENDAR_SUBJECT =
	/邀请|会议|日程|邀您参加|calendar|invitation|meeting invite|rsvp/i;
const NOTICE_SUBJECT =
	/通知|提醒|预警|物流|发货|签收|预约成功|到期|异常|notification|alert|shipped|delivered|reminder|due/i;
const NEWSLETTER_SUBJECT =
	/周刊|简报|日报|订阅|精选|digest|weekly|newsletter|issue\s*#?\d+/i;
const MARKETING_SUBJECT =
	/促销|优惠|折扣|限时|领取|抽奖|特价|sale|promo|offer|coupon|deal|低至|黑五|black friday/i;
const UNSUBSCRIBE = /退订|取消订阅|unsubscribe|manage preferences/i;
const BULK_SENDER =
	/no-?reply|noreply|notice|notification|system|service|billing|invoice|support|mailer|news|promo|marketing|digest|info|auto|do-?not-?reply/i;
const BILL_AMOUNT =
	/(?:[¥￥$€£]\s?-?[\d,]+(?:\.\d{1,2})?|(?:金额|total|amount|应付|实付)[:：]?\s*[¥￥$€£]?\s?-?[\d,]+(?:\.\d{1,2})?)/i;
const DUE_DATE =
	/(?:到期|还款日|截止|due(?:\s*date)?|payment due)[:：\s]*\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/i;
const ORDER_ID =
	/(?:订单号|订单编号|order\s*(?:#|no\.?|number)|invoice\s*(?:#|no\.?)|交易号)[:：\s#]*[A-Z0-9-]{4,}/i;
const PROMO_SOFT = /低至|起价|优惠|促销|限时|折扣|退订|unsubscribe/i;
const CARD_LAST4 =
	/(?:\*{4}[ -]?){3}\s?(\d{4})|(?:尾号|ending(?:\s*in)?|last\s*4|后四位)[^0-9]{0,8}(\d{4})/i;

function textOf(parsed: ParsedEmail): string {
	return `${parsed.metadata.subject}\n${parsed.content}`;
}

function linkCount(text: string): number {
	return (text.match(/https?:\/\//gi) ?? []).length;
}

function hasIcs(metadata: EmailMetadata): boolean {
	return metadata.attachments.some((item) =>
		item.mime.toLowerCase() === 'text/calendar' ||
		/\.ics$/i.test(item.filename)
	);
}

function attachmentNames(metadata: EmailMetadata): string {
	return metadata.attachments.map((item) => item.filename).join('\n');
}

function invoiceScore(
	subject: string,
	text: string,
	metadata: EmailMetadata,
	from: string,
): number {
	let score = 0;
	if (INVOICE_SUBJECT.test(subject)) score += 70;
	if (INVOICE_DOMAIN.test(from)) score += 20;
	if (INVOICE_DETAIL.test(text)) score += 30;
	if (INVOICE_ATTACHMENT.test(attachmentNames(metadata))) score += 25;
	if (/发票号码|发票号|invoice\s*(?:#|no\.?)|开票金额/i.test(text)) {
		score += 15;
	}
	if (BILL_AMOUNT.test(text)) score += 10;
	return score;
}

function billScore(
	subject: string,
	text: string,
	metadata: EmailMetadata,
	from: string,
): number {
	let score = 0;
	// “账单优惠来了”这类营销主题不能仅凭“账单”二字拿到账单基础分。
	const promoSubject = MARKETING_SUBJECT.test(subject) &&
		!BILL_DETAIL.test(text);
	if (BILL_SUBJECT.test(subject) && !promoSubject) score += 65;
	if (BILL_SUBJECT_HINT.test(subject)) score += 15;
	if (BILL_DOMAIN.test(from)) score += 25;
	if (BILL_DETAIL.test(text)) score += 30;
	if (BILL_AMOUNT.test(text)) score += 15;
	if (DUE_DATE.test(text)) score += 15;
	if (ORDER_ID.test(text)) score += 10;
	if (CARD_LAST4.test(text)) score += 10;
	if (PROMO_SOFT.test(text) && !ORDER_ID.test(text)) score -= 30;
	if (
		metadata.attachments.some((item) =>
			/statement|账单|对账单/i.test(item.filename)
		)
	) {
		score += 10;
	}
	return score;
}

/**
 * 规则化邮件分类。无 AI / 无网络；最高分 ≥60 且领先第二名 ≥20 才应用专用模板，
 * 否则回退 other（confidence=low，保留候选分）。
 *
 * 账单（bill）与电子发票（invoice）是两条独立链路：信用卡/银行对账单进 bill，
 * 12306/高德/飞猪/中石化等发票与报销凭证进 invoice，避免“发票通知”被通知或
 * 个人模板抢走。
 */
export function classifyEmail(parsed: ParsedEmail): Classification {
	const metadata = parsed.metadata;
	const subject = metadata.subject ?? '';
	const text = textOf(parsed);
	const from = `${metadata.from?.address ?? ''} ${metadata.from?.name ?? ''}`;
	const links = linkCount(text);
	const scores: Record<Category, number> = {
		bill: 0,
		invoice: 0,
		otp: 0,
		notification: 0,
		newsletter: 0,
		personal: 0,
		calendar: 0,
		marketing: 0,
		other: 10,
	};
	const reasons: string[] = [];
	const add = (category: Category, points: number, reason: string) => {
		scores[category] += points;
		reasons.push(`${CATEGORY_LABELS[category]}+${points}:${reason}`);
	};

	const invoiceStrong = INVOICE_SUBJECT.test(subject) ||
		INVOICE_DETAIL.test(text) ||
		INVOICE_ATTACHMENT.test(attachmentNames(metadata));
	const billStrong = BILL_SUBJECT.test(subject) || BILL_DETAIL.test(text);
	// “校验码”在发票里也可能出现；发票/账单主题下不让 OTP 抢走。
	const otpBlocked = INVOICE_SUBJECT.test(subject) ||
		BILL_SUBJECT.test(subject);
	if (!otpBlocked && OTP_WORD.test(text) && OTP_CODE.test(text)) {
		add('otp', 70, '验证码关键词+4-8位数字');
		if (text.length < 800) add('otp', 15, '短文本');
	}

	const invoice = invoiceScore(subject, text, metadata, from);
	if (invoice > 0) add('invoice', invoice, '发票/报销凭证信号');
	const bill = billScore(subject, text, metadata, from);
	if (bill > 0) add('bill', bill, '账单/还款信号');

	if (hasIcs(metadata)) add('calendar', 70, 'ICS 附件');
	if (CALENDAR_SUBJECT.test(subject)) add('calendar', 50, '日程/邀请主题');
	if (
		/(?:时间|地点|组织者|参加者|time|location|organizer|attendees?)[:：]/i.test(
			text,
		)
	) {
		add('calendar', 15, '时间/地点/组织者字段');
	}

	if (NOTICE_SUBJECT.test(subject)) add('notification', 55, '通知主题');
	if (BULK_SENDER.test(from)) add('notification', 15, '系统/通知发件域');
	if (BILL_DOMAIN.test(from)) add('notification', 15, '银行/服务域');
	if (
		/(?:单号|tracking|预计|deadline|截止|到期)[:：]?\s*[A-Z0-9-]{4,}/i.test(
			text,
		)
	) {
		add('notification', 15, '单号/截止');
	}
	if (
		NOTICE_SUBJECT.test(subject) &&
		/\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/.test(text)
	) {
		add('notification', 15, '通知含明确日期');
	}
	if (UNSUBSCRIBE.test(text) && MARKETING_SUBJECT.test(subject)) {
		add('notification', -20, '营销退订语境');
	}

	if (NEWSLETTER_SUBJECT.test(subject)) add('newsletter', 50, '周刊/订阅主题');
	if (UNSUBSCRIBE.test(text)) add('newsletter', 25, '退订/取消订阅');
	if (/issue\s*#?\d+/i.test(text)) add('newsletter', 15, 'Issue 编号');
	if (links >= 8) add('newsletter', 15, '多链接');
	if (links >= 20) add('newsletter', 10, '大量链接');

	if (MARKETING_SUBJECT.test(subject)) add('marketing', 55, '促销主题');
	if (UNSUBSCRIBE.test(text)) add('marketing', 10, '退订入口');
	if (links >= 5) add('marketing', 10, 'CTA 链接');
	if (links >= 20) add('marketing', 10, '图片/商品列表');

	add('personal', 45, '默认个人/工作');
	if (metadata.to.length > 0) add('personal', 10, '直接收件人');
	if (!UNSUBSCRIBE.test(text)) add('personal', 10, '无退订头/文案');
	if (metadata.in_reply_to) add('personal', 25, '回复线程');
	if ((metadata.references ?? []).length > 0) add('personal', 5, 'References');
	// 系统/批量发件人不是私人往来；否则 30 封账单会被 personal 的 65 分拖入回退。
	if (BULK_SENDER.test(from)) add('personal', -30, '系统/批量发件人');
	if (
		/(?:系统邮件|邮件由系统|请勿回复|do not reply|此邮件由)/i.test(text)
	) {
		add('personal', -25, '系统邮件声明');
	}
	if (UNSUBSCRIBE.test(text)) add('personal', -25, '退订入口');
	if (invoiceStrong || billStrong) add('personal', -15, '账单/发票语境');

	const candidates = (Object.entries(scores) as [Category, number][])
		.filter(([category]) => category !== 'other')
		.map(([category, score]) => ({ category, score }))
		.sort((a, b) => b.score - a.score);
	// 验证码是最高优先级：只要关键词+4–8 位数字成立，不被“通知/银行”等其他信号抢走。
	if (scores.otp >= 60) {
		return {
			category: 'otp',
			confidence: 'high',
			score: scores.otp,
			candidates,
			reasons,
		};
	}
	const top = candidates[0];
	const second = candidates[1];
	const high = top.score >= 60 && (!second || top.score - second.score >= 20);
	const category: Category = high ? top.category : 'other';
	return {
		category,
		confidence: high ? 'high' : 'low',
		score: top.score,
		candidates,
		reasons,
	};
}
