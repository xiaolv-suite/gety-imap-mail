import type { EmailMetadata, ParsedEmail } from './parse/types.ts';

export const CATEGORIES = [
	'bill',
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
	otp: '验证码',
	notification: '通知',
	newsletter: '订阅',
	personal: '个人',
	calendar: '日程',
	marketing: '营销',
	other: '其他',
};

const BILL_SUBJECT =
	/账单|发票|收据|对账单|扣款|支付成功|付款成功|invoice|receipt|billing|payment|order confirmation|your order/i;
const BILL_DOMAIN =
	/alipay|wechat|unionpay|bank|visa|mastercard|amazon|taobao|tmall|jd\.com|stripe|paypal/i;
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
	/促销|优惠|折扣|限时|领取|抽奖|特价|sale|promo|offer|coupon|deal|低至/i;
const UNSUBSCRIBE = /退订|取消订阅|unsubscribe|manage preferences/i;
const BILL_AMOUNT =
	/(?:[¥￥$€£]\s?[\d,]+(?:\.\d{1,2})?|(?:金额|total|amount|应付|实付)[:：]?\s*[¥￥$€£]?\s?[\d,]+(?:\.\d{1,2})?)/i;
const ORDER_ID =
	/(?:订单号|订单编号|order\s*(?:#|no\.?|number)|invoice\s*(?:#|no\.?)|交易号)[:：\s#]*[A-Z0-9-]{4,}/i;
const DUE_DATE =
	/(?:到期|还款日|截止|due(?:\s*date)?|payment due)[:：\s]*\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/i;
const PROMO_SOFT = /低至|起价|优惠|促销|限时|折扣|退订|unsubscribe/i;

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

/**
 * 规则化邮件分类。无 AI / 无网络；最高分 ≥60 且领先第二名 ≥20 才应用专用模板，
 * 否则回退 other（confidence=low，保留候选分）。
 */
export function classifyEmail(parsed: ParsedEmail): Classification {
	const metadata = parsed.metadata;
	const subject = metadata.subject ?? '';
	const text = textOf(parsed);
	const from = `${metadata.from?.address ?? ''} ${metadata.from?.name ?? ''}`;
	const links = linkCount(text);
	const scores: Record<Category, number> = {
		bill: 0,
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

	if (OTP_WORD.test(text) && OTP_CODE.test(text)) {
		add('otp', 70, '验证码关键词+4-8位数字');
		if (text.length < 800) add('otp', 15, '短文本');
	}
	if (BILL_SUBJECT.test(subject)) add('bill', 60, '账单主题');
	if (BILL_DOMAIN.test(from)) add('bill', 25, '支付/银行/电商域');
	if (BILL_AMOUNT.test(text)) add('bill', 15, '金额');
	if (ORDER_ID.test(text)) add('bill', 15, '订单号');
	if (DUE_DATE.test(text)) add('bill', 15, '到期/还款日');
	if (PROMO_SOFT.test(text) && !ORDER_ID.test(text)) {
		add('bill', -30, '促销语境且无订单号');
	}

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
	if (/no-?reply|notice|system|service/i.test(from)) {
		add('notification', 15, '系统/通知发件域');
	}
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
	if (metadata.in_reply_to) add('personal', 20, '回复线程');
	if ((metadata.references ?? []).length > 0) add('personal', 5, 'References');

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
