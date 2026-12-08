import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import {
	classifyPdfError,
	extractPdfText,
} from '../../src/mail/attachments/pdf.ts';
import { strToU8, zipSync } from 'fflate';
import * as XLSX from 'xlsx';
import {
	decodeRfc2047,
	ENABLE_XLSX,
	extractAttachments,
	resolveAttachmentKind,
} from '../../src/mail/attachments/index.ts';
import { sanitizeFilename } from '../../src/mail/attachments/text.ts';

const encoder = new TextEncoder();

function bytes(text: string): Uint8Array {
	return encoder.encode(text);
}

/** 生成最小可解析 PDF；text 为空时是“扫描件/无文本页”代理。 */
function makePdf(text: string, opts: { encrypted?: boolean } = {}): Uint8Array {
	const escaped = text.replace(/[()\\]/g, (char) => `\\${char}`);
	const content = text ? `BT /F1 12 Tf 20 100 Td (${escaped}) Tj ET` : 'BT ET';
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
	];
	if (opts.encrypted) {
		objects.push(
			'<< /Filter /Standard /V 1 /R 2 /Length 40 /P -1 /O <0000000000000000000000000000000000000000000000000000000000000000> /U <0000000000000000000000000000000000000000000000000000000000000000> >>',
		);
	}
	let out = '%PDF-1.4\n';
	const offsets: number[] = [];
	for (let i = 0; i < objects.length; i++) {
		offsets.push(out.length);
		out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
	}
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) {
		out += `${String(offset).padStart(10, '0')} 00000 n \n`;
	}
	const encrypt = opts.encrypted
		? ' /Encrypt 6 0 R /ID [<00000000000000000000000000000000><00000000000000000000000000000000>]'
		: '';
	out += `trailer\n<< /Root 1 0 R /Size ${
		objects.length + 1
	}${encrypt} >>\nstartxref\n${xref}\n%%EOF\n`;
	return bytes(out);
}

function makeOfd(pages: string[]): Uint8Array {
	const files: Record<string, Uint8Array> = {
		'OFD.xml': strToU8(
			'<?xml version="1.0" encoding="UTF-8"?><ofd:OFD xmlns:ofd="http://www.ofdspec.org/2016"><ofd:DocBody><ofd:DocRoot>Doc_0/Document.xml</ofd:DocRoot></ofd:DocBody></ofd:OFD>',
		),
		'Doc_0/Document.xml': strToU8(
			`<?xml version="1.0" encoding="UTF-8"?><ofd:Document xmlns:ofd="http://www.ofdspec.org/2016"><ofd:Pages>${
				pages.map((_, index) =>
					`<ofd:Page ID="${index}"><ofd:BaseLoc>Pages/Page_${index}/Content.xml</ofd:BaseLoc></ofd:Page>`
				).join('')
			}</ofd:Pages></ofd:Document>`,
		),
	};
	for (let index = 0; index < pages.length; index += 1) {
		files[`Doc_0/Pages/Page_${index}/Content.xml`] = strToU8(
			`<?xml version="1.0" encoding="UTF-8"?><ofd:Page xmlns:ofd="http://www.ofdspec.org/2016"><ofd:Content><ofd:TextObject><ofd:TextCode>${
				pages[index]
			}</ofd:TextCode></ofd:TextObject></ofd:Content></ofd:Page>`,
		);
	}
	return zipSync(files);
}

