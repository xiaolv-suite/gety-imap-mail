/**
 * 最小 IMAP 协议客户端（只读）。
 *
 * 为什么不使用 imapflow：它在 Gety 沙箱中因 pino 读取 env（NODE_V8_COVERAGE）
 * 与 sys.hostname 而在 import 阶段失败，且 Gety 不提供 sys 授权入口。
 * 这里只实现同步邮件所需的命令，并内置只读白名单。
 */

import * as nodeTls from 'node:tls';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** 只读白名单：除这些命令外一律拒绝。 */
const ALLOWED_COMMANDS = new Set([
	'CAPABILITY',
	'NOOP',
	'LOGOUT',
	'ID',
	'LOGIN',
	'LIST',
	'XLIST',
	'EXAMINE',
]);

/** 明确禁止的写命令（用于给出可读错误，而不是笼统的“不支持”）。 */
const FORBIDDEN_COMMANDS = new Set([
	'STORE',
	'COPY',
	'MOVE',
	'EXPUNGE',
	'APPEND',
	'CREATE',
	'DELETE',
	'RENAME',
	'SUBSCRIBE',
	'UNSUBSCRIBE',
	'CLOSE',
	'AUTHENTICATE',
	'SELECT',
]);

/** literal 上限：需覆盖 20MB 正文阈值，超出即视为异常/恶意服务器。 */
const MAX_LITERAL_BYTES = 25 * 1024 * 1024;
/** 单条逻辑行（不含 literal）上限，避免服务端不发 CRLF 把缓冲撑爆。 */
const MAX_LINE_BYTES = 1024 * 1024;

export type ImapStatus = 'OK' | 'NO' | 'BAD' | 'BYE' | 'PREAUTH' | '*';

export interface ResponseLine {
	/** 逻辑行文本；若含 literal，文本里保留 `{n}` 标记便于解析。 */
	text: string;
	literals: Uint8Array[];
}

export interface ImapResponse {
	tag: string;
	status: ImapStatus;
	text: string;
	lines: ResponseLine[];
	literals: Uint8Array[];
}

export interface ImapErrorOptions {
	command?: string;
	response?: ImapResponse;
}

export class ImapError extends Error {
	readonly command?: string;
	readonly status?: ImapStatus;
	readonly response?: ImapResponse;

	constructor(message: string, options: ImapErrorOptions = {}) {
		const sensitive = isCredentialCommand(options.command);
		super(sensitive ? redactImapCredentials(message) : message);
		this.name = 'ImapError';
		this.command = sensitive
			? redactImapCredentials(options.command ?? '')
			: options.command;
		this.status = options.response?.status;
		this.response = sensitive ? undefined : options.response;
	}
}

function isCredentialCommand(command: string | undefined): boolean {
	return typeof command === 'string' &&
		/^\s*(?:LOGIN|AUTHENTICATE)\b/i.test(command);
}

/** 把 LOGIN/AUTHENTICATE 后面的账号与凭据替换为 ***。 */
function redactImapCredentials(text: string): string {
	return text.replace(
		/\b(LOGIN|AUTHENTICATE)\b[^\r\n]*/gi,
		(_match, verb: string) => `${verb.toUpperCase()} "***" "***"`,
	);
}

export class ImapTimeoutError extends ImapError {
	constructor(command: string, timeoutMs: number) {
		super(`IMAP 命令超时（${timeoutMs}ms）：${command}`, { command });
		this.name = 'ImapTimeoutError';
	}
}

interface Transport {
	read(buf: Uint8Array): Promise<number | null>;
	write(data: Uint8Array): Promise<void>;
	close(): void;
}

export type Security = 'ssl' | 'starttls' | 'plain';

export interface ConnectOptions {
	host: string;
	port: number;
	/** ssl = 993 隐式 TLS；starttls = 143 升级；plain 仅供测试。 */
	security?: Security;
	/** 默认 true；false 仅用于自建/自签服务器。 */
	verifyTls?: boolean;
	connectTimeoutMs?: number;
	commandTimeoutMs?: number;
	signal?: AbortSignal;
}

