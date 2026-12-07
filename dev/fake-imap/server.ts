import { decodeMailbox, encodeMailbox } from './utf7.ts';

/**
 * 最小假 IMAP 服务器（仅测试/开发用）。
 *
 * 支持连接器增量同步所需的最小命令集：
 *   CAPABILITY / NOOP / LOGOUT / ID / LOGIN / AUTHENTICATE PLAIN
 *   SELECT / EXAMINE / UID SEARCH (ALL|SINCE|UID|UNSEEN|DELETED)
 *   UID FETCH (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[])
 *
 * 只读约束由连接器保证（本服务器不实现 STORE/EXPUNGE/APPEND 等写命令）；
 * 测试通过宿主 API append/expunge/move/bumpUidValidity 修改内存邮箱。
 */

export interface FakeMessage {
	uid: number;
	flags: string[];
	internalDate: Date;
	raw: Uint8Array;
	/** 仅影响 FETCH 的 RFC822.SIZE，用于构造超大邮件 stub 场景。 */
	advertisedSize?: number;
}

export interface FakeFolderSpec {
	name: string;
	specialUse?: string[];
}

export interface FakeFolder {
	name: string;
	uidValidity: number;
	uidNext: number;
	messages: Map<number, FakeMessage>;
	/** RFC 6154 SPECIAL-USE 属性（\Inbox/\Sent/\Archive/...）。 */
	specialUse: string[];
}

export interface FakeImapOptions {
	username?: string;
	password?: string;
	/** 初始文件夹；默认 INBOX。字符串或带 SPECIAL-USE 的配置。 */
	folders?: (string | FakeFolderSpec)[];
	/** 传入证书/私钥则用 TLS 监听。 */
	tls?: { cert: string; key: string };
	/** 每连接命令数超过阈值后返回 NO [LIMIT]；rejectFor 指定拒绝多少次（默认 1）。 */
	rateLimit?: { afterCommands: number; rejectFor?: number; message?: string };
	/** 每条命令处理前延迟，用于取消/超时测试。 */
	commandDelayMs?: number;
	capabilities?: string[];
	/** 测试钩子：收到命令时回调（原始行）。 */
	onCommand?: (line: string) => void;
	/** 测试用数据目录（连接器 dataDir 的替身）。 */
	dataDir?: string;
	/** 163/126 模式：LOGIN 后未收到 ID 时 SELECT 返回 NO [Unsafe Login]。 */
	requireId?: boolean;
}

export interface FakeImapServer {
	hostname: string;
	port: number;
	folders: Map<string, FakeFolder>;
	/** 测试用数据目录（连接器 dataDir 的替身）。 */
	dataDir: string;
	/** 所有连接的命令日志（跨连接）。 */
	commands: string[];
	append(
		folder: string,
		raw: string | Uint8Array,
		options?: {
			flags?: string[];
			internalDate?: Date;
			advertisedSize?: number;
		},
	): number;
	expunge(folder: string, uid: number): boolean;
	move(folder: string, uid: number, toFolder: string): number | null;
	bumpUidValidity(folder: string, nextValidity?: number): number;
	close(): Promise<void>;
}

const encoder = new TextEncoder();

/** 命令里的 mailbox 可能是 modified UTF-7，也可能已是 Unicode；统一成内部 key。 */
function canonicalMailbox(raw: string): string {
	return raw.includes('&') ? decodeMailbox(raw) : raw;
}

function toBytes(raw: string | Uint8Array): Uint8Array {
	return typeof raw === 'string' ? encoder.encode(raw) : raw;
}

function defaultSpecialUse(name: string): string[] {
	const lower = name.toLowerCase();
	if (lower === 'inbox') return ['\\Inbox'];
	if (/sent|已发送|已寄出/i.test(name)) return ['\\Sent'];
	if (/archive|归档/i.test(name)) return ['\\Archive'];
	if (/trash|deleted|已删除|废纸/i.test(name)) return ['\\Trash'];
	if (/junk|spam|垃圾/i.test(name)) return ['\\Junk'];
	if (/draft|草稿/i.test(name)) return ['\\Drafts'];
	if (/all mail|所有邮件/i.test(name)) return ['\\All'];
	return [];
}

function createFolder(
	name: string,
	uidValidity = 1,
	specialUse?: string[],
): FakeFolder {
	return {
		name,
		uidValidity,
		uidNext: 1,
		messages: new Map(),
		specialUse: specialUse ?? defaultSpecialUse(name),
	};
}

