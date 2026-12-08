/**
 * 邮件附件文本提取的输入/输出契约。
 *
 * 该模块只处理「附件字节 → 可索引文本」，不依赖 IMAP、不读写文件、
 * 不接入主流程；由调用方把 MIME 解析后的附件字节传进来。
 */

/** MIME 解析后的单个附件（content 为原始字节，不含 base64 编码）。 */
export interface AttachmentPart {
	/** 原始文件名（可含 RFC 2047 编码字，提取时会解码） */
	filename: string;
	/** MIME 类型，可带参数（如 `text/plain; charset=gb18030`） */
	mime: string;
	/** 附件原始字节 */
	content: Uint8Array;
	/** 可选：MIME disposition（inline/attachment），仅用于诊断 */
	disposition?: string;
	/** 可选：内联图片的 Content-ID */
	cid?: string;
}

export interface ExtractAttachmentsOptions {
	/** 最多尝试提取的附件数，默认 3 */
	maxAttachments?: number;
	/** 单附件大小上限，默认 10 MiB */
	maxFileBytes?: number;
	/** 单邮件附件总量上限，默认 20 MiB */
	maxTotalBytes?: number;
	/** 单个附件输出文本上限，默认 20000 字符 */
	maxCharsPerAttachment?: number;
	/** PDF 最多解析页数，默认 10 页 */
	maxPdfPages?: number;
	/** 单个附件提取超时，默认 10000 ms */
	timeoutMs?: number;
}

export type AttachmentSkipReason =
	/** 附件为空 */
	| 'empty'
	/** 单附件超过 maxFileBytes */
	| 'too-large-file'
	/** 单邮件附件总量超过 maxTotalBytes */
	| 'too-large-total'
	/** 压缩附件解压后超过上限（zip bomb 防护） */
	| 'too-large-uncompressed'
	/** 压缩附件条目数超过上限（海量小条目 DoS 防护） */
	| 'too-many-entries'
	/** 超过 maxAttachments（已尝试提取的附件数） */
	| 'attachment-limit'
	/** 类型不支持（图片/压缩包/PPTX/旧 DOC 等） */
	| 'unsupported-type'
	/** PDF 无可提取文本（扫描件/纯图片页） */
	| 'scanned-pdf'
	/** PDF 已加密 */
	| 'encrypted-pdf'
	/** PDF 中文 CID 字体缺少 cMap/字体数据 */
	| 'cjk-font-missing'
	/** 同一封邮件已有 XML 发票，PDF 仅保留附件名 */
	| 'xml-preferred'
	/** 解析成功但没有文本 */
	| 'empty-text'
	/** 提取超时 */
	| 'timeout'
	/** 解析失败（损坏/格式异常） */
	| 'extract-failed';

export interface ExtractedAttachment {
	filename: string;
	mime: string;
	size: number;
	/** 提取出的可索引文本（已按 maxCharsPerAttachment 截断） */
	text?: string;
	/** 可选的人类可读说明（如功能暂时禁用） */
	note?: string;
	skipped?: boolean;
	reason?: AttachmentSkipReason;
}
