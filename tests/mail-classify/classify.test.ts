import { assertEquals, assertMatch, assertNotMatch } from 'jsr:@std/assert@1';
import type {
	AttachmentMeta,
	EmailAddress,
	ParsedEmail,
} from '../../src/mail/parse/types.ts';
import { classifyEmail } from '../../src/mail/classify.ts';
import { renderEmail } from '../../src/mail/templates/index.ts';
import { redactSensitive } from '../../src/mail/templates/redact.ts';

interface FixtureInput {
	subject: string;
	from?: EmailAddress;
	content: string;
	to?: EmailAddress[];
	attachments?: AttachmentMeta[];
	inReplyTo?: string;
}

function parsed(input: FixtureInput): ParsedEmail {
	const from = input.from ?? {
		name: '测试发件人',
		address: 'sender@example.com',
	};
	const date = '2026-12-07T10:00:00.000Z';
	return {
		title: `${input.subject || '(无主题)'} · ${
			from.name || from.address
		} · 2026-12-07`,
		content: input.content,
		metadata: {
			message_id: '<fixture@example.com>',
			...(input.inReplyTo ? { in_reply_to: input.inReplyTo } : {}),
			references: [],
			from,
			to: input.to ?? [],
			cc: [],
			subject: input.subject,
			date,
			folder: 'INBOX',
			uid: 1,
			has_quoted: false,
			signature_stripped: false,
			original_length: input.content.length,
			attachments: input.attachments ?? [],
			truncated: false,
			warnings: [],
		},
	};
}

const moneyCard = parsed({
	subject: '招商银行信用卡账单',
	from: { name: '招商银行', address: 'credit@cmbchina.com' },
	content:
		'本期应还金额：¥1,286.40\n到期还款日：2026-12-25\n卡号：6225 8812 3456 7890\n订单号：CMB20261207001',
});
const invoice = parsed({
	subject: 'Your invoice from Acme',
	from: { name: 'Acme Billing', address: 'billing@acme.example' },
	content: 'Invoice # INV-2026-001\nTotal: $249.00\nDue date: 2026-12-31',
});
const otpCN = parsed({
	subject: '登录验证码',
	from: { name: '某银行', address: 'notice@bank.example' },
	content: '您的验证码是 482913，5 分钟内有效。请勿告诉他人。',
});
const otpEN = parsed({
	subject: 'Your verification code',
	from: { name: 'Acme Bank', address: 'no-reply@acme.example' },
	content: 'Your code is 391204. It expires in 10 minutes.',
});
const logistics = parsed({
	subject: '您的包裹已发货',
	from: { name: '顺丰速运', address: 'no-reply@sf-express.example' },
	content: '运单号：SF1234567890\n预计 2026-12-09 送达，请保持电话畅通。',
});
const bankReminder = parsed({
	subject: '信用卡还款提醒',
	from: { name: '招商银行', address: 'notice@cmbchina.com' },
	content: '请在 2026-12-25 前完成还款，避免逾期产生利息。',
});
const newsletterCN = parsed({
	subject: '每周简报 Issue #12',
	from: { name: '行业观察', address: 'digest@news.example' },
	content:
		'本期要点：一、市场回顾；二、政策变化；三、下周日程。\n退订 取消订阅\nhttps://news.example/a\nhttps://news.example/b\nhttps://news.example/c\nhttps://news.example/d\nhttps://news.example/e\nhttps://news.example/f\nhttps://news.example/g\nhttps://news.example/h',
});
const newsletterEN = parsed({
	subject: 'Weekly digest Issue #42',
	from: { name: 'Product Weekly', address: 'weekly@product.example' },
	content:
		'This week: shipping, pricing, roadmap.\nUnsubscribe\nhttps://p.example/a\nhttps://p.example/b\nhttps://p.example/c\nhttps://p.example/d\nhttps://p.example/e\nhttps://p.example/f\nhttps://p.example/g\nhttps://p.example/h',
});
const personal = parsed({
	subject: 'Re: 项目进展',
	from: { name: '张三', address: 'zhangsan@example.com' },
	to: [{ name: '我', address: 'me@example.com' }],
	inReplyTo: '<prev@example.com>',
	content: '收到，周五提交初稿。',
});
const calendar = parsed({
	subject: '会议邀请：季度复盘',
	from: { name: '李四', address: 'lisi@example.com' },
	content: '时间：2026-12-10 14:00\n地点：线上会议\n组织者：李四',
	attachments: [
		{ filename: 'invite.ics', mime: 'text/calendar', size: 500 },
	],
});
const marketing = parsed({
	subject: '限时优惠 5 折',
	from: { name: '某品牌', address: 'promo@brand.example' },
	content:
		'低至 ¥9.9，立即购买。\n退订\nhttps://brand.example/a\nhttps://brand.example/b\nhttps://brand.example/c\nhttps://brand.example/d\nhttps://brand.example/e',
});
const billLikePromo = parsed({
	subject: '您的账单优惠来了',
	from: { name: '某平台', address: 'promo@shop.example' },
	content: '低至 ¥9.9，限时领取。\n退订',
});
const other = parsed({
	subject: '',
	from: { name: '', address: 'unknown@example.com' },
	content: 'hello',
});
const otpBill = parsed({
	subject: '支付验证码',
	from: { name: '支付平台', address: 'notice@pay.example' },
	content: '验证码 908172，订单号 A12345，金额 ¥30.00。',
});
const htmlMarketing = parsed({
	subject: '本周特价',
	from: { name: 'Shop', address: 'promo@shop.example' },
	content:
		'图片商品列表，限时折扣。\nUnsubscribe\nhttps://shop.example/a\nhttps://shop.example/b\nhttps://shop.example/c\nhttps://shop.example/d\nhttps://shop.example/e',
});
const disguisedNewsletter = parsed({
	subject: '每周精选',
	from: { name: 'Editor', address: 'editor@news.example' },
	to: [{ name: '我', address: 'me@example.com' }],
	content:
		'本周精选内容。\n退订\nhttps://n.example/a\nhttps://n.example/b\nhttps://n.example/c\nhttps://n.example/d\nhttps://n.example/e\nhttps://n.example/f\nhttps://n.example/g\nhttps://n.example/h',
});

