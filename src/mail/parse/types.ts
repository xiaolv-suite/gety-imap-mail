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