function makeCjkPdf(hex: string): Uint8Array {
	const content = `BT /F1 12 Tf 20 100 Td <${hex}> Tj ET`;
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
		`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
		'<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [6 0 R] >>',
		'<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> /FontDescriptor 7 0 R /DW 1000 >>',
		'<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>',
	];
	let out = '%PDF-1.4\n';
	const offsets: number[] = [];
	for (let i = 0; i < objects.length; i++) {
		offsets.push(out.length);
		out += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
	}
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) {
		out += `${String(offset).padStart(10, '0')} 00000 n \n`;
	}
	out += `trailer\n<< /Root 1 0 R /Size ${
		objects.length + 1
	} >>\nstartxref\n${xref}\n%%EOF\n`;
	return bytes(out);
}

/** 只改中央目录的 uncompressed size，模拟伪造超大 entry（不实际分配）。 */
function forgeZipEntrySize(
	zip: Uint8Array,
	targetName: string,
	size: number,
): Uint8Array {
	const copy = zip.slice();
	const decoder = new TextDecoder();
	for (let i = 0; i + 46 <= copy.length; i++) {
		if (
			copy[i] === 0x50 && copy[i + 1] === 0x4b && copy[i + 2] === 0x01 &&
			copy[i + 3] === 0x02
		) {
			const nameLen = copy[i + 28] | (copy[i + 29] << 8);
			const name = decoder.decode(copy.subarray(i + 46, i + 46 + nameLen));
			if (name === targetName) {
				copy[i + 24] = size & 0xff;
				copy[i + 25] = (size >>> 8) & 0xff;
				copy[i + 26] = (size >>> 16) & 0xff;
				copy[i + 27] = (size >>> 24) & 0xff;
				return copy;
			}
		}
	}
	throw new Error(`zip entry not found: ${targetName}`);
}

function makePdfPages(pages: string[]): Uint8Array {
	const pageCount = pages.length;
	const objects: string[] = [];
	objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
	const kids = pages.map((_, index) => `${3 + index} 0 R`).join(' ');
	objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`;
	const fontId = 3 + pageCount * 2;
	for (let index = 0; index < pageCount; index++) {
		const pageId = 3 + index;
		const contentId = 3 + pageCount + index;
		const text = pages[index].replace(/[()\\]/g, (char) => `\\${char}`);
		const content = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
		objects[pageId] =
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`;
		objects[contentId] =
			`<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
	}
	objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
	let out = '%PDF-1.4\n';
	const offsets: number[] = [];
	for (let id = 1; id <= fontId; id++) {
		offsets[id] = out.length;
		out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
	}
	const xref = out.length;
	out += `xref\n0 ${fontId + 1}\n0000000000 65535 f \n`;
	for (let id = 1; id <= fontId; id++) {
		out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
	}
	out += `trailer\n<< /Root 1 0 R /Size ${
		fontId + 1
	} >>\nstartxref\n${xref}\n%%EOF\n`;
	return bytes(out);
}

function makeDocx(text: string): Uint8Array {
	const xml =
		`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`;
	return zipSync({
		'word/document.xml': strToU8(xml),
	});
}

function makeXlsx(rows: (string | number)[][]): Uint8Array {
	const workbook = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(
		workbook,
		XLSX.utils.aoa_to_sheet(rows),
		'Sheet1',
	);
	const output = XLSX.write(workbook, {
		type: 'array',
		bookType: 'xlsx',
	});
	return output instanceof Uint8Array
		? output
		: new Uint8Array(output as ArrayBuffer);
}

// “发票金额 39.63 元”的 GB18030 字节
const GB18030_TEXT = new Uint8Array([
	0xb7,
	0xa2,
	0xc6,
	0xb1,
	0xbd,
	0xf0,
	0xb6,
	0xee,
	0x20,
	0x33,
	0x39,
	0x2e,
	0x36,
	0x33,
	0x20,
	0xd4,
	0xaa,
]);

Deno.test('PDF 文本型：提取可索引文本', async () => {
	const result = await extractAttachments([{
		filename: 'invoice.pdf',
		mime: 'application/pdf',
		content: makePdf('Invoice INV-2026-001 total 137.15'),
	}]);
	assertEquals(result.length, 1);
	assertStringIncludes(result[0].text ?? '', 'INV-2026-001');
	assertStringIncludes(result[0].text ?? '', '137.15');
});

// “发票金额 39.63 元 开票日期 2026-11-20”的 UTF-16BE hex
const CN_PDF_HEX =
	'53D1796891D1989D002000330039002E003600330020514300205F00796865E5671F00200032003000320036002D00310031002D00320030';

