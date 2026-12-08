export type RedactionKind =
	| 'otp'
	| 'card'
	| 'id'
	| 'password'
	| 'account'
	| 'url-token';

export interface RedactionResult {
	text: string;
	redactions: RedactionKind[];
}

const OTP_CONTEXT =
	/((?:验证码|校验码|动态码|安全码|verification\s*code|security\s*code|one[-\s]?time\s*code|\botp\b|code)[^0-9\n\[\]]{0,16})(\d{4,8})(?!\d)/gi;
const CARDISH = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
const ID_NUMBER = /(?<!\d)\d{17}[\dXx](?!\d)/g;
const PASSWORD =
	/(密码|password|passcode|\bPIN\b|口令)([^:：\n]{0,8})[:：]\s*(\S{2,})/gi;
const ACCOUNT = /(账号|账户|account|卡号)([^0-9]{0,8})(\d{8,20})(?!\d)/gi;
const URL_SECRET_KEYS = new Set([
	'token',
	'code',
	'key',
	'sig',
	'signature',
	'auth',
	'access_token',
	'id_token',
	'session',
	'ticket',
	'verify',
	'verification',
	'otp',
	'password',
	'pwd',
]);
const URL_PATTERN = /https?:\/\/[^\s<>"'）)]+/gi;
const URL_SECRET_KEY_NAMES = [...URL_SECRET_KEYS]
	.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
	.join('|');
const NESTED_SECRET = new RegExp(`[?&](?:${URL_SECRET_KEY_NAMES})=`, 'i');
const ENCODED_SECRET = new RegExp(
	`%253[fF](?:${URL_SECRET_KEY_NAMES})%253[dD][^%&\\s]*`,
	'gi',
);
const ENCODED_SECRET_ONCE = new RegExp(
	`%3[fF](?:${URL_SECRET_KEY_NAMES})%3[dD][^%&\\s]*`,
	'gi',
);

function luhn(digits: string): boolean {
	let sum = 0;
	let double = false;
	for (let i = digits.length - 1; i >= 0; i--) {
		let value = Number(digits[i]);
		if (double) {
			value *= 2;
			if (value > 9) value -= 9;
		}
		sum += value;
		double = !double;
	}
	return sum % 10 === 0;
}

function maskLast4(digits: string): string {
	return `**** **** **** ${digits.slice(-4)}`;
}

/** 去掉链接里的一次性 token/code 等 query 值；其他参数保留。 */
export function redactUrlSecrets(text: string): {
	text: string;
	redacted: boolean;
} {
	let redacted = false;
	let value = String(text ?? '').replace(URL_PATTERN, (match) => {
		try {
			const url = new URL(match);
			let changed = false;
			for (const [key, entryValue] of [...url.searchParams.entries()]) {
				if (URL_SECRET_KEYS.has(key.toLowerCase())) {
					url.searchParams.delete(key);
					changed = true;
					continue;
				}
				let decoded: string;
				try {
					decoded = decodeURIComponent(entryValue);
				} catch {
					continue;
				}
				if (!decoded || !NESTED_SECRET.test(decoded)) continue;
				const nested = redactUrlSecrets(decoded);
				if (!nested.redacted) continue;
				url.searchParams.set(key, encodeURIComponent(nested.text));
				changed = true;
			}
			if (!changed) return match;
			redacted = true;
			return url.toString();
		} catch {
			return match;
		}
	});
	// 畸形/被空格拆开的 URL：对全文中这些 query key 做兜底。
	value = value.replace(
		/([?&])([A-Za-z0-9_-]+)=([^&#\s]*)/g,
		(full, prefix: string, key: string) => {
			if (!URL_SECRET_KEYS.has(key.toLowerCase())) return full;
			redacted = true;
			return `${prefix}${key}=***`;
		},
	);
	value = value.replace(ENCODED_SECRET, (match) => {
		redacted = true;
		return match.replace(/%253[dD][^%&\s]*$/i, '%253D***');
	});
	value = value.replace(ENCODED_SECRET_ONCE, (match) => {
		redacted = true;
		return match.replace(/%3[dD][^%&\s]*$/i, '%3D***');
	});
	return { text: value, redacted };
}

/**
 * 进入模板/索引前的敏感信息脱敏。只保留可判断类型的信息，不保留敏感值。
 * - OTP：只隐藏“验证码”上下文里的 4–8 位数字；
 * - 银行卡：13–19 位且 Luhn 通过（或紧邻“卡号/card”）；
 * - 身份证：18 位；密码/账户：值整体/后四位；
 * - URL：token/code/key/signature 等 query 值。
 */
export function redactSensitive(text: string): RedactionResult {
	const redactions = new Set<RedactionKind>();
	let value = String(text ?? '');

	value = value.replace(OTP_CONTEXT, (_match, prefix: string) => {
		redactions.add('otp');
		return `${prefix}[验证码已隐藏]`;
	});

	value = value.replace(ID_NUMBER, () => {
		redactions.add('id');
		return '[证件号已隐藏]';
	});

	value = value.replace(CARDISH, (match: string, offset: number) => {
		const digits = match.replace(/[ -]/g, '');
		const nearCard = /卡|card|银行卡|信用卡/i.test(
			value.slice(Math.max(0, offset - 24), offset),
		);
		if (
			digits.length >= 13 && digits.length <= 19 && (luhn(digits) || nearCard)
		) {
			redactions.add('card');
			return maskLast4(digits);
		}
		return match;
	});

	value = value.replace(
		ACCOUNT,
		(_match, prefix: string, gap: string, digits: string) => {
			redactions.add('account');
			return `${prefix}${gap}****${digits.slice(-4)}`;
		},
	);

	value = value.replace(
		PASSWORD,
		(_match, prefix: string, gap: string) => {
			redactions.add('password');
			return `${prefix}${gap}：[已隐藏]`;
		},
	);

	const urlResult = redactUrlSecrets(value);
	value = urlResult.text;
	if (urlResult.redacted) redactions.add('url-token');

	return { text: value, redactions: [...redactions] };
}

/** 验证码模板专用兜底：去掉任何 4–8 位连续数字（日期/金额字段另行保留）。 */
export function hideOtpDigits(text: string): string {
	return String(text ?? '').replace(
		/(?<![\d/.\-])\d{4,8}(?!\d)(?![年月日])(?![./-]\d)/g,
		'[验证码已隐藏]',
	);
}
