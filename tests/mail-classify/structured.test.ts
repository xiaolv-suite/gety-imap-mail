import { assert, assertEquals } from 'jsr:@std/assert@1';
import type {
	AttachmentMeta,
	EmailAddress,
	ParsedEmail,
} from '../../src/mail/parse/types.ts';
import { renderEmail } from '../../src/mail/templates/index.ts';
import { REAL_SAMPLES } from './real-samples.ts';

function sample(input: {
	subject: string;
	from: EmailAddress;
	content: string;
	attachments?: AttachmentMeta[];
}): ParsedEmail {
	return {
		title: input.subject,
		content: input.content,
		metadata: {
			message_id: '<structured@example.com>',
			references: [],
			from: input.from,
			to: [{ name: '我', address: 'owner@example.com' }],
			cc: [],
			subject: input.subject,
			date: '2026-12-07T10:00:00.000Z',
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

function realSample(name: string): ParsedEmail {
	const item = REAL_SAMPLES.find((sample) => sample.name === name);
	if (!item) throw new Error(`未找到真实样例：${name}`);
	return item.parsed;
}

Deno.test('structured：发票落 invoice_no/amount/currency/merchant', () => {
	const rendered = renderEmail(realSample('示例能源电子发票'));
	const metadata = rendered.metadata;
	assertEquals(metadata.category, 'invoice');
	assertEquals(metadata.invoice_no, '24000000000000000002');
	assertEquals(metadata.amount, '268.00');
	assertEquals(metadata.currency, 'CNY');
	assertEquals(metadata.merchant, '示例销售有限公司');
});

Deno.test('structured：账单落 amount/due_date/currency/merchant', () => {
	const rendered = renderEmail(realSample('示例银行电子账单'));
	const metadata = rendered.metadata;
	assertEquals(metadata.category, 'bill');
	assertEquals(metadata.amount, '246.80');
	assertEquals(metadata.currency, 'CNY');
	assertEquals(metadata.due_date, '2026-11-08');
	assertEquals(metadata.merchant, '示例银行');
});

Deno.test('structured：快递落 tracking_no/merchant，且不写空键', () => {
	const rendered = renderEmail(sample({
		subject: '您的包裹已发货',
		from: { name: '顺丰速运', address: 'no-reply@sf-express.example' },
		content: '运单号：SF1234567890\n预计 2026-12-09 送达，请保持电话畅通。',
	}));
	const metadata = rendered.metadata;
	assertEquals(metadata.category, 'notification');
	assertEquals(metadata.tracking_no, 'SF1234567890');
	assertEquals(metadata.merchant, '顺丰速运');
	for (
		const key of ['amount', 'currency', 'order_id', 'due_date', 'invoice_no']
	) {
		assert(!(key in metadata), `快递不应写 ${key}`);
	}
});

Deno.test('structured：发票金额优先价税合计，不取税额/优惠/分项金额', () => {
	const rendered = renderEmail(sample({
		subject: '电子发票通知',
		from: { name: '示例销售', address: 'invoice@example-shop.com' },
		content:
			'发票号码：24000000000000000003\n金额：100.00\n税额：13.00\n优惠：10.00\n价税合计（小写）：￥113.00',
	}));
	assertEquals(rendered.metadata.category, 'invoice');
	assertEquals(rendered.metadata.amount, '113.00');
	for (const wrong of ['100.00', '13.00', '10.00']) {
		assert(rendered.metadata.amount !== wrong, `不应取 ${wrong}`);
	}
});

Deno.test('structured：行程落 order_id/amount/merchant', () => {
	const rendered = renderEmail(sample({
		subject: '铁路电子发票',
		from: { name: '12306', address: 'tickets@rails.example.com' },
		content: '订单号：E123456789\n票价：¥553.00\n乘车日期：2026-12-20',
	}));
	const metadata = rendered.metadata;
	assertEquals(metadata.amount, '553.00');
	assertEquals(metadata.currency, 'CNY');
	assertEquals(metadata.order_id, 'E123456789');
	assertEquals(metadata.merchant, '中国铁路 12306');
});

Deno.test('structured：订阅落 amount/currency/due_date', () => {
	const rendered = renderEmail(sample({
		subject: '订阅续费成功',
		from: { name: '示例云服务', address: 'billing@example-cloud.com' },
		content: '订阅金额：¥15.00\n下次续费日：2026-12-31',
	}));
	const metadata = rendered.metadata;
	assertEquals(metadata.amount, '15.00');
	assertEquals(metadata.currency, 'CNY');
	assertEquals(metadata.due_date, '2026-12-31');
});

Deno.test('structured：账单号/订单号不被误当快递单号', () => {
	const bill = renderEmail(sample({
		subject: '信用卡电子账单',
		from: { name: '示例银行', address: 'credit@example-bank.com' },
		content:
			'本期应还金额：¥100.00\n账单号：CMB1234567890\n到期还款日：2026-12-25',
	}));
	assertEquals(bill.metadata.category, 'bill');
	assert(!('tracking_no' in bill.metadata), '账单号不应写成 tracking_no');

	const notice = renderEmail(sample({
		subject: '订单已发货',
		from: { name: '示例商城', address: 'notice@example-shop.com' },
		content: '订单号：SHOP20261207001\n预计 2026-12-09 送达。',
	}));
	assertEquals(notice.metadata.category, 'notification');
	assertEquals(notice.metadata.order_id, 'SHOP20261207001');
	assert(!('tracking_no' in notice.metadata), '订单号不应写成 tracking_no');
});

Deno.test('manifest：结构化字段已声明为 fast_text 索引', async () => {
	const manifest = JSON.parse(
		await Deno.readTextFile(new URL('../../manifest.json', import.meta.url)),
	) as {
		schema?: {
			extra_gety_indexed_fields?: Array<{
				field: string;
				strategy: string;
			}>;
		};
	};
	const fields = manifest.schema?.extra_gety_indexed_fields ?? [];
	for (
		const name of [
			'from',
			'to',
			'folder',
			'message_id',
			'thread_id',
			'thread_subject',
			'category',
			'merchant',
			'amount',
			'currency',
			'order_id',
			'tracking_no',
			'due_date',
			'invoice_no',
		]
	) {
		const matches = fields.filter((item) =>
			item.field === name && item.strategy === 'fast_text'
		);
		assertEquals(matches.length, 1, `${name} 应且仅应声明一次 fast_text`);
	}
});