Deno.test('PDF 中文 CID 字体：打包 cMap 可提取“金额”', async () => {
	const result = await extractAttachments([{
		filename: 'cn-invoice.pdf',
		mime: 'application/pdf',
		content: makeCjkPdf(CN_PDF_HEX),
	}]);
	assertStringIncludes(result[0].text ?? '', '发票金额 39.63 元');
	assertStringIncludes(result[0].text ?? '', '开票日期 2026-11-20');
});

const XML_CN = bytes(
	'<?xml version="1.0" encoding="UTF-8"?><invoice><发票号码>26319130671011841711</发票号码><开票日期>2026-11-20</开票日期><价税合计>126.00</价税合计><销售方名称>高德打车</销售方名称><项目名称>运输服务</项目名称></invoice>',
);
const XML_EN = bytes(
	'<?xml version="1.0" encoding="UTF-8"?><e:Invoice xmlns:e="urn:example"><e:InvoiceNumber>INV-2026-001</e:InvoiceNumber><e:IssueDate>2026-12-01</e:IssueDate><e:TotalAmWithTax>137.15</e:TotalAmWithTax><e:SellerName>滴滴出行</e:SellerName><e:Items><e:Item><e:ItemName>网约车</e:ItemName></e:Item></e:Items></e:Invoice>',
);

Deno.test('XML 发票（中文标签）：发票号/金额/开票方/项目/日期', async () => {
	const result = await extractAttachments([{
		filename: 'gaode.xml',
		mime: 'application/xml',
		content: XML_CN,
	}]);
	const text = result[0].text ?? '';
	assertStringIncludes(text, '26319130671011841711');
	assertStringIncludes(text, '126.00');
	assertStringIncludes(text, '高德打车');
	assertStringIncludes(text, '运输服务');
	assertStringIncludes(text, '2026-11-20');
});

Deno.test('XML 发票（英文/命名空间）：字段结构化提取', async () => {
	const result = await extractAttachments([{
		filename: 'didi.xml',
		mime: 'text/xml',
		content: XML_EN,
	}]);
	const text = result[0].text ?? '';
	assertStringIncludes(text, 'INV-2026-001');
	assertStringIncludes(text, '137.15');
	assertStringIncludes(text, '滴滴出行');
	assertStringIncludes(text, '网约车');
	assertStringIncludes(text, '2026-12-01');
});

Deno.test('同封 XML 发票优先：PDF 只保留附件名', async () => {
	const result = await extractAttachments([
		{
			filename: 'gaode-invoice.pdf',
			mime: 'application/pdf',
			content: makePdf('Invoice 126.00'),
		},
		{ filename: 'gaode.xml', mime: 'application/xml', content: XML_CN },
	]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'xml-preferred');
	assertStringIncludes(result[1].text ?? '', '26319130671011841711');
});

Deno.test('优先 XML 预留 1 个槽：3 份普通附件在前也不会把 XML 挤成第 4 份', async () => {
	const result = await extractAttachments([
		{ filename: 'a.txt', mime: 'text/plain', content: bytes('TXT-A') },
		{ filename: 'b.txt', mime: 'text/plain', content: bytes('TXT-B') },
		{ filename: 'c.txt', mime: 'text/plain', content: bytes('TXT-C') },
		{ filename: 'invoice.xml', mime: 'application/xml', content: XML_CN },
	]);
	assertStringIncludes(result[0].text ?? '', 'TXT-A');
	assertStringIncludes(result[1].text ?? '', 'TXT-B');
	assertEquals(result[2].reason, 'attachment-limit');
	assertStringIncludes(result[3].text ?? '', '26319130671011841711');
});

Deno.test('OFD：按文档顺序提取发票号/金额/开票方/日期', async () => {
	const ofd = makeOfd([
		'铁路电子客票 发票号码：26332000010692143566 价税合计（小写）：￥39.63',
		'开票日期：2026年12月07日 销售方名称：中国铁路',
	]);
	const result = await extractAttachments([{
		filename: 'ticket.ofd',
		mime: 'application/ofd',
		content: ofd,
	}]);
	const text = result[0].text ?? '';
	assertStringIncludes(text, '26332000010692143566');
	assertStringIncludes(text, '39.63');
	assertStringIncludes(text, '2026年12月07日');
	assertStringIncludes(text, '中国铁路');
});

