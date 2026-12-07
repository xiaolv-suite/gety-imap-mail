/**
 * IMAP modified UTF-7（RFC 3501 §5.1.3）编解码，仅用于 fake-imap 与测试。
 * 规则：可打印 ASCII 原样；`&` → `&-`；其余 UTF-16BE 分段 base64（去 padding，`/`→`,`）包在 `&...-`。
 */

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/=+$/, '').replace(/\//g, ',');
}

function fromBase64(value: string): Uint8Array {
	const binary = atob(value.replace(/,/g, '/'));
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
	return out;
}

export function encodeMailbox(name: string): string {
	let out = '';
	let pending: number[] = [];
	const flush = () => {
		if (pending.length === 0) return;
		const bytes = new Uint8Array(pending.length * 2);
		pending.forEach((code, index) => {
			bytes[index * 2] = (code >> 8) & 0xff;
			bytes[index * 2 + 1] = code & 0xff;
		});
		out += `&${toBase64(bytes)}-`;
		pending = [];
	};
	for (const ch of name) {
		const code = ch.codePointAt(0)!;
		if (code >= 0x20 && code <= 0x7e) {
			flush();
			out += ch === '&' ? '&-' : ch;
		} else {
			if (code > 0xffff) {
				// 代理对：拆成两个 UTF-16 code unit
				const high = 0xd800 + ((code - 0x10000) >> 10);
				const low = 0xdc00 + ((code - 0x10000) & 0x3ff);
				pending.push(high, low);
			} else {
				pending.push(code);
			}
		}
	}
	flush();
	return out;
}

export function decodeMailbox(encoded: string): string {
	let out = '';
	for (let i = 0; i < encoded.length; i += 1) {
		const ch = encoded[i];
		if (ch !== '&') {
			out += ch;
			continue;
		}
		const end = encoded.indexOf('-', i + 1);
		if (end < 0) {
			out += '&';
			continue;
		}
		const token = encoded.slice(i + 1, end);
		if (token === '') {
			out += '&';
		} else {
			const bytes = fromBase64(token);
			const units: number[] = [];
			for (let j = 0; j + 1 < bytes.length; j += 2) {
				units.push((bytes[j] << 8) | bytes[j + 1]);
			}
			for (let j = 0; j < units.length; j += 1) {
				const unit = units[j];
				if (unit >= 0xd800 && unit <= 0xdbff && j + 1 < units.length) {
					const low = units[j + 1];
					if (low >= 0xdc00 && low <= 0xdfff) {
						out += String.fromCodePoint(
							0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00),
						);
						j += 1;
						continue;
					}
				}
				out += String.fromCharCode(unit);
			}
		}
		i = end;
	}
	return out;
}

export function isAsciiMailbox(name: string): boolean {
	return [...name].every((ch) => {
		const code = ch.codePointAt(0)!;
		return code >= 0x20 && code <= 0x7e;
	});
}