function parseQuoted(
	input: string,
	start = 0,
): { value: string; next: number } | null {
	if (input[start] !== '"') return null;
	let value = '';
	for (let i = start + 1; i < input.length; i += 1) {
		const ch = input[i];
		if (ch === '\\') {
			value += input[i + 1] ?? '';
			i += 1;
			continue;
		}
		if (ch === '"') return { value, next: i + 1 };
		value += ch;
	}
	return null;
}

function parseToken(
	input: string,
	start = 0,
): { value: string; next: number } | null {
	let i = start;
	while (i < input.length && /\s/.test(input[i])) i += 1;
	if (i >= input.length) return null;
	if (input[i] === '"') return parseQuoted(input, i);
	const begin = i;
	while (i < input.length && !/\s/.test(input[i])) i += 1;
	return { value: input.slice(begin, i), next: i };
}

function parseUidSet(value: string, maxUid: number): Set<number> {
	const out = new Set<number>();
	for (const part of value.split(',')) {
		const piece = part.trim();
		if (!piece) continue;
		const [a, b] = piece.split(':');
		const parseOne = (
			raw: string,
		): number => (raw === '*' ? maxUid : Number(raw));
		const from = parseOne(a);
		const to = b === undefined ? from : parseOne(b);
		if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) continue;
		const lo = Math.max(1, Math.min(from, to));
		const hi = Math.min(maxUid, Math.max(from, to));
		for (let uid = lo; uid <= hi; uid += 1) out.add(uid);
	}
	return out;
}

function internalDate(date: Date): string {
	const months = [
		'Jan',
		'Feb',
		'Mar',
		'Apr',
		'May',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Oct',
		'Nov',
		'Dec',
	];
	const p = (n: number) => String(n).padStart(2, '0');
	return `${p(date.getUTCDate())}-${
		months[date.getUTCMonth()]
	}-${date.getUTCFullYear()} ${p(date.getUTCHours())}:${
		p(date.getUTCMinutes())
	}:${p(date.getUTCSeconds())} +0000`;
}

function parseSearchDate(value: string): Date | null {
	const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(value);
	if (!match) return null;
	const months = [
		'jan',
		'feb',
		'mar',
		'apr',
		'may',
		'jun',
		'jul',
		'aug',
		'sep',
		'oct',
		'nov',
		'dec',
	];
	const month = months.indexOf(match[2].toLowerCase());
	if (month < 0) return null;
	return new Date(Date.UTC(Number(match[3]), month, Number(match[1])));
}

class Connection {
	private buffer = '';
	private closed = false;
	private selected: FakeFolder | null = null;
	private commandCount = 0;
	private rateRejected = 0;
	private authenticated = false;
	private idReceived = false;

	constructor(
		private readonly conn: Deno.Conn,
		private readonly opts: FakeImapOptions,
		private readonly folders: Map<string, FakeFolder>,
		private readonly commands: string[],
	) {}

	async run(): Promise<void> {
		try {
			await this.write(
				`* OK [CAPABILITY ${this.capabilityText()}] fake-imap ready\r\n`,
			);
			while (!this.closed) {
				const line = await this.readLine();
				if (line === null) break;
				this.opts.onCommand?.(line);
				this.commands.push(line);
				if (this.opts.commandDelayMs) await sleep(this.opts.commandDelayMs);
				if (await this.handle(line)) continue;
			}
		} catch {
			/* connection reset */
		} finally {
			try {
				this.conn.close();
			} catch { /* ignore */ }
		}
	}

	private capabilityText(): string {
		return (this.opts.capabilities ??
			['IMAP4rev1', 'UIDPLUS', 'MOVE', 'ID', 'AUTH=PLAIN']).join(' ');
	}

	private async write(text: string): Promise<void> {
		await this.conn.write(encoder.encode(text));
	}

	private async readLine(): Promise<string | null> {
		while (true) {
			const idx = this.buffer.indexOf('\r\n');
			if (idx >= 0) {
				const line = this.buffer.slice(0, idx);
				this.buffer = this.buffer.slice(idx + 2);
				return line;
			}
			const chunk = new Uint8Array(8192);
			const read = await this.conn.read(chunk);
			if (read === null) return null;
			this.buffer += new TextDecoder().decode(chunk.subarray(0, read));
			if (this.buffer.length > 1_000_000) {
				throw new Error('fake-imap: command too large');
			}
		}
	}

