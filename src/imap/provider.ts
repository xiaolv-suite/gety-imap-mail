/**
 * 服务商差异与文件夹名映射。
 *
 * 只保留同步必需的差异：ID 策略、XLIST、抓取批量、系统文件夹别名。
 */

export type ProviderId =
	| 'netease'
	| 'qq'
	| 'gmail'
	| 'icloud'
	| 'fastmail'
	| 'generic';

export interface ProviderProfile {
	id: ProviderId;
	/** 登录后是否必须发送 ID（失败即中止）。 */
	requireId: boolean;
	/** 是否建议发送 ID（失败忽略）。 */
	sendId: boolean;
	/** 是否用 XLIST 获取系统文件夹标志（QQ）。 */
	useXlist: boolean;
	/** 每批 FETCH 的邮件数。 */
	fetchBatch: number;
}

export interface ServerAddress {
	host: string;
	port: number;
}

const NETEASE_HOSTS = [
	'163.com',
	'126.com',
	'yeah.net',
	'188.com',
	'vip.163.com',
];
const QQ_HOSTS = ['qq.com', 'foxmail.com', 'exmail.qq.com'];
const GMAIL_HOSTS = ['gmail.com', 'googlemail.com', 'google.com'];
const ICLOUD_HOSTS = ['icloud.com', 'me.com', 'mac.com'];
const FASTMAIL_HOSTS = ['fastmail.com', 'fastmail.fm', 'messagingengine.com'];

/** `imap.163.com:993` → `{host, port}`；缺省端口 993。 */
export function parseServer(value: string): ServerAddress {
	const raw = String(value ?? '').trim();
	if (!raw) throw new Error('IMAP 服务器地址不能为空');
	const match = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw) ??
		/^([^:\s/]+)(?::(\d+))?$/.exec(raw);
	if (!match) {
		throw new Error(`IMAP 服务器地址格式应为 host:port：${raw}`);
	}
	const host = match[1].toLowerCase();
	const port = match[2] ? Number(match[2]) : 993;
	if (!Number.isInteger(port) || port < 1 || port > 65_535) {
		throw new Error(`IMAP 端口无效：${raw}`);
	}
	return { host, port };
}

export function profileFor(host: string): ProviderProfile {
	const name = host.toLowerCase();
	const is = (suffixes: string[]) =>
		suffixes.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));

	if (is(NETEASE_HOSTS)) {
		return {
			id: 'netease',
			requireId: true,
			sendId: true,
			useXlist: true,
			fetchBatch: 10,
		};
	}
	if (is(QQ_HOSTS)) {
		return {
			id: 'qq',
			requireId: false,
			sendId: true,
			useXlist: true,
			fetchBatch: 10,
		};
	}
	if (is(GMAIL_HOSTS)) {
		return {
			id: 'gmail',
			requireId: false,
			sendId: true,
			useXlist: false,
			fetchBatch: 20,
		};
	}
	if (is(ICLOUD_HOSTS)) {
		return {
			id: 'icloud',
			requireId: false,
			sendId: false,
			useXlist: false,
			fetchBatch: 20,
		};
	}
	if (is(FASTMAIL_HOSTS)) {
		return {
			id: 'fastmail',
			requireId: false,
			sendId: false,
			useXlist: false,
			fetchBatch: 20,
		};
	}
	return {
		id: 'generic',
		requireId: false,
		// 只在 post-auth CAPABILITY 广告 ID 时发送；未广告的服务器不发。
		sendId: true,
		useXlist: false,
		fetchBatch: 20,
	};
}

/** 系统文件夹角色 → 可能的名字（含 modified UTF-7 的 163 名称）。 */
const ROLE_ALIASES: Record<string, string[]> = {
	sent: ['已发送', '已发送邮件', 'Sent', 'Sent Messages', '&XfJT0ZAB-'],
	drafts: ['草稿箱', '草稿', 'Drafts'],
	trash: ['已删除', '已删除邮件', 'Deleted Messages', 'Trash'],
	junk: ['垃圾邮件', 'Junk', 'Spam'],
	archive: ['归档', '存档', 'Archive'],
	all: ['所有邮件', 'All Mail'],
};

