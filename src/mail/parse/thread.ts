/**
 * 会话标识：从 References / In-Reply-To 取根 Message-ID，生成稳定 thread_id。
 *
 * 规则（topic#87 msg#11162）：
 * - 根 ID 优先取 References 第一条（最老的祖先），其次 In-Reply-To，最后本封 Message-ID；
 * - 都没有时回退「规范化主题 + 发件人域」，保证同一话题的独立邮件也能聚合；
 * - seed 包含账号 ID，同一 Message-ID 出现在不同账号时不会串会话；
 * - thread_id = sha-256(seed) 前 16 个十六进制字符；
 * - thread_subject = 去掉 Re:/Fwd:/回复:/转发: 等前缀后的主题，供会话父文档标题使用。
 */

export interface ThreadMetadata {
	thread_id: string;
	thread_subject?: string;
}

export interface ThreadInput {
	messageId?: string;
	inReplyTo?: string;
	references?: readonly string[];
	subject: string;
	fromAddress?: string;
	/** 账号 ID：同一 Message-ID 在不同账号下必须得到不同 thread_id。 */
	accountId?: string;
}

const SUBJECT_PREFIX = /^\s*(?:re|fwd|fw|回复|答复|转发|轉寄)\s*[:：]\s*/i;

/** 去掉主题里连续出现的前缀（Re: Fwd: 回复: …），并折叠空白。 */
export function stripThreadSubjectPrefixes(subject: string): string {
	let value = String(subject ?? '').replace(/\s+/g, ' ').trim();
	while (true) {
		const next = value.replace(SUBJECT_PREFIX, '').trim();
		if (next === value) return value;
		value = next;
	}
}

function normalizeMessageID(value: unknown): string {
	return String(value ?? '')
		.trim()
		.replace(/^<+/, '')
		.replace(/>+$/, '')
		.replace(/\s+/g, '')
		.toLowerCase();
}

function domainOf(address: string | undefined): string {
	const value = String(address ?? '').trim().toLowerCase();
	const at = value.lastIndexOf('@');
	return at >= 0 ? value.slice(at + 1).trim() : '';
}

async function sha256Hex16(value: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(value),
	);
	return Array.from(new Uint8Array(digest).slice(0, 8))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
}

/** 根 ID：References 最老的祖先 > In-Reply-To > 本封 Message-ID。 */
function rootMessageID(input: ThreadInput): string | undefined {
	for (const raw of input.references ?? []) {
		for (const part of String(raw ?? '').split(/\s+/)) {
			const id = normalizeMessageID(part);
			if (id) return id;
		}
	}
	const replyTo = normalizeMessageID(input.inReplyTo);
	if (replyTo) return replyTo;
	const own = normalizeMessageID(input.messageId);
	return own || undefined;
}

export async function buildThreadMetadata(
	input: ThreadInput,
): Promise<ThreadMetadata> {
	const threadSubject = stripThreadSubjectPrefixes(input.subject).slice(0, 200);
	const root = rootMessageID(input);
	const account = String(input.accountId ?? '').trim();
	const scope = `account:${account}`;
	const seed = root
		? `${scope}\nid:${root}`
		: `${scope}\nsubject:${threadSubject.toLowerCase()}\n${
			domainOf(input.fromAddress)
		}`;
	return {
		thread_id: await sha256Hex16(seed),
		...(threadSubject ? { thread_subject: threadSubject } : {}),
	};
}