	/** 返回 true 表示继续，false 表示结束连接。 */
	private async handle(line: string): Promise<boolean> {
		const space = line.indexOf(' ');
		const tag = space < 0 ? line : line.slice(0, space);
		const rest = space < 0 ? '' : line.slice(space + 1);
		if (!tag) return true;

		this.commandCount += 1;
		const limit = this.opts.rateLimit;
		if (limit && this.commandCount > limit.afterCommands) {
			const rejectFor = limit.rejectFor ?? 1;
			if (this.rateRejected < rejectFor) {
				this.rateRejected += 1;
				await this.write(
					`${tag} NO [LIMIT] ${limit.message ?? 'fake-imap rate limit'}\r\n`,
				);
				return true;
			}
		}

		if (/^CAPABILITY$/i.test(rest)) {
			await this.write(
				`* CAPABILITY ${this.capabilityText()}\r\n${tag} OK CAPABILITY completed\r\n`,
			);
			return true;
		}
		if (/^NOOP$/i.test(rest)) {
			await this.write(`${tag} OK NOOP completed\r\n`);
			return true;
		}
		if (/^LOGOUT$/i.test(rest)) {
			await this.write(
				`* BYE fake-imap logging out\r\n${tag} OK LOGOUT completed\r\n`,
			);
			this.closed = true;
			return false;
		}
		if (/^ID\b/i.test(rest)) {
			this.idReceived = true;
			await this.write(
				`* ID ("name" "fake-imap")\r\n${tag} OK ID completed\r\n`,
			);
			return true;
		}
		if (/^LOGIN\b/i.test(rest)) {
			const user = parseToken(rest, 5);
			const pass = user ? parseToken(rest, user.next) : null;
			if (user && pass && this.credentialsOk(user.value, pass.value)) {
				this.authenticated = true;
				await this.write(`${tag} OK LOGIN completed\r\n`);
			} else {
				await this.write(
					`${tag} NO [AUTHENTICATIONFAILED] invalid credentials\r\n`,
				);
			}
			return true;
		}
		if (/^AUTHENTICATE\s+PLAIN$/i.test(rest)) {
			await this.write('+ \r\n');
			const payload = await this.readLine();
			if (payload === null) return false;
			const decoded = atob(payload.trim());
			const parts = decoded.split('\0');
			const user = parts.length >= 3 ? parts[parts.length - 2] : '';
			const pass = parts.length >= 3 ? parts[parts.length - 1] : '';
			if (this.credentialsOk(user, pass)) {
				this.authenticated = true;
				await this.write(`${tag} OK AUTHENTICATE completed\r\n`);
			} else {
				await this.write(
					`${tag} NO [AUTHENTICATIONFAILED] invalid credentials\r\n`,
				);
			}
			return true;
		}
		const listMatch = /^(LIST|XLIST)\s+(.+)$/i.exec(rest);
		if (listMatch) {
			const args = listMatch[2].trim();
			const patternToken = parseToken(args, parseToken(args)?.next ?? 0);
			const pattern = patternToken?.value ?? '*';
			const names = [...this.folders.keys()].sort();
			for (const name of names) {
				if (
					pattern !== '*' && pattern !== '%' &&
					!name.startsWith(pattern.replace(/\*$/, ''))
				) continue;
				const folder = this.folders.get(name)!;
				const attrs = [...new Set([...folder.specialUse, '\\HasNoChildren'])];
				await this.write(
					`* ${listMatch[1].toUpperCase()} (${attrs.join(' ')}) "/" "${
						encodeMailbox(name)
					}"\r\n`,
				);
			}
			await this.write(`${tag} OK ${listMatch[1].toUpperCase()} completed\r\n`);
			return true;
		}
		const selectMatch = /^(SELECT|EXAMINE)\s+(.+)$/i.exec(rest);
		if (selectMatch) {
			if (!this.authenticated) {
				await this.write(`${tag} NO [AUTHENTICATIONFAILED] login first\r\n`);
				return true;
			}
			if (this.opts.requireId && (!this.authenticated || !this.idReceived)) {
				await this.write(
					`${tag} NO [Unsafe Login] ID command required first\r\n`,
				);
				return true;
			}
			const name = canonicalMailbox(parseToken(selectMatch[2])?.value ?? '');
			const folder = this.folders.get(name);
			if (!folder) {
				await this.write(`${tag} NO [NONEXISTENT] mailbox not found\r\n`);
				return true;
			}
			this.selected = folder;
			const sorted = [...folder.messages.values()].sort((a, b) =>
				a.uid - b.uid
			);
			await this.write(
				`* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n` +
					`* ${sorted.length} EXISTS\r\n` +
					`* 0 RECENT\r\n` +
					`* OK [UIDVALIDITY ${folder.uidValidity}] UIDVALIDITY\r\n` +
					`* OK [UIDNEXT ${folder.uidNext}] UIDNEXT\r\n` +
					`* OK [PERMANENTFLAGS (\\Seen \\Deleted)] PERMANENTFLAGS\r\n` +
					`${tag} OK [${
						selectMatch[1].toUpperCase() === 'EXAMINE'
							? 'READ-ONLY'
							: 'READ-WRITE'
					}] ${selectMatch[1].toUpperCase()} completed\r\n`,
			);
			return true;
		}

		const uidMatch = /^UID\s+(SEARCH|FETCH)\b(.*)$/i.exec(rest);
		if (uidMatch) {
			if (!this.selected) {
				await this.write(`${tag} BAD no mailbox selected\r\n`);
				return true;
			}
			if (/^SEARCH$/i.test(uidMatch[1])) {
				const uids = this.search(uidMatch[2] ?? '');
				await this.write(
					`* SEARCH${
						uids.length ? ' ' + uids.join(' ') : ''
					}\r\n${tag} OK SEARCH completed\r\n`,
				);
				return true;
			}
			await this.fetch(tag, uidMatch[2] ?? '');
			return true;
		}

		await this.write(`${tag} BAD unsupported command\r\n`);
		return true;
	}