const cases: Array<[string, ParsedEmail, string]> = [
	['CN 银行账单', moneyCard, 'bill'],
	['EN invoice', invoice, 'bill'],
	['CN 验证码', otpCN, 'otp'],
	['EN OTP', otpEN, 'otp'],
	['物流通知', logistics, 'notification'],
	['银行还款提醒', bankReminder, 'notification'],
	['CN newsletter', newsletterCN, 'newsletter'],
	['EN digest', newsletterEN, 'newsletter'],
	['个人回复', personal, 'personal'],
	['日程邀请', calendar, 'calendar'],
	['营销优惠', marketing, 'marketing'],
	['营销伪装账单', billLikePromo, 'marketing'],
	['无主题普通邮件', other, 'other'],
	['验证码+账单冲突', otpBill, 'otp'],
	['HTML 营销', htmlMarketing, 'marketing'],
	['Newsletter 伪装个人', disguisedNewsletter, 'newsletter'],
];

Deno.test('16 条分类 fixture：类别与分数置信度', () => {
	for (const [name, item, expected] of cases) {
		const result = classifyEmail(item);
		assertEquals(result.category, expected, `${name} 分类错误`);
		if (expected === 'other') {
			assertEquals(result.confidence, 'low', `${name} 应为回退`);
		} else {
			assertEquals(result.confidence, 'high', `${name} 应为高置信`);
		}
	}
});

Deno.test('验证码模板：标题/正文不出现 6 位验证码，保留用途与隐藏提示', () => {
	for (
		const [_name, item, digits] of [
			['CN', otpCN, '482913'],
			['EN', otpEN, '391204'],
		] as const
	) {
		const rendered = renderEmail(item);
		assertEquals(rendered.metadata.category, 'otp');
		assertMatch(rendered.title, /^验证码 · /);
		assertMatch(rendered.title, /2026-12-07/);
		assertNotMatch(rendered.content, new RegExp(digits));
		assertNotMatch(rendered.title, new RegExp(digits));
		assertMatch(rendered.content, /验证码已隐藏/);
		assertMatch(rendered.content, /用途/);
	}
});

Deno.test('验证码模板：日期不被当验证码隐藏', () => {
	const item = parsed({
		subject: '验证码通知',
		from: { name: '某银行', address: 'notice@bank.example' },
		content: '验证码 123456，有效期至 2026-12-07 10:30。',
	});
	const rendered = renderEmail(item);
	assertMatch(rendered.content, /2026-12-07/);
	assertNotMatch(rendered.content, /123456/);
});

Deno.test('metadata.subject 同样脱敏：OTP 不留数字，账单不留完整卡号', () => {
	const otpMeta = JSON.stringify(renderEmail(otpCN).metadata);
	assertNotMatch(otpMeta, /482913/);
	const enMeta = JSON.stringify(renderEmail(otpEN).metadata);
	assertNotMatch(enMeta, /391204/);

	const billWithCard = parsed({
		subject: '信用卡账单 卡号 6225 8812 3456 7890',
		from: { name: '招商银行', address: 'credit@cmbchina.com' },
		content: '本期金额：¥100.00\n到期还款日：2026-12-25',
	});
	const rendered = renderEmail(billWithCard);
	assertEquals(rendered.metadata.category, 'bill');
	const meta = JSON.stringify(rendered.metadata);
	assertNotMatch(meta, /6225 8812 3456 7890/);
	assertMatch(rendered.metadata.subject, /\*{4}/);
});