Deno.test('OFD：MIME 大小写/无扩展名与坏 ZIP 降级', async () => {
	assertEquals(resolveAttachmentKind('Application/OFD', '客票'), 'ofd');
	assertEquals(
		resolveAttachmentKind('application/octet-stream', 'ticket.ofd'),
		'ofd',
	);
	const bad = await extractAttachments([{
		filename: 'bad.ofd',
		mime: 'application/ofd',
		content: bytes('not a zip'),
	}]);
	assertEquals(bad[0].skipped, true);
	assertEquals(bad[0].reason, 'extract-failed');
	assertStringIncludes(bad[0].note ?? '', 'OFD 解析失败');
});

Deno.test('OFD：金额优先价税合计，不取税额/分项金额', async () => {
	const ofd = makeOfd([
		'发票号码：26332000010692143566 金额：100.00 税额：13.00 价税合计（小写）：￥113.00',
	]);
	const result = await extractAttachments([{
		filename: 'ticket.ofd',
		mime: 'application/ofd',
		content: ofd,
	}]);
	const text = result[0].text ?? '';
	assertStringIncludes(text, '113.00');
	assert(!text.includes('100.00'));
});

Deno.test('OFD：ZIP 条目数超过 512 走 too-many-entries', async () => {
	const files: Record<string, Uint8Array> = {};
	for (let index = 0; index < 513; index += 1) {
		files[`Doc_0/Pages/Page_0/part-${index}.xml`] = bytes('<x/>');
	}
	const zip = zipSync(files);
	const result = await extractAttachments([{
		filename: 'many.ofd',
		mime: 'application/ofd',
		content: zip,
	}]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'too-many-entries');
});

Deno.test('OFD：超大解压条目走 zip guard', async () => {
	const big = new Uint8Array(50 * 1024 * 1024 + 1);
	const zip = zipSync({ 'Doc_0/Pages/Page_0/Content.xml': big });
	const result = await extractAttachments([{
		filename: 'big.ofd',
		mime: 'application/ofd',
		content: zip,
	}]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'too-large-uncompressed');
});

Deno.test('普通 XML 不索引：unsupported-type', async () => {
	const result = await extractAttachments([{
		filename: 'config.xml',
		mime: 'application/xml',
		content: bytes('<config><item>value</item></config>'),
	}]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'unsupported-type');
});

Deno.test('PDF cMap 缺失：错误归类 cjk-font-missing', () => {
	assertEquals(
		classifyPdfError(
			new Error('missing bundled binary data: cMapUrl/UniJIS-UCS2-H.bcmap'),
		),
		'cjk-font-missing',
	);
});

Deno.test('DOCX：fflate 解压 + <w:t> 取文本', async () => {
	const result = await extractAttachments([{
		filename: 'invoice.docx',
		mime:
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		content: makeDocx('发票金额 39.63 元'),
	}]);
	assertStringIncludes(result[0].text ?? '', '发票金额 39.63 元');
});

Deno.test('XLSX：v0.3 暂停提取（unsupported-type + v0.3.1 说明）', async () => {
	const result = await extractAttachments([{
		filename: 'invoice.xlsx',
		mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		content: makeXlsx([
			['发票号', '金额'],
			['INV-1', 39.63],
		]),
	}]);
	assertEquals(ENABLE_XLSX, false);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'unsupported-type');
	assertStringIncludes(result[0].note ?? '', 'v0.3.1');
});

Deno.test('TXT：UTF-8 与 GB18030 都能正确解码', async () => {
	const utf8 = await extractAttachments([{
		filename: 'note.txt',
		mime: 'text/plain',
		content: bytes('发票金额 39.63 元'),
	}]);
	assertStringIncludes(utf8[0].text ?? '', '发票金额 39.63 元');

	const gb = await extractAttachments([{
		filename: 'gb.csv',
		mime: 'text/csv',
		content: GB18030_TEXT,
	}]);
	assertStringIncludes(gb[0].text ?? '', '发票金额 39.63 元');
});