	private credentialsOk(user: string, pass: string): boolean {
		return user === (this.opts.username ?? 'test@example.com') &&
			pass === (this.opts.password ?? 'test-token');
	}

	private search(rawCriteria: string): number[] {
		const folder = this.selected!;
		const all = [...folder.messages.values()].sort((a, b) => a.uid - b.uid);
		let criteria = rawCriteria.trim();
		if (!criteria || /^ALL$/i.test(criteria)) return all.map((m) => m.uid);

		let result = all;
		let uidSet: Set<number> | null = null;
		let since: Date | null = null;
		let unseen = false;
		let deleted = false;

		const uidMatch = /\bUID\s+([0-9*:,]+)/i.exec(criteria);
		if (uidMatch) {
			const maxUid = all.length ? all[all.length - 1].uid : 0;
			uidSet = parseUidSet(uidMatch[1], maxUid);
			criteria = criteria.replace(uidMatch[0], ' ');
		}
		const sinceMatch = /\bSINCE\s+([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i.exec(
			criteria,
		);
		if (sinceMatch) {
			since = parseSearchDate(sinceMatch[1]);
			criteria = criteria.replace(sinceMatch[0], ' ');
		}
		if (/\bUNSEEN\b/i.test(criteria)) unseen = true;
		if (/\bDELETED\b/i.test(criteria)) deleted = true;

		result = result.filter((m) => {
			if (uidSet && !uidSet.has(m.uid)) return false;
			if (since && m.internalDate.getTime() < since.getTime()) return false;
			if (unseen && m.flags.some((f) => f.toLowerCase() === '\\seen')) {
				return false;
			}
			if (deleted && !m.flags.some((f) => f.toLowerCase() === '\\deleted')) {
				return false;
			}
			return true;
		});
		return result.map((m) => m.uid);
	}

	private async fetch(tag: string, rawArgs: string): Promise<void> {
		const folder = this.selected!;
		const all = [...folder.messages.values()].sort((a, b) => a.uid - b.uid);
		const maxUid = all.length ? all[all.length - 1].uid : 0;
		const setToken = parseToken(rawArgs);
		if (!setToken) {
			await this.write(`${tag} BAD missing UID set\r\n`);
			return;
		}
		const set = parseUidSet(setToken.value, maxUid);
		const items = rawArgs.slice(setToken.next);
		const wantBody = /BODY(\.PEEK)?\[\]/i.test(items);
		const wantHeader = !wantBody && /BODY(\.PEEK)?\[HEADER/i.test(items);
		for (let i = 0; i < all.length; i += 1) {
			const message = all[i];
			if (!set.has(message.uid)) continue;
			const flags = message.flags.length
				? `FLAGS (${message.flags.join(' ')})`
				: 'FLAGS ()';
			const body = `UID ${message.uid} ${flags} INTERNALDATE "${
				internalDate(message.internalDate)
			}" RFC822.SIZE ${message.advertisedSize ?? message.raw.byteLength}`;
			if (!wantBody && !wantHeader) {
				await this.write(`* ${i + 1} FETCH (${body})\r\n`);
				continue;
			}
			const payload = wantBody ? message.raw : headerBytes(message.raw);
			const label = wantBody ? 'BODY[]' : 'BODY[HEADER]';
			await this.write(
				`* ${i + 1} FETCH (${body} ${label} {${payload.byteLength}}\r\n`,
			);
			await this.conn.write(payload);
			await this.write(')\r\n');
		}
		await this.write(`${tag} OK FETCH completed\r\n`);
	}
}

function headerBytes(raw: Uint8Array): Uint8Array {
	for (let i = 0; i + 3 < raw.length; i += 1) {
		if (
			raw[i] === 0x0d && raw[i + 1] === 0x0a && raw[i + 2] === 0x0d &&
			raw[i + 3] === 0x0a
		) {
			return raw.slice(0, i + 4);
		}
		if (raw[i] === 0x0a && raw[i + 1] === 0x0a) return raw.slice(0, i + 2);
	}
	return raw;
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export function startFakeImap(
	options: FakeImapOptions = {},
): Promise<FakeImapServer> {
	const folders = new Map<string, FakeFolder>();
	for (const spec of options.folders ?? ['INBOX']) {
		const name = canonicalMailbox(typeof spec === 'string' ? spec : spec.name);
		folders.set(
			name,
			createFolder(
				name,
				1,
				typeof spec === 'string' ? undefined : spec.specialUse,
			),
		);
	}
	const commands: string[] = [];
	const connections = new Set<Deno.Conn>();
	const listener = options.tls
		? Deno.listenTls({
			hostname: '127.0.0.1',
			port: 0,
			cert: options.tls.cert,
			key: options.tls.key,
		})
		: Deno.listen({ hostname: '127.0.0.1', port: 0 });
	const port = (listener.addr as Deno.NetAddr).port;
	let closing = false;

	const acceptLoop = async () => {
		while (!closing) {
			try {
				const conn = await listener.accept();
				connections.add(conn);
				void new Connection(conn, options, folders, commands).run().finally(
					() => connections.delete(conn),
				);
			} catch {
				if (!closing) continue;
				break;
			}
		}
	};
	void acceptLoop();

	const ensureFolder = (rawName: string): FakeFolder => {
		const name = canonicalMailbox(rawName);
		let folder = folders.get(name);
		if (!folder) {
			folder = createFolder(name);
			folders.set(name, folder);
		}
		return folder;
	};

	const server: FakeImapServer = {
		hostname: '127.0.0.1',
		port,
		folders,
		dataDir: options.dataDir ?? '',
		commands,
		append(folderName, raw, appendOptions = {}) {
			const folder = ensureFolder(folderName);
			const uid = folder.uidNext;
			folder.uidNext += 1;
			folder.messages.set(uid, {
				uid,
				flags: appendOptions.flags ?? [],
				internalDate: appendOptions.internalDate ?? new Date(),
				raw: toBytes(raw),
				advertisedSize: appendOptions.advertisedSize,
			});
			return uid;
		},
		expunge(folderName, uid) {
			const folder = ensureFolder(folderName);
			return folder.messages.delete(uid);
		},
		move(folderName, uid, toFolder) {
			const from = ensureFolder(folderName);
			const message = from.messages.get(uid);
			if (!message) return null;
			from.messages.delete(uid);
			const to = ensureFolder(toFolder);
			const newUid = to.uidNext;
			to.uidNext += 1;
			to.messages.set(newUid, { ...message, uid: newUid });
			return newUid;
		},
		bumpUidValidity(folderName, nextValidity) {
			const folder = ensureFolder(folderName);
			folder.uidValidity = nextValidity ?? folder.uidValidity + 1;
			const messages = [...folder.messages.values()].sort((a, b) =>
				a.uid - b.uid
			);
			folder.messages.clear();
			folder.uidNext = 1;
			for (const message of messages) {
				const uid = folder.uidNext;
				folder.uidNext += 1;
				folder.messages.set(uid, { ...message, uid });
			}
			return folder.uidValidity;
		},
		close() {
			closing = true;
			try {
				listener.close();
			} catch { /* ignore */ }
			for (const conn of connections) {
				try {
					conn.close();
				} catch { /* ignore */ }
			}
			connections.clear();
			return Promise.resolve();
		},
	};
	return Promise.resolve(server);
}
