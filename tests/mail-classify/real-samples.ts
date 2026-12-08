import type {
	AttachmentMeta,
	EmailAddress,
	ParsedEmail,
} from '../../src/mail/parse/types.ts';

export interface RealSample {
	name: string;
	expected: string;
	parsed: ParsedEmail;
}

interface SampleInput {
	subject: string;
	from: EmailAddress;
	content: string;
	to?: EmailAddress[];
	attachments?: AttachmentMeta[];
	date?: string;
}

function sample(input: SampleInput): ParsedEmail {
	const date = input.date ?? '2026-12-07T10:00:00.000Z';
	const who = input.from.name || input.from.address;
	return {
		title: `${input.subject} · ${who} · ${date.slice(0, 10)}`,
		content: input.content,
		metadata: {
			message_id: `<real-${Math.random().toString(36).slice(2)}@example.com>`,
			references: [],
			from: input.from,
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

// 合成样本：结构取自真实邮件，但发票号、金额、商户、文件名、域名、IP 均已脱敏/虚构，
// 仓库公开不包含真实票据信息。
const pinganBill = sample({
	subject: '示例银行信用卡电子账单',
	from: { name: '示例银行', address: 'creditcard@example-bank.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'电子账单\n\n|  |  |  |  |  |  |  |  |  |  |  |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n|  |  |  |  |  |  |  |  |  |  |  |\n|  |  |  |  |  |  |  |  |  |  |  |\n| **尊敬的 示例用户 先生 ：** **感谢您使用示例银行信用卡，以下是您10月的信用卡对账单。** |  |  |  |  |  |  |  |  |  |  |\n| **尊敬的 示例用户 先生 ：** |  |  |  |  |  |  |  |  |  |  |\n| **感谢您使用示例银行信用卡，以下是您10月的信用卡对账单。** |  |  |  |  |  |  |  |  |  |  |\n| 示例银行 10月对账单 Credit Card Statement **本期应还金额** **¥ 246.80** **$ 0.00** 若本期应还金额为负数，则表示您本期无需还款 **本期最低应还金额** **¥ 12.34** **$ 0.00** 请至少还足本期最低应还金额，以免影响到个人信用记录 **到期还款日** **2026-11-08** 卡号：**** **** **** 1234 |  |  |  |  |  |  |  |  |  |  |',
	date: '2026-11-29T08:00:00.000Z',
});

const railInvoice = sample({
	subject: '示例铁路-电子发票通知',
	from: { name: '示例铁路', address: 'tickets@example-rail.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'示例铁路通知邮件\n\n|  |  |  |  |  |  |\n| --- | --- | --- | --- | --- | --- |\n| 尊敬的旅客： 您好！ 您的电子发票已开具，可点击邮件附件查看和下载您的发票。 发票号码 乘车日期 车次 发到站 发票项目 开票金额 24000000000000000001 2026年10月12日 G1234 示例站-样例站 票价 88.50 业务须知 （1）按照《国家税务总局 财政部 中国国家铁路集团有限公司关于铁路客运推广使用全面数字化的电子发票的公告》要求，铁路旅客运输领域已全面推广使用电子发票。',
	attachments: [
		{
			filename: '24000000000000000001.pdf',
			mime: 'application/octet-stream',
			size: 30316,
		},
	],
	date: '2026-12-06T09:00:00.000Z',
});

const amapInvoice = sample({
	subject: '示例出行电子发票',
	from: { name: '示例出行', address: 'itinerary@ridesharing.example.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'尊敬的用户：\n\n感谢您使用示例出行服务并选择开票业务，查看发票及对应的行程单请单击附件。\n\n祝您生活愉快！\n\n--------------------------------\n\n系统邮件，请勿回复！\n\n如果您对发票有任何疑问，请联系400-000-0000',
	attachments: [
		{
			filename: '【示例出行-24.80元-1个行程】示例出行电子发票.pdf',
			mime: 'application/pdf',
			size: 80184,
		},
		{
			filename: '【示例出行-24.80元-1个行程】示例出行电子行程单.pdf',
			mime: 'application/pdf',
			size: 632668,
		},
	],
	date: '2026-12-05T02:00:00.000Z',
});

const feizhuInvoice = sample({
	subject: '示例旅行电子报销凭证',
	from: { name: '示例旅行报销凭证', address: 'noreply@example-travel.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'示例旅行7x24小时客服电话 ｜ 国内：400-000-0000 国际：+86 000-0000-0000\n\n机票订单号：24000000000001\n\n**尊敬的示例旅行用户！您申请的电子报销凭证已开具**\n\n请点击附件查看电子报销凭证，核对电子报销凭证明细；\n\n感谢您使用示例旅行，本邮件由系统发出，请勿回复。\n\n温馨提示：如附件下载失败，您可使用手机点击 https://d.example-travel.com/example 重新发送。',
	attachments: [
		{
			filename: '示例旅行电子报销凭证.pdf',
			mime: 'application/pdf',
			size: 88000,
		},
	],
	date: '2026-11-15T06:00:00.000Z',
});

const sinopecInvoice = sample({
	subject: '【示例能源】推送的电子发票',
	from: { name: '示例能源', address: 'sys-notice@example-energy.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'尊敬的客户，您好！您于2026年10月18日开具了数字化电子普票，请查收，领取发票。\n购方名称：示例购买有限公司\n销方名称：示例销售有限公司\n开票日期：2026年10月18日\n合计金额：268.00\n发票号码：24000000000000000002\n发票链接：https://invoice.example-energy.com/example\n此致',
	attachments: [
		{
			filename: '24000000000000000002.pdf',
			mime: 'application/octet-stream',
			size: 95604,
		},
	],
	date: '2026-11-28T10:00:00.000Z',
});

const cloudflareBill = sample({
	subject: "您的账单已可供查看 (owner@example.com's Account)",
	from: { name: '示例云服务', address: 'noreply@example-cloud.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		"您的账单已准备就绪\n\n您最新的示例云服务账单已准备好供您审阅。\n\n查看账单：https://dash.example-cloud.com/example/billing/invoices\n\n账单详情：\n- 帐户名称：owner@example.com's Account\n- 帐户 ID：example-account-id\n- 账单 ID：IN-00000001\n- 到期日：October 29, 2026\n- 金额：$0.00",
	date: '2026-11-29T03:00:00.000Z',
});

const cloudflareNotice = sample({
	subject: '[提醒] 从不同 IP 地址登录',
	from: { name: '示例云服务', address: 'noreply@example-cloud.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'[提醒] 从不同 IP 地址登录\n\n您的帐户从示例城市附近的新 IP 地址访问\n\n如果您认可此活动，则无需进一步操作。\n\n访问详情\n\n- 电子邮件：owner@example.com\n- 时间：2026-10-03 04:51:12 UTC\n- IP 地址：203.0.113.42',
	date: '2026-10-03T04:51:00.000Z',
});

const qiniuNotice = sample({
	subject: '资源包到期提醒',
	from: { name: '示例云存储', address: 'noreply@example-storage.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'资源包到期提醒\n\n尊敬的示例云存储用户，您好，您账户 ****8100@example.com 有资源包即将到期，资源包到期后便不能使用。请及时关注并处理。\n\n资源包名称 到期时间 操作\n示例转码资源包-1000分钟 2026-12-01 00:00:00 [查看详情](https://email.notify.example-storage.com/example-token)',
	date: '2026-11-30T01:00:00.000Z',
});

const shadowsocksMarketing = sample({
	subject: '[示例加速器] Black Friday 黑色星期五限时优惠 新购或续费低至6折',
	from: { name: '示例加速器', address: 'promo@example-vpn.com' },
	to: [{ name: '我', address: 'owner@example.com' }],
	content:
		'[示例加速器] Black Friday 黑色星期五限时优惠 新购或续费低至6折\n\n| 亲爱的 示例用户， [示例加速器](https://example-vpn.com) 自创立以来，始终致力于为用户提供高速、安全、稳定的网络连接。值此黑色星期五之际，我们推出限时优惠，新购与续费同享。\n\n活动时间为北京时间 2026-11-26 至 2026-12-02。\n\n退订：https://example-vpn.com/unsubscribe',
	date: '2026-11-26T12:00:00.000Z',
});

export const REAL_SAMPLES: RealSample[] = [
	{ name: '示例银行电子账单', expected: 'bill', parsed: pinganBill },
	{ name: '示例铁路电子发票', expected: 'invoice', parsed: railInvoice },
	{ name: '示例出行电子发票', expected: 'invoice', parsed: amapInvoice },
	{ name: '示例旅行电子报销凭证', expected: 'invoice', parsed: feizhuInvoice },
	{ name: '示例能源电子发票', expected: 'invoice', parsed: sinopecInvoice },
	{ name: '示例云服务账单', expected: 'bill', parsed: cloudflareBill },
	{
		name: '示例云服务新 IP 提醒',
		expected: 'notification',
		parsed: cloudflareNotice,
	},
	{
		name: '示例云存储资源包到期',
		expected: 'notification',
		parsed: qiniuNotice,
	},
	{
		name: '示例加速器黑五营销',
		expected: 'marketing',
		parsed: shadowsocksMarketing,
	},
];