Deno.test('RFC 2047 文件名解码 + 路径清洗', () => {
	assertEquals(decodeRfc2047('=?UTF-8?B?5Y+R56WoLnBkZg==?='), '发票.pdf');
	assertEquals(decodeRfc2047('=?GB18030?B?t6LGsb3wtu4=?='), '发票金额');
	assertEquals(decodeRfc2047('=?utf-8?Q?=E5=8F=91=E7=A5=A8?='), '发票');
	assertEquals(
		decodeRfc2047('=?UTF-8?B?5Y+R56WoLnBkZg==?= =?UTF-8?B?5Y+R56WoLnBkZg==?='),
		'发票.pdf发票.pdf',
	);
	assertEquals(sanitizeFilename('C:\\mail\\发票.pdf'), '发票.pdf');
	assertEquals(sanitizeFilename(''), 'attachment');
});

Deno.test('PDF 页数上限：只取前 10 页，第 11 页不入索引', async () => {
	const pages = Array.from({ length: 12 }, (_, index) => `PAGE-${index + 1}`);
	const result = await extractAttachments([{
		filename: 'multi-page.pdf',
		mime: 'application/pdf',
		content: makePdfPages(pages),
	}]);
	const text = result[0].text ?? '';
	assertStringIncludes(text, 'PAGE-10');
	assertEquals(text.includes('PAGE-11'), false);
});

Deno.test('PDF 文本预算：达到上限即停，不再读后续页', async () => {
	const result = await extractPdfText(
		makePdfPages(['ABCDEFGHIJ', 'SECOND-PAGE-SECRET']),
		10,
		5,
	);
	assertEquals((result.text ?? '').length <= 5, true);
	assertEquals((result.text ?? '').includes('SECOND-PAGE-SECRET'), false);
});

Deno.test('扫描版 PDF：无可提取文本 → scanned-pdf', async () => {
	const result = await extractAttachments([{
		filename: 'scan.pdf',
		mime: 'application/pdf',
		content: makePdf(''),
	}]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'scanned-pdf');
});

Deno.test('加密 PDF：PasswordException → encrypted-pdf，不中断整封', async () => {
	const result = await extractAttachments([
		{
			filename: 'secret.pdf',
			mime: 'application/pdf',
			content: makePdf('secret', { encrypted: true }),
		},
		{
			filename: 'note.txt',
			mime: 'text/plain',
			content: bytes('后续附件仍可提取'),
		},
	]);
	assertEquals(result[0].reason, 'encrypted-pdf');
	assertStringIncludes(result[1].text ?? '', '后续附件仍可提取');
});

Deno.test('大小限制：单附件 >10MiB、总量 >20MiB 都只跳过该附件', async () => {
	const tooLarge = await extractAttachments([{
		filename: 'big.txt',
		mime: 'text/plain',
		content: new Uint8Array(10 * 1024 * 1024 + 1),
	}]);
	assertEquals(tooLarge[0].reason, 'too-large-file');

	const eight = new Uint8Array(8 * 1024 * 1024).fill(0x41);
	const total = await extractAttachments([
		{ filename: 'a.txt', mime: 'text/plain', content: eight },
		{ filename: 'b.txt', mime: 'text/plain', content: eight },
		{ filename: 'c.txt', mime: 'text/plain', content: eight },
	]);
	assertEquals(total[0].skipped, undefined);
	assertEquals(total[2].reason, 'too-large-total');
});

Deno.test('ZIP 解压上限：伪造超大 DOCX entry → too-large-uncompressed', async () => {
	const docx = makeDocx('正常正文');
	const forged = forgeZipEntrySize(docx, 'word/document.xml', 60 * 1024 * 1024);
	const result = await extractAttachments([{
		filename: 'bomb.docx',
		mime:
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		content: forged,
	}]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'too-large-uncompressed');
});

