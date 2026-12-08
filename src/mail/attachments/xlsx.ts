/**
 * XLSX/XLS 文本提取：SheetJS 读取，每个工作表转 CSV 片段。
 *
 * 用 sheetRows 限制读取行数，避免超大表格把内存/文本撑爆；最终文本仍由
 * 调用方按 maxCharsPerAttachment 截断。
 */
import * as XLSX from 'xlsx';
import { normalizeExtractedText } from './text.ts';
import { assertZipWithinLimits, isZip } from './zip-guard.ts';

export function extractXlsxText(bytes: Uint8Array, maxRows = 500): string {
	// xlsx 是 zip：先读中央目录限制解压总量；旧 .xls 不是 zip，跳过该检查
	if (isZip(bytes)) assertZipWithinLimits(bytes);
	const workbook = XLSX.read(bytes, {
		type: 'array',
		cellDates: false,
		sheetRows: Math.max(1, maxRows),
	});
	const sections: string[] = [];
	for (const name of workbook.SheetNames) {
		const sheet = workbook.Sheets[name];
		if (!sheet) continue;
		const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
		if (csv.trim()) sections.push(`## ${name}\n${csv}`);
	}
	return normalizeExtractedText(sections.join('\n\n'));
}