Deno.test('title 同样脱敏：通知/个人标题不含完整卡号或验证码', () => {
	const notice = parsed({
		subject: '通知：信用卡 6225 8812 3456 7890 消费 100 元',
		from: { name: '某银行', address: 'notice@bank.example' },
		content: '您的信用卡发生一笔消费。',
	});
	const noticeRendered = renderEmail(notice);
	assertEquals(noticeRendered.metadata.category, 'notification');
	assertNotMatch(noticeRendered.title, /6225 8812 3456 7890/);
	assertMatch(noticeRendered.title, /\*{4}/);
	assertNotMatch(JSON.stringify(noticeRendered), /6225 8812 3456 7890/);

	const personal = parsed({
		subject: '我的卡 6225 8812 3456 7890',
		from: { name: '张三', address: 'zhangsan@example.com' },
		to: [{ name: '我', address: 'me@example.com' }],
		inReplyTo: '<prev@example.com>',
		content: '卡号见上。',
	});
	const personalRendered = renderEmail(personal);
	assertEquals(personalRendered.metadata.category, 'personal');
	assertNotMatch(JSON.stringify(personalRendered), /6225 8812 3456 7890/);

	const otpJson = JSON.stringify(renderEmail(otpCN));
	assertNotMatch(otpJson, /482913/);
});

Deno.test('账单模板：金额/订单/到期日置顶，卡号只留后四位', () => {
	const rendered = renderEmail(moneyCard);
	assertEquals(rendered.metadata.category, 'bill');
	assertMatch(rendered.title, /^账单 · 招商银行 · ¥1,286\.40 · 2026-12-07/);
	assertMatch(rendered.content, /金额：¥1,286\.40/);
	assertMatch(rendered.content, /订单号：CMB20261207001/);
	assertMatch(rendered.content, /到期\/还款日：2026-12-25/);
	assertMatch(rendered.content, /卡号：\*{4} \*{4} \*{4} 7890/);
	assertNotMatch(rendered.content, /6225 8812 3456 7890/);

	const en = renderEmail(invoice);
	assertEquals(en.metadata.category, 'bill');
	assertMatch(en.content, /INV-2026-001/);
	assertMatch(en.content, /\$249\.00/);
});

Deno.test('通知/日程/Newsletter/营销模板结构', () => {
	const notice = renderEmail(logistics);
	assertMatch(notice.title, /^通知 · /);
	assertMatch(notice.content, /SF1234567890/);
	assertMatch(notice.content, /2026-12-09/);

	const cal = renderEmail(calendar);
	assertMatch(cal.title, /^日程 · 会议邀请：季度复盘/);
	assertMatch(cal.content, /2026-12-10 14:00/);
	assertMatch(cal.content, /invite\.ics/);

	const news = renderEmail(newsletterCN);
	assertMatch(news.title, /^订阅 · /);
	assertMatch(news.content, /Issue #12/);
	assertNotMatch(news.content, /退订/);

	const promo = renderEmail(billLikePromo);
	assertEquals(promo.metadata.category, 'marketing');
	assertMatch(promo.title, /^推广 · /);
	assertNotMatch(promo.title, /账单/);
});

Deno.test('链接去跟踪参数，保留目标 URL', () => {
	const item = parsed({
		subject: 'Weekly digest',
		from: { name: 'News', address: 'digest@news.example' },
		content:
			'Unsubscribe\nhttps://news.example/a?utm_source=mail&utm_medium=email&id=42\nhttps://news.example/b',
	});
	const rendered = renderEmail(item);
	assertMatch(rendered.content, /https:\/\/news\.example\/a\?id=42/);
	assertNotMatch(rendered.content, /utm_source|utm_medium/);
});

Deno.test('redactSensitive：卡号/身份证/密码/验证码均不进入索引', () => {
	const input =
		'验证码 556677，卡号 6225 8812 3456 7890，身份证 110101199001011234，密码：Abc12345，账号 1234567890123456';
	const result = redactSensitive(input);
	for (const redaction of ['otp', 'card', 'id', 'password', 'account']) {
		assertEquals(result.redactions.includes(redaction as never), true);
	}
	assertNotMatch(result.text, /556677/);
	assertNotMatch(result.text, /6225 8812 3456 7890/);
	assertNotMatch(result.text, /110101199001011234/);
	assertNotMatch(result.text, /Abc12345/);
});

Deno.test('通用回退模板：无主题/无信号仍生成可索引文档', () => {
	const rendered = renderEmail(other);
	assertEquals(rendered.metadata.category, 'other');
	assertMatch(rendered.title, /^\(无主题\)/);
	assertMatch(rendered.content, /邮件 · /);
	assertMatch(rendered.content, /hello/);
});