Deno.test('ZIP 解压上限：XLSX 已禁用，伪造超大 entry 也不解析', async () => {
	const xlsx = makeXlsx([['发票号', '金额'], ['INV-1', 39.63]]);
	const forged = forgeZipEntrySize(
		xlsx,
		'xl/worksheets/sheet1.xml',
		60 * 1024 * 1024,
	);
	const result = await extractAttachments([{
		filename: 'bomb.xlsx',
		mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		content: forged,
	}]);
	assertEquals(result[0].skipped, true);
	assertEquals(result[0].reason, 'unsupported-type');
});

Deno.test('附件预算只计可提取类型：大内联图不挤掉文本附件', async () => {
	const result = await extractAttachments([
		{
			filename: 'inline.png',
			mime: 'image/png',
			content: new Uint8Array(15 * 1024 * 1024),
		},
		{
			filename: 'note.txt',
			mime: 'text/plain',
			content: bytes('A'.repeat(8 * 1024 * 1024)),
		},
	]);
	assertEquals(result[0].reason, 'unsupported-type');
	assertEquals(result[1].skipped, undefined);
	assertStringIncludes(result[1].text ?? '', 'A');
});

Deno.test('附件数量：最多尝试 3 个可支持附件', async () => {
	const parts = [1, 2, 3, 4].map((index) => ({
		filename: `note-${index}.txt`,
		mime: 'text/plain',
		content: bytes(`第 ${index} 个附件`),
	}));
	const result = await extractAttachments(parts);
	assertStringIncludes(result[0].text ?? '', '第 1 个附件');
	assertStringIncludes(result[2].text ?? '', '第 3 个附件');
	assertEquals(result[3].skipped, true);
	assertEquals(result[3].reason, 'attachment-limit');
});

Deno.test('不支持类型：图片/压缩包跳过并标原因', async () => {
	const result = await extractAttachments([
		{ filename: 'photo.png', mime: 'image/png', content: bytes('png') },
		{ filename: 'pack.zip', mime: 'application/zip', content: bytes('zip') },
	]);
	for (const item of result) {
		assertEquals(item.skipped, true);
		assertEquals(item.reason, 'unsupported-type');
	}
});

Deno.test('空文本/损坏文件：空文本 empty-text，损坏 DOCX extract-failed', async () => {
	const empty = await extractAttachments([{
		filename: 'empty.txt',
		mime: 'text/plain',
		content: bytes('   \n  '),
	}]);
	assertEquals(empty[0].reason, 'empty-text');

	const corrupt = await extractAttachments([{
		filename: 'broken.docx',
		mime:
			'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		content: new Uint8Array([1, 2, 3, 4]),
	}]);
	assertEquals(corrupt[0].skipped, true);
	assertEquals(corrupt[0].reason, 'extract-failed');
});

Deno.test('文本上限：单附件最多 20000 字符', async () => {
	const result = await extractAttachments([{
		filename: 'long.txt',
		mime: 'text/plain',
		content: bytes('x'.repeat(25_000)),
	}]);
	assertEquals(result[0].text?.length, 20_000);
});

Deno.test('类型判定：MIME 优先，octet-stream 按扩展名回退', () => {
	assertEquals(resolveAttachmentKind('application/pdf', 'a.pdf'), 'pdf');
	assertEquals(
		resolveAttachmentKind('application/octet-stream', 'a.docx'),
		'docx',
	);
	assertEquals(
		resolveAttachmentKind('application/octet-stream', 'a.xlsx'),
		'xlsx',
	);
	assertEquals(resolveAttachmentKind('text/plain', 'a.txt'), 'text');
	assertEquals(
		resolveAttachmentKind('application/vnd.ms-excel', 'a.csv'),
		'text',
	);
	assertEquals(
		resolveAttachmentKind('application/vnd.ms-excel', 'a.xls'),
		'xlsx',
	);
	assertEquals(resolveAttachmentKind('image/png', 'a.pdf'), null);
	assertEquals(resolveAttachmentKind('application/zip', 'a.pdf'), null);
});