const SPECIAL_USE_ROLE: Record<string, string> = {
	'\\inbox': 'inbox',
	'\\sent': 'sent',
	'\\drafts': 'drafts',
	'\\trash': 'trash',
	'\\junk': 'junk',
	'\\archive': 'archive',
	'\\all': 'all',
	'\\flagged': 'flagged',
};

export interface MailFolder {
	/** 服务器上的原始名（modified UTF-7），EXAMINE 时原样使用。 */
	wire: string;
	/** 解码后的显示名，用于配置匹配与报错。 */
	decoded: string;
	delimiter: string;
	flags: string[];
}

export function roleOf(folder: MailFolder): string | undefined {
	for (const flag of folder.flags) {
		const role = SPECIAL_USE_ROLE[flag.toLowerCase()];
		if (role) return role;
	}
	return undefined;
}

/**
 * 把配置里的文件夹名解析成服务器上的原始名。
 * 支持：服务器原名、UTF-7 解码名、系统文件夹别名（大小写不敏感）。
 */
export function resolveFolder(
	requested: string,
	folders: MailFolder[],
): MailFolder | undefined {
	const want = requested.trim();
	if (!want) return undefined;
	const lower = want.toLowerCase();
	const exact = folders.find((folder) =>
		folder.wire === want || folder.decoded === want
	);
	if (exact) return exact;
	const loose = folders.find((folder) =>
		folder.wire.toLowerCase() === lower ||
		folder.decoded.toLowerCase() === lower
	);
	if (loose) return loose;
	for (const [role, aliases] of Object.entries(ROLE_ALIASES)) {
		const names = [role, ...aliases].map((name) => name.toLowerCase());
		if (!names.includes(lower)) continue;
		const byRole = folders.find((folder) => roleOf(folder) === role);
		if (byRole) return byRole;
		const byName = folders.find((folder) => {
			const decoded = folder.decoded.toLowerCase();
			return aliases.some((alias) => alias.toLowerCase() === decoded);
		});
		if (byName) return byName;
	}
	return undefined;
}

/** RFC 3501 §5.1.3 modified UTF-7 → Unicode。 */
export function decodeModifiedUtf7(value: string): string {
	return value.replace(/&([^-]*)-/g, (_, base64: string) => {
		if (base64 === '') return '&';
		const normalized = base64.replace(/,/g, '/');
		const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
		try {
			const binary = atob(padded);
			let out = '';
			for (let i = 0; i + 1 < binary.length; i += 2) {
				out += String.fromCharCode(
					(binary.charCodeAt(i) << 8) | binary.charCodeAt(i + 1),
				);
			}
			return out;
		} catch {
			return `&${base64}-`;
		}
	});
}

/** Unicode → modified UTF-7（测试与将来配置归一化用）。 */
export function encodeModifiedUtf7(value: string): string {
	let out = '';
	let pending = '';
	const flush = () => {
		if (!pending) return;
		const bytes = new Uint8Array(pending.length * 2);
		for (let i = 0; i < pending.length; i += 1) {
			const code = pending.charCodeAt(i);
			bytes[i * 2] = code >> 8;
			bytes[i * 2 + 1] = code & 0xff;
		}
		let binary = '';
		for (const byte of bytes) binary += String.fromCharCode(byte);
		out += `&${btoa(binary).replace(/\//g, ',').replace(/=+$/, '')}-`;
		pending = '';
	};
	for (const char of value) {
		if (char === '&') {
			flush();
			out += '&-';
		} else if (char.charCodeAt(0) >= 0x20 && char.charCodeAt(0) <= 0x7e) {
			flush();
			out += char;
		} else {
			pending += char;
		}
	}
	flush();
	return out;
}