class DenoTransport implements Transport {
	readonly conn: Deno.Conn | Deno.TlsConn;

	constructor(conn: Deno.Conn | Deno.TlsConn) {
		this.conn = conn;
	}

	read(buf: Uint8Array): Promise<number | null> {
		return this.conn.read(buf);
	}

	async write(data: Uint8Array): Promise<void> {
		let offset = 0;
		while (offset < data.byteLength) {
			const written = await this.conn.write(data.subarray(offset));
			offset += written;
		}
	}

	close(): void {
		try {
			this.conn.close();
		} catch { /* already closed */ }
	}
}

/**
 * 自签证书场景：Deno.connectTls 没有关闭校验的开关，改用 node:tls。
 * 其余情况都走 Deno 原生 API。
 */
class NodeTlsTransport implements Transport {
	#socket: nodeTls.TLSSocket;
	#chunks: Uint8Array[] = [];
	#offset = 0;
	#ended = false;
	#failure: Error | null = null;
	#wake: (() => void) | null = null;

	constructor(
		options: {
			host: string;
			port: number;
			servername: string;
			signal?: AbortSignal;
			timeoutMs: number;
		},
	) {
		this.#socket = nodeTls.connect({
			host: options.host,
			port: options.port,
			servername: options.servername,
			rejectUnauthorized: false,
			timeout: options.timeoutMs,
		});
		this.#socket.on('data', (chunk: Uint8Array) => {
			this.#chunks.push(new Uint8Array(chunk));
			this.#signal();
		});
		this.#socket.on('end', () => {
			this.#ended = true;
			this.#signal();
		});
		this.#socket.on('close', () => {
			this.#ended = true;
			this.#signal();
		});
		this.#socket.on('error', (error: Error) => {
			this.#failure = error;
			this.#signal();
		});
		options.signal?.addEventListener('abort', () => this.close(), {
			once: true,
		});
	}

	async read(buf: Uint8Array): Promise<number | null> {
		while (true) {
			if (this.#chunks.length > 0) {
				const head = this.#chunks[0];
				const available = head.byteLength - this.#offset;
				const take = Math.min(available, buf.byteLength);
				buf.set(head.subarray(this.#offset, this.#offset + take), 0);
				this.#offset += take;
				if (this.#offset >= head.byteLength) {
					this.#chunks.shift();
					this.#offset = 0;
				}
				return take;
			}
			if (this.#failure) throw this.#failure;
			if (this.#ended) return null;
			await new Promise<void>((resolve) => {
				this.#wake = resolve;
			});
		}
	}

	write(data: Uint8Array): Promise<void> {
		return new Promise<void>((resolve, reject) => {
			this.#socket.write(data, (error?: Error | null) => {
				if (error) reject(error);
				else resolve();
			});
		});
	}

	close(): void {
		try {
			this.#socket.destroy();
		} catch { /* already closed */ }
		this.#signal();
	}

	#signal(): void {
		const wake = this.#wake;
		this.#wake = null;
		wake?.();
	}
}

export class ImapConnection {
	#transport: Transport;
	#tagSeq = 0;
	#buffer = new Uint8Array(0);
	#greeting = '';
	#closed = false;
	readonly options: ConnectOptions;

	private constructor(transport: Transport, options: ConnectOptions) {
		this.#transport = transport;
		this.options = options;
	}

	static async open(options: ConnectOptions): Promise<ImapConnection> {
		const security = options.security ?? 'ssl';
		const timeout = options.connectTimeoutMs ?? 20_000;
		const transport = await openTransport(options, security, timeout);
		const connection = new ImapConnection(transport, options);
		try {
			const greeting = await connection.#readLogicalLine(timeout);
			if (!/^\* (OK|PREAUTH)\b/i.test(greeting.text)) {
				throw new ImapError(
					`IMAP 服务端问候异常：${safeText(greeting.text)}`,
				);
			}
			connection.#greeting = greeting.text;
			if (security === 'starttls') {
				await connection.#startTls(timeout);
			}
			return connection;
		} catch (error) {
			connection.close();
			throw error;
		}
	}

