import { assertEquals, assertMatch, assertNotMatch } from 'jsr:@std/assert@1';
import { parseEmail } from '../../src/mail/parse/index.ts';

const fixture = (name: string) =>
	new URL(`../fixtures/mail/${name}`, import.meta.url);

async function parseFixture(name: string) {
	const raw = await Deno.readFile(fixture(name));
	return await parseEmail(raw, {
		folder: 'INBOX',
		uid: 42,
		uidValidity: '123',
	});
}

Deno.test('plain + 引用 + 签名：只索引新正文，元数据记录 has_quoted', async () => {
	const parsed = await parseFixture('plain-quoted.eml');
	assertMatch(parsed.title, /^项目进展 · 张三 · 2026-12-07/);
	assertMatch(parsed.content, /下周一提交初稿/);
	assertNotMatch(parsed.content, /上一封邮件/);
	assertNotMatch(parsed.content, /电话 13800000000/);
	assertEquals(parsed.metadata.has_quoted, true);
	assertEquals(parsed.metadata.signature_stripped, true);
	assertEquals(parsed.metadata.message_id, '<plain-1@example.com>');
	assertEquals(parsed.metadata.folder, 'INBOX');
	assertEquals(parsed.metadata.uid, 42);
	assertEquals(parsed.metadata.uid_validity, '123');
	if (parsed.metadata.original_length <= parsed.content.length) {
		throw new Error('original_length 应大于剥离后的正文长度');
	}
});

Deno.test('仅引用邮件：正文过短时回退保留完整引用，不生成空文档', async () => {
	const raw = new TextEncoder().encode(
		'From: a@example.com\r\nSubject: only quote\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n> 请补充预算。\r\n> 谢谢。\r\n',
	);
	const parsed = await parseEmail(raw);
	assertMatch(parsed.content, /请补充预算/);
	assertEquals(parsed.metadata.has_quoted, true);
});

Deno.test('GBK HTML-only：标题/表格/链接正确，script/style 不进入正文', async () => {
	const parsed = await parseFixture('gbk-html.eml');
	assertMatch(parsed.title, /^季度复盘会议 · 李四/);
	assertMatch(parsed.content, /## 季度复盘/);
	assertMatch(parsed.content, /\[材料\]\(https:\/\/example\.com\/q\)/);
	assertMatch(parsed.content, /\| .*项.* \| .*值.* \|/);
	assertMatch(parsed.content, /收入/);
	assertNotMatch(parsed.content, /<script|alert\(|<style/i);
	assertEquals(parsed.metadata.from?.name, '李四');
});

Deno.test('纯 HTML + Re 前缀：标题去前缀，表格 GFM 正常', async () => {
	const parsed = await parseFixture('html-only.eml');
	assertMatch(parsed.title, /^纯 HTML 邮件 · html@example\.com/);
	assertMatch(parsed.content, /只有 HTML/);
	assertMatch(parsed.content, /\| 项目 \| 状态 \|/);
	assertNotMatch(parsed.content, /<script|alert\(/i);
});

Deno.test('附件只出元数据，不把 csv/png 内容写进正文', async () => {
	const parsed = await parseFixture('mixed-attachments.eml');
	assertMatch(parsed.content, /见附件报价/);
	assertNotMatch(parsed.content, /col1,col2/);
	assertEquals(parsed.metadata.attachments.length, 2);
	const csv = parsed.metadata.attachments.find((item) =>
		item.filename === '报价.csv'
	);
	assertEquals(csv?.mime, 'text/csv');
	assertEquals(csv?.size, 20);
	const png = parsed.metadata.attachments.find((item) =>
		item.filename === 'logo.png'
	);
	assertEquals(png?.disposition, 'inline');
	assertMatch(png?.cid ?? '', /logo@example/);
});

Deno.test('无 Message-ID：不伪造 ID，warning 记录', async () => {
	const parsed = await parseFixture('no-message-id.eml');
	assertEquals(parsed.metadata.message_id, undefined);
	assertEquals(parsed.metadata.warnings.includes('missing-message-id'), true);
	assertEquals(parsed.metadata.has_quoted, false);
});

Deno.test('超长单行：按 4000 字符换行，不产生超长行', async () => {
	const parsed = await parseFixture('long-line.eml');
	const lines = parsed.content.split('\n');
	const max = Math.max(...lines.map((line) => line.length));
	if (max > 4000) throw new Error(`存在超长行：${max}`);
});

Deno.test('嵌套列表：父项不吞子项，缩进两级', async () => {
	const html =
		'<p>清单</p><ul><li>父项<ul><li>子项</li></ul></li><li>第二项</li></ul>';
	const raw = new TextEncoder().encode(
		`From: list@example.com\r\nSubject: nested\r\nMessage-ID: <nested@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${html}`,
	);
	const parsed = await parseEmail(raw);
	assertMatch(parsed.content, /- 父项/);
	assertMatch(parsed.content, /\n {2}- 子项/);
	assertMatch(parsed.content, /\n- 第二项/);
	if ((parsed.content.match(/子项/g) ?? []).length !== 1) {
		throw new Error('子项不应重复进入父项');
	}
});

Deno.test('超 1M 正文截断并标记 truncated', async () => {
	const body = '长'.repeat(1_100_000);
	const raw = new TextEncoder().encode(
		`From: big@example.com\r\nSubject: big\r\nMessage-ID: <big@example.com>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n${body}`,
	);
	const parsed = await parseEmail(raw);
	assertEquals(parsed.metadata.truncated, true);
	if (parsed.content.length > 1_000_000) {
		throw new Error(`正文长度 ${parsed.content.length} 超过 1M`);
	}
	assertEquals(parsed.metadata.warnings.includes('content-truncated'), true);
});
