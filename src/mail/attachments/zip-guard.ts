/**
 * ZIP 解压防护：在真正解压前读取中央目录，限制单 entry 与总解压量。
 *
 * 附件来自不可信邮件，10MB 的压缩包可能声明 GB 级解压内容；fflate 的
 * filter 在解压前拿到 originalSize，可据此拒绝，避免 zip bomb。
 */
import { unzipSync } from 'fflate';

export const MAX_UNCOMPRESSED_ENTRY = 50 * 1024 * 1024;
export const MAX_UNCOMPRESSED_TOTAL = 50 * 1024 * 1024;
export const MAX_ENTRIES = 512;

export class UncompressedTooLargeError extends Error {
	constructor(message = 'uncompressed data exceeds limit') {
		super(message);
		this.name = 'UncompressedTooLargeError';
	}
}

export class TooManyZipEntriesError extends Error {
	constructor(message = 'zip entries exceed limit') {
		super(message);
		this.name = 'TooManyZipEntriesError';
	}
}

/**
 * 只读中央目录，不落任何 entry；超过单 entry/总量上限时抛
 * UncompressedTooLargeError。
 */
export function assertZipWithinLimits(bytes: Uint8Array): void {
	let total = 0;
	let entries = 0;
	let tooMany = false;
	let oversize: string | null = null;
	try {
		unzipSync(bytes, {
			filter: (file) => {
				entries += 1;
				if (entries > MAX_ENTRIES) {
					tooMany = true;
					return false;
				}
				if (
					file.originalSize > MAX_UNCOMPRESSED_ENTRY ||
					total + file.originalSize > MAX_UNCOMPRESSED_TOTAL
				) {
					oversize = file.name;
					return false;
				}
				total += file.originalSize;
				return false;
			},
		});
	} catch (error) {
		if (
			error instanceof UncompressedTooLargeError ||
			error instanceof TooManyZipEntriesError
		) throw error;
		throw error;
	}
	if (tooMany) {
		throw new TooManyZipEntriesError(
			`zip has more than ${MAX_ENTRIES} entries`,
		);
	}
	if (oversize) {
		throw new UncompressedTooLargeError(
			`${oversize} uncompressed size exceeds ${MAX_UNCOMPRESSED_ENTRY}`,
		);
	}
}

/** 是否 ZIP 魔数（PK\x03\x04）。 */
export function isZip(bytes: Uint8Array): boolean {
	return bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
		bytes[2] === 0x03 && bytes[3] === 0x04;
}
