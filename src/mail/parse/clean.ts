export interface CleanOptions {
	/** 引用剥离后正文短于此值则回退保留完整正文。 */
	quotedFallbackChars?: number;
	maxQuotedChars?: number;
	maxLineChars?: number;
}

export interface CleanedBody {
	body: string;
	quoted: string;
	signature: string;
	hasQuoted: boolean;
	bodyFromQuote: boolean;
	signatureStripped: boolean;
	originalLength: number;
}

const OUTLOOK_CN = /^-{2,}\s*原始邮件\s*-{2,}$/i;
const OUTLOOK_EN = /^-{2,}\s*Original Message\s*-{2,}$/i;
const GMAIL_ON = /^(?:On\s+.+wrote:|在\s*.+写道[:：])\s*$/i;
const HEADER_START = /^(?:From|发件人)\s*[:：]/i;
const HEADER_NEXT =
	/^(?:Sent|Date|发送时间|日期|To|收件人|Subject|主题)\s*[:：]/i;
const SIGNATURE_MARK = /^--\s?$/;
const SIGN_OFF =
	/^(?:best regards|kind regards|regards|thanks|thank you|此致|祝好|谢谢|顺颂商祺)[,，!！。\s]*$/i;
const CONTACT_HINT =
	/(?:电话|手机|tel|phone|邮箱|email|@|公司|地址|微信|www\.|https?:)/i;
const DISCLAIMER =
	/(?:保密声明|保密信息|免责声明|confidential|disclaimer|未经(?:授权|许可))/i;

function normalizedLines(text: string): string[] {
	return String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
}

/** 去 C0/C1 控制字符、NBSP、超长行；保留段落。 */
export function normalizeMarkdown(
	text: string,
	maxLineChars = 4000,
): string {
	let value = String(text ?? '')
		.replace(/\r\n?/g, '\n')
		.replace(/\u00a0/g, ' ')
		// deno-lint-ignore no-control-regex
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '');
	value = value.replace(/\n{3,}/g, '\n\n');
	const linked = value.split('\n').flatMap((line) =>
		wrapLine(line, maxLineChars)
	);
	return linked.join('\n').trim();
}

function wrapLine(line: string, max: number): string[] {
	if (max <= 0 || line.length <= max) return [line];
	const out: string[] = [];
	let rest = line;
	while (rest.length > max) {
		let cut = rest.lastIndexOf(' ', max);
		if (cut < max * 0.5) cut = max;
		out.push(rest.slice(0, cut).trimEnd());
		rest = rest.slice(cut).trimStart();
	}
	if (rest) out.push(rest);
	return out;
}

function isQuoteStart(lines: string[], index: number): boolean {
	const line = lines[index].trim();
	if (OUTLOOK_CN.test(line) || OUTLOOK_EN.test(line) || GMAIL_ON.test(line)) {
		return true;
	}
	if (HEADER_START.test(line)) {
		const next = lines.slice(index + 1, index + 4).map((l) => l.trim());
		if (next.filter((l) => HEADER_NEXT.test(l)).length >= 2) return true;
	}
	if (
		/^>/.test(line) && (index === 0 || !lines[index - 1].trim()) &&
		/^>/.test((lines[index + 1] ?? '').trim())
	) {
		return true;
	}
	return false;
}

function findSignatureStart(lines: string[], scan = 20): number {
	const start = Math.max(0, lines.length - scan);
	for (let i = start; i < lines.length; i++) {
		if (SIGNATURE_MARK.test(lines[i].trim())) return i;
	}
	const signStart = Math.max(0, lines.length - 12);
	for (let i = signStart; i < lines.length; i++) {
		if (!SIGN_OFF.test(lines[i].trim())) continue;
		const tail = lines.slice(i + 1).filter((l) => l.trim());
		if (tail.length === 0) continue;
		if (tail.length <= 8 && tail.some((l) => CONTACT_HINT.test(l))) {
			return i;
		}
	}
	return -1;
}

function stripDisclaimer(lines: string[]): string[] {
	const start = Math.max(0, lines.length - 15);
	for (let i = start; i < lines.length; i++) {
		const line = lines[i].trim();
		if (line.length > 80 && DISCLAIMER.test(line)) {
			return lines.slice(0, i);
		}
	}
	return lines;
}

function splitSignature(
	lines: string[],
): { lines: string[]; signature: string } {
	const index = findSignatureStart(lines);
	if (index < 0) return { lines, signature: '' };
	return {
		lines: lines.slice(0, index),
		signature: lines.slice(index).join('\n').trim(),
	};
}

/**
 * 正文清洗：引用回复与签名分离。默认 content 只保留新内容；
 * 若剥离后正文过短，由调用方回退到完整正文（这里返回 body/quoted 供判断）。
 */
export function splitQuotedAndSignature(
	text: string,
	options: CleanOptions = {},
): CleanedBody {
	const raw = String(text ?? '');
	const lines = stripDisclaimer(normalizedLines(raw));
	let quoteAt = -1;
	for (let i = 0; i < lines.length; i++) {
		if (isQuoteStart(lines, i)) {
			quoteAt = i;
			break;
		}
	}
	let bodyLines = quoteAt >= 0 ? lines.slice(0, quoteAt) : [...lines];
	let quotedLines = quoteAt >= 0 ? lines.slice(quoteAt) : [];
	const bodySig = splitSignature(bodyLines);
	bodyLines = bodySig.lines;
	let signature = bodySig.signature;
	if (!signature && quotedLines.length > 0) {
		const quotedSig = splitSignature(quotedLines);
		quotedLines = quotedSig.lines;
		signature = quotedSig.signature;
	}
	const body = bodyLines.join('\n').trim();
	const quoted = normalizeMarkdown(quotedLines.join('\n'), 4000).slice(
		0,
		options.maxQuotedChars ?? 20_000,
	);
	const fallback = options.quotedFallbackChars ?? 40;
	const bodyFromQuote = body.length < fallback && quoted.length > 0;
	return {
		body,
		quoted,
		signature,
		hasQuoted: quoted.length > 0,
		bodyFromQuote,
		signatureStripped: signature.length > 0,
		originalLength: raw.length,
	};
}

/** 去掉 Re:/Fwd:/回复:/转发: 等前缀（可重复、带 [n]）。 */
export function stripSubjectPrefixes(subject: string): string {
	let value = String(subject ?? '').replace(/\s+/g, ' ').trim();
	const prefix = /^(?:re|fwd|fw|回复|答复|转发)\s*(?:\[\d+\])?\s*[:：]\s*/i;
	for (let i = 0; i < 8; i++) {
		const next = value.replace(prefix, '').trim();
		if (next === value) break;
		value = next;
	}
	return value;
}

export function buildEmailTitle(
	subject: string,
	from: { name?: string; address?: string } | undefined,
	date?: string,
): string {
	const cleanSubject = stripSubjectPrefixes(subject) || '(无主题)';
	const who = (from?.name || from?.address || '未知发件人').trim();
	const day = date && !Number.isNaN(Date.parse(date))
		? new Date(date).toISOString().slice(0, 10)
		: '未知日期';
	return `${cleanSubject.slice(0, 80)} · ${who.slice(0, 40)} · ${day}`.slice(
		0,
		120,
	);
}

export function truncateText(
	text: string,
	maxChars: number,
): { text: string; truncated: boolean } {
	if (maxChars <= 0 || text.length <= maxChars) {
		return { text, truncated: false };
	}
	return { text: text.slice(0, maxChars).trimEnd(), truncated: true };
}