	get greeting(): string {
		return this.#greeting;
	}

	/** 发送命令并读取到对应 tag 的完整响应。 */
	async command(text: string): Promise<ImapResponse> {
		this.#assertNoInjection(text);
		this.#assertAllowed(text);
		const tag = `G${++this.#tagSeq}`;
		const timeout = this.options.commandTimeoutMs ?? 60_000;
		try {
			return await withTimeout(labelOf(text), timeout, async () => {
				await this.#transport.write(
					encoder.encode(`${tag} ${text}\r\n`),
				);
				return await this.#readUntilTag(tag, timeout);
			}, () => this.#transport.close());
		} catch (error) {
			if (error instanceof ImapError) throw error;
			throw new ImapError(
				`IMAP 连接失败：${
					error instanceof Error ? error.message : String(error)
				}`,
				{ command: text },
			);
		}
	}

	async login(user: string, pass: string): Promise<ImapResponse> {
		return await this.command(`LOGIN ${quote(user)} ${quote(pass)}`);
	}

	async id(fields: Record<string, string>): Promise<ImapResponse> {
		const pairs = Object.entries(fields)
			.map(([key, value]) => `${quote(key)} ${quote(value)}`)
			.join(' ');
		return await this.command(`ID (${pairs})`);
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#transport.close();
	}

