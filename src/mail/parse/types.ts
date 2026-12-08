export interface EmailAddress {
	name: string;
	address: string;
}

export interface AttachmentMeta {
	filename: string;
	mime: string;
	size: number;
	disposition?: string;
	cid?: string;
}

export interface ParseContext {
	folder?: string;
	uid?: number;
	uidValidity?: string | number;
	accountId?: string;
	/** 默认从 content 剥离引用，仅索引新内容。 */
	stripQuoted?: boolean;
	/** 引用剥离后正文短于此值则回退保留完整正文。 */
	quotedFallbackChars?: number;
	maxRawBytes?: number;
	maxContentChars?: number;
	/** 保留图片的 alt 占位（默认 false，直接删除图片）。 */
	keepImageAlt?: boolean;
	/** 最多保留多少个图片占位，默认 10。 */
	maxImageCount?: number;
}

export interface EmailMetadata {
	message_id?: string;
	in_reply_to?: string;
	references: string[];
	from?: EmailAddress;
	to: EmailAddress[];
	cc: EmailAddress[];
	subject: string;
	date?: string;
	folder?: string;
	uid?: number;
	uid_validity?: string;
	account_id?: string;
	has_quoted: boolean;
	signature_stripped: boolean;
	original_length: number;
	attachments: AttachmentMeta[];
	truncated: boolean;
	warnings: string[];
	/** 稳定会话 ID（sha-256 前 16 hex）；parseEmail 写入。 */
	thread_id?: string;
	/** 去掉 Re:/Fwd:/回复:/转发: 前缀后的会话主题；parseEmail 写入。 */
	thread_subject?: string;
	/** 以下结构化字段由 renderEmail 从模板抽取结果写入，抽不到则不出现。 */
	merchant?: string;
	amount?: string;
	currency?: string;
	order_id?: string;
	tracking_no?: string;
	due_date?: string;
	invoice_no?: string;
}

export interface ParsedEmail {
	title: string;
	content: string;
	metadata: EmailMetadata;
}

export class EmailParseError extends Error {
	constructor(message: string, readonly code: string) {
		super(message);
		this.name = 'EmailParseError';
	}
}