	async logout(): Promise<void> {
		if (this.#closed) return;
		try {
			await this.command('LOGOUT');
		} catch { /* best effort */ }
		this.close();
	}

	async #startTls(timeoutMs: number): Promise<void> {
		const tag = `G${++this.#tagSeq}`;
		const response = await withTimeout(
			'STARTTLS',
			timeoutMs,
			async () => {
				await this.#transport.write(
					encoder.encode(`${tag} STARTTLS\r\n`),
				);
				return await this.#readUntilTag(tag, timeoutMs);
			},
			() => this.#transport.close(),
		);
		if (response.status !== 'OK') {
			throw new ImapError(`STARTTLS 失败：${safeText(response.text)}`, {
				command: 'STARTTLS',
				response,
			});
		}
		if (!(this.#transport instanceof DenoTransport)) {
			throw new ImapError('STARTTLS 仅支持内置 TLS 传输');
		}
		const upgraded = await Deno.startTls(this.#transport.conn as Deno.TcpConn, {
			hostname: this.options.host,
		});
		this.#transport = new DenoTransport(upgraded);
	}

	async #readUntilTag(
		tag: string,
		timeoutMs: number,
	): Promise<ImapResponse> {
		const lines: ResponseLine[] = [];
		const literals: Uint8Array[] = [];
		while (true) {
			const line = await this.#readLogicalLine(timeoutMs);
			lines.push(line);
			literals.push(...line.literals);
			if (line.text.startsWith(`${tag} `)) {
				return {
					tag,
					status: (line.text.split(' ')[1] ?? '').toUpperCase() as ImapStatus,
					text: line.text,
					lines,
					literals,
				};
			}
			if (/^\* BYE\b/i.test(line.text)) {
				this.#transport.close();
				return {
					tag,
					status: 'BYE',
					text: line.text,
					lines,
					literals,
				};
			}
		}
	}

	/** 读取一个逻辑行：`{n}` 之后是 n 字节 literal，行在 literal 之后继续。 */
	async #readLogicalLine(timeoutMs: number): Promise<ResponseLine> {
		const literals: Uint8Array[] = [];
		let text = '';
		let lineBytes = 0;
		while (true) {
			const lf = this.#buffer.indexOf(10);
			if (lf < 0) {
				if (this.#buffer.byteLength > MAX_LINE_BYTES) {
					this.#transport.close();
					throw new ImapError(
						`IMAP 单行超过上限（${MAX_LINE_BYTES} 字节）`,
					);
				}
				await this.#fill(timeoutMs);
				continue;
			}
			let part = decoder.decode(this.#buffer.subarray(0, lf + 1));
			this.#buffer = this.#buffer.subarray(lf + 1);
			part = part.replace(/\r?\n$/, '');
			const literal = /\{(\d+)\+?\}$/.exec(part);
			text += part;
			lineBytes += encoder.encode(part).byteLength;
			if (lineBytes > MAX_LINE_BYTES) {
				this.#transport.close();
				throw new ImapError(
					`IMAP 单行超过上限（${MAX_LINE_BYTES} 字节）`,
				);
			}
			if (!literal) return { text, literals };
			const size = Number(literal[1]);
			if (!Number.isSafeInteger(size) || size < 0 || size > MAX_LITERAL_BYTES) {
				this.#transport.close();
				throw new ImapError(
					`IMAP literal 大小超过上限（${size} 字节，上限 ${MAX_LITERAL_BYTES}）`,
					{ command: 'FETCH literal' },
				);
			}
			while (this.#buffer.byteLength < size) {
				await this.#fill(timeoutMs);
			}
			literals.push(this.#buffer.slice(0, size));
			this.#buffer = this.#buffer.subarray(size);
			// literal 之后剩余的逻辑行（通常是 `)`）继续在下一次循环拼接。
		}
	}

	async #fill(timeoutMs: number): Promise<void> {
		const chunk = new Uint8Array(64 * 1024);
		const read = await withTimeout(
			'read',
			timeoutMs,
			() => this.#transport.read(chunk),
			() => this.#transport.close(),
		);
		if (read === null) throw new ImapError('IMAP 连接已被服务端关闭');
		const merged = new Uint8Array(this.#buffer.byteLength + read);
		merged.set(this.#buffer, 0);
		merged.set(chunk.subarray(0, read), this.#buffer.byteLength);
		this.#buffer = merged;
		if (this.#buffer.byteLength > MAX_LITERAL_BYTES + MAX_LINE_BYTES) {
			this.#transport.close();
			throw new ImapError(
				`IMAP 响应缓冲超过上限（${this.#buffer.byteLength} 字节）`,
			);
		}
	}

	/**
	 * 命令是单行协议：任何 CR/LF/NUL 都可能拼接出白名单之外的第二条命令。
	 * 在解析 verb 之前直接拒绝，不依赖调用方 quote。
	 */
	#assertNoInjection(text: string): void {
		if (/[\r\n\0]/.test(text)) {
			this.#transport.close();
			throw new ImapError(
				'IMAP 命令不能包含 CR/LF/NUL（拒绝命令注入）',
			);
		}
	}

	#assertAllowed(text: string): void {
		const trimmed = text.trim();
		const verb = (trimmed.split(/\s+/)[0] ?? '').toUpperCase();
		if (verb === 'UID') {
			const sub = (trimmed.split(/\s+/)[1] ?? '').toUpperCase();
			if (sub === 'SEARCH') return;
			if (sub === 'FETCH') {
				this.#assertReadOnlyFetch(trimmed);
				return;
			}
			throw new ImapError(`IMAP 只读客户端拒绝命令：UID ${sub}`);
		}
		if (verb === 'SELECT') {
			throw new ImapError(
				'IMAP 只读客户端只允许 EXAMINE，禁止 SELECT（会以读写方式打开邮箱）',
			);
		}
		if (FORBIDDEN_COMMANDS.has(verb)) {
			throw new ImapError(`IMAP 只读客户端拒绝写命令：${verb}`);
		}
		if (!ALLOWED_COMMANDS.has(verb)) {
			throw new ImapError(
				`IMAP 只读客户端拒绝命令：${verb || '(empty)'}`,
			);
		}
	}

	/**
	 * FETCH 只允许 BODY.PEEK：逐个检查每次 `BODY[` 出现，任何非 PEEK 的
	 * BODY/BINARY 或 RFC822/RFC822.TEXT 都会写入 \Seen。
	 */
	#assertReadOnlyFetch(text: string): void {
		if (/\bBINARY(\.[A-Z]+)?\[/i.test(text)) {
			throw new ImapError(
				'IMAP 只读客户端拒绝 BINARY FETCH（可能写入 \\Seen）',
			);
		}
		// 去掉合法的 BODY.PEEK[...]，剩下的 BODY[ 一律拒绝。
		const withoutPeek = text.replace(/BODY\.PEEK\[[^\]]*\]/gi, '');
		if (/\bBODY\[/i.test(withoutPeek)) {
			throw new ImapError(
				'IMAP 只读客户端拒绝非 PEEK 的 FETCH（会写入 \\Seen）',
			);
		}
		// RFC822.SIZE / RFC822.HEADER 只读；RFC822、RFC822.TEXT 会置 \Seen。
		const withoutSafeRfc822 = text
			.replace(/\bRFC822\.SIZE\b/gi, '')
			.replace(/\bRFC822\.HEADER\b/gi, '');
		if (/\bRFC822\b/i.test(withoutSafeRfc822)) {
			throw new ImapError(
				'IMAP 只读客户端拒绝 RFC822 / RFC822.TEXT（会写入 \\Seen）',
			);
		}
	}
}

function labelOf(text: string): string {
	const parts = text.trim().split(/\s+/);
	const verb = (parts[0] ?? '').toUpperCase();
	return verb === 'UID' ? `UID ${(parts[1] ?? '').toUpperCase()}` : verb;
}

async function withTimeout<T>(
	label: string,
	timeoutMs: number,
	run: () => Promise<T>,
	onTimeout: () => void,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			onTimeout();
			reject(new ImapTimeoutError(label, timeoutMs));
		}, timeoutMs);
	});
	try {
		return await Promise.race([run(), timeout]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

async function openTransport(
	options: ConnectOptions,
	security: Security,
	timeoutMs: number,
): Promise<Transport> {
	const signal = options.signal;

	if (security === 'plain' || security === 'starttls') {
		const conn = await withTimeout(
			'connect',
			timeoutMs,
			() =>
				Deno.connect({
					hostname: options.host,
					port: options.port,
				}),
			() => {},
		);
		attachAbort(signal, conn);
		return new DenoTransport(conn);
	}

	if (options.verifyTls === false) {
		return new NodeTlsTransport({
			host: options.host,
			port: options.port,
			// node:tls 不允许把 IP 当作 servername。
			servername: isIpAddress(options.host) ? '' : options.host,
			signal,
			timeoutMs,
		});
	}

	const conn = await withTimeout(
		'connect',
		timeoutMs,
		() =>
			Deno.connectTls({
				hostname: options.host,
				port: options.port,
				alpnProtocols: ['imap'],
			}),
		() => {},
	);
	attachAbort(signal, conn);
	return new DenoTransport(conn);
}

function attachAbort(signal: AbortSignal | undefined, conn: Deno.Conn): void {
	if (!signal) return;
	if (signal.aborted) {
		try {
			conn.close();
		} catch { /* ignore */ }
		return;
	}
	signal.addEventListener('abort', () => {
		try {
			conn.close();
		} catch { /* ignore */ }
	}, { once: true });
}

function quote(value: string): string {
	if (/[\r\n]/.test(value)) {
		throw new ImapError('IMAP 参数不能包含换行');
	}
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function safeText(text: string): string {
	return text.replace(/[\r\n]+/g, ' ').slice(0, 200);
}

function isIpAddress(host: string): boolean {
	return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}
