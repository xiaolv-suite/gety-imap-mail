/**
 * IMAP 会话层：CAPABILITY → LOGIN → ID → LIST → EXAMINE，以及同步所需的
 * SEARCH/FETCH 封装。只读命令由 client 的白名单兜底。
 */

import {
	ImapConnection,
	ImapError,
	type ImapResponse,
	type Security,
} from './client.ts';
import {
	decodeModifiedUtf7,
	type MailFolder,
	parseServer,
	profileFor,
	type ProviderProfile,
} from './provider.ts';

export interface SessionConfig {
	server: string;
	security: Security;
	verifyTls: boolean;
	username: string;
	password: string;
	appVersion: string;
	signal?: AbortSignal;
	commandTimeoutMs?: number;
}

export interface MailboxStatus {
	exists: number;
	uidValidity: string;
	uidNext: number;
	readOnly: boolean;
}

export interface MessageMeta {
	uid: number;
	flags: string[];
	internalDate: Date;
	size: number;
}

export interface RawMessage {
	uid: number;
	raw: Uint8Array;
}

export interface HeaderMessage {
	uid: number;
	header: Uint8Array;
}

const ID_FIELDS: Record<string, string> = {
	name: 'Gety',
	vendor: 'Gety',
	'support-email': 'support@gety.ai',
};

export class ImapSession {
	readonly profile: ProviderProfile;
	readonly capabilities: Set<string>;
	readonly address: { host: string; port: number };
	#client: ImapConnection;

	private constructor(
		client: ImapConnection,
		profile: ProviderProfile,
		capabilities: Set<string>,
		address: { host: string; port: number },
	) {
		this.#client = client;
		this.profile = profile;
		this.capabilities = capabilities;
		this.address = address;
	}

	static async open(config: SessionConfig): Promise<ImapSession> {
		const address = parseServer(config.server);
		const profile = profileFor(address.host);
		const client = await ImapConnection.open({
			host: address.host,
			port: address.port,
			security: config.security,
			verifyTls: config.verifyTls,
			signal: config.signal,
			commandTimeoutMs: config.commandTimeoutMs,
		});
		try {
			let response = await client.command('CAPABILITY');
			let capabilities = readCapabilities(response);

			if (!/^\* PREAUTH\b/i.test(client.greeting)) {
				const login = await client.login(config.username, config.password);
				if (login.status !== 'OK') {
					throw authError(login);
				}
				response = await client.command('CAPABILITY');
				capabilities = readCapabilities(response);
			}

			const session = new ImapSession(
				client,
				profile,
				capabilities,
				address,
			);
			await session.#identify(config.appVersion);
			return session;
		} catch (error) {
			client.close();
			throw error;
		}
	}

	async #identify(appVersion: string): Promise<void> {
		const shouldSend = this.profile.requireId ||
			(this.profile.sendId && this.capabilities.has('ID'));
		if (!shouldSend) return;
		const response = await this.#client.id({
			...ID_FIELDS,
			version: appVersion,
		});
		if (response.status === 'OK') return;
		if (this.profile.requireId) {
			throw new ImapError(
				'IMAP ID 被服务器拒绝（163/126 需要它来避免 Unsafe Login）',
				{ command: 'ID', response },
			);
		}
		console.info(`IMAP ID not accepted (${response.status}); continuing`);
	}

	async list(): Promise<MailFolder[]> {
		const commands = this.profile.useXlist
			? ['XLIST', 'LIST']
			: ['LIST', 'XLIST'];
		let lastError: ImapError | null = null;
		for (const command of commands) {
			if (!this.capabilities.has(command) && command === 'XLIST') continue;
			try {
				const response = await this.#client.command(`${command} "" "*"`);
				if (response.status !== 'OK') {
					lastError = new ImapError(`LIST 失败：${response.text}`, {
						command,
						response,
					});
					continue;
				}
				return parseListResponse(response);
			} catch (error) {
				if (error instanceof ImapError) lastError = error;
				else throw error;
			}
		}
		if (lastError) throw lastError;
		return [];
	}

	async examine(folder: string): Promise<MailboxStatus> {
		const response = await this.#client.command(
			`EXAMINE ${quoteMailbox(folder)}`,
		);
		if (response.status === 'OK') {
			return parseMailboxStatus(response, true);
		}
		// 只读红线：EXAMINE 被拒时不再回退 SELECT（会以读写方式打开邮箱）。
		if (/unsafe login/i.test(response.text)) {
			throw new ImapError(
				`${folder} 拒绝了只读打开（Unsafe Login）：请确认 163/126 使用授权码并已开启 IMAP`,
				{ command: 'EXAMINE', response },
			);
		}
		throw new ImapError(
			`无法只读打开文件夹 ${folder}：${response.text}`,
			{ command: 'EXAMINE', response },
		);
	}

	async searchAll(): Promise<number[]> {
		return await this.#search('ALL');
	}

	async searchUidFrom(uid: number): Promise<number[]> {
		return await this.#search(`UID ${Math.max(1, uid)}:*`);
	}

	async searchSince(days: number): Promise<number[]> {
		if (days <= 0) return await this.searchAll();
		const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
		return await this.#search(`SINCE ${formatSearchDate(since)}`);
	}

	async fetchMeta(uids: readonly number[]): Promise<MessageMeta[]> {
		if (uids.length === 0) return [];
		const response = await this.#client.command(
			`UID FETCH ${uids.join(',')} (UID FLAGS INTERNALDATE RFC822.SIZE)`,
		);
		this.#assertOk(response, 'UID FETCH');
		const out: MessageMeta[] = [];
		for (const line of response.lines) {
			if (!/^\* \d+ FETCH\b/i.test(line.text)) continue;
			const uid = Number(one(line.text, /\bUID (\d+)/i));
			if (!uid) continue;
			out.push({
				uid,
				flags: parseFlags(line.text),
				internalDate: parseInternalDate(
					one(line.text, /\bINTERNALDATE "([^"]*)"/i),
				) ?? new Date(0),
				size: Number(one(line.text, /\bRFC822\.SIZE (\d+)/i)) || 0,
			});
		}
		return out;
	}

	async fetchRaw(uids: readonly number[]): Promise<RawMessage[]> {
		if (uids.length === 0) return [];
		const response = await this.#client.command(
			`UID FETCH ${uids.join(',')} (UID BODY.PEEK[])`,
		);
		this.#assertOk(response, 'UID FETCH');
		return collectLiterals(response).map(({ uid, data }) => ({
			uid,
			raw: data,
		}));
	}

	/** 只取头部，用于超过大小上限的邮件生成 stub。 */
	async fetchHeader(uids: readonly number[]): Promise<HeaderMessage[]> {
		if (uids.length === 0) return [];
		const response = await this.#client.command(
			`UID FETCH ${uids.join(',')} (UID BODY.PEEK[HEADER])`,
		);
		this.#assertOk(response, 'UID FETCH');
		return collectLiterals(response).map(({ uid, data }) => ({
			uid,
			header: data,
		}));
	}

	async close(): Promise<void> {
		await this.#client.logout();
	}

	async #search(criteria: string): Promise<number[]> {
		const response = await this.#client.command(`UID SEARCH ${criteria}`);
		this.#assertOk(response, 'UID SEARCH');
		const line = response.lines.find((item) => /^\* SEARCH\b/i.test(item.text));
		if (!line) return [];
		return line.text.replace(/^\* SEARCH\s*/i, '').trim()
			.split(/\s+/)
			.filter(Boolean)
			.map(Number)
			.filter((uid) => Number.isSafeInteger(uid) && uid > 0);
	}

	#assertOk(response: ImapResponse, command: string): void {
		if (response.status === 'OK') return;
		throw new ImapError(
			`${command} 失败：${response.text}`,
			{ command, response },
		);
	}
}

function authError(response: ImapResponse): ImapError {
	const text = response.text.toLowerCase();
	if (/unsafe login/.test(text)) {
		return new ImapError(
			'163/126 报告 Unsafe Login：请确认使用客户端授权码，并在网页端开启 IMAP',
			{ command: 'LOGIN', response },
		);
	}
	return new ImapError(
		'登录失败：请检查邮箱地址与授权码/应用专用密码，并确认邮箱已开启 IMAP',
		{ command: 'LOGIN', response },
	);
}

function readCapabilities(response: ImapResponse): Set<string> {
	const capabilities = new Set<string>();
	for (const line of response.lines) {
		const match = /^\* CAPABILITY\s+(.*)$/i.exec(line.text) ??
			/\[CAPABILITY\s+([^\]]*)\]/i.exec(line.text);
		if (!match) continue;
		for (const item of match[1].trim().split(/\s+/)) {
			if (item) capabilities.add(item.toUpperCase());
		}
	}
	return capabilities;
}

export function parseListResponse(response: ImapResponse): MailFolder[] {
	const folders: MailFolder[] = [];
	for (const line of response.lines) {
		const match = /^\* (?:LIST|XLIST)\s+\((.*?)\)\s+(?:"([^"]*)"|NIL)\s+(.+)$/i
			.exec(line.text);
		if (!match) continue;
		const name = parseMailboxName(match[3], line.literals);
		if (!name) continue;
		folders.push({
			wire: name,
			decoded: decodeModifiedUtf7(name),
			delimiter: match[2] ?? '',
			flags: match[1].trim().split(/\s+/).filter(Boolean),
		});
	}
	return folders;
}

function parseMailboxName(
	rest: string,
	literals: Uint8Array[],
): string | null {
	const trimmed = rest.trim();
	if (/^".*"$/.test(trimmed)) return unquote(trimmed);
	if (/\{\d+\}$/.test(trimmed) && literals.length > 0) {
		return new TextDecoder().decode(literals[0]);
	}
	const atom = trimmed.split(/\s+/)[0];
	return atom || null;
}

function parseMailboxStatus(
	response: ImapResponse,
	readOnly: boolean,
): MailboxStatus {
	const text = response.lines.map((line) => line.text).join('\n');
	return {
		exists: Number(/^\* (\d+) EXISTS/mi.exec(text)?.[1] ?? 0),
		uidValidity: one(text, /\[UIDVALIDITY (\d+)\]/i) ?? '0',
		uidNext: Number(one(text, /\[UIDNEXT (\d+)\]/i) ?? 0),
		readOnly: readOnly || /\[READ-ONLY\]/i.test(text),
	};
}

function collectLiterals(
	response: ImapResponse,
): { uid: number; data: Uint8Array }[] {
	const out: { uid: number; data: Uint8Array }[] = [];
	for (const line of response.lines) {
		if (!/^\* \d+ FETCH\b/i.test(line.text)) continue;
		if (line.literals.length === 0) continue;
		const uid = Number(one(line.text, /\bUID (\d+)/i));
		if (!uid) continue;
		out.push({ uid, data: line.literals[0] });
	}
	return out;
}

const MONTHS = [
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

export function parseInternalDate(value: string | undefined): Date | null {
	if (!value) return null;
	const match =
		/^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})\s*$/
			.exec(value);
	if (!match) {
		const fallback = new Date(value);
		return Number.isNaN(fallback.getTime()) ? null : fallback;
	}
	const [, day, monthName, year, hour, minute, second, sign, offHour, offMin] =
		match;
	const month = MONTHS.indexOf(monthName.toLowerCase());
	if (month < 0) return null;
	const offsetMinutes = (Number(offHour) * 60 + Number(offMin)) *
		(sign === '-' ? -1 : 1);
	const utc = Date.UTC(
		Number(year),
		month,
		Number(day),
		Number(hour),
		Number(minute),
		Number(second),
	) - offsetMinutes * 60 * 1000;
	return new Date(utc);
}

function formatSearchDate(date: Date): string {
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
	return `${date.getDate()}-${months[date.getMonth()]}-${date.getFullYear()}`;
}

function parseFlags(text: string): string[] {
	const match = /\bFLAGS \(([^)]*)\)/i.exec(text);
	if (!match) return [];
	return match[1].trim().split(/\s+/).filter(Boolean);
}

function one(text: string, pattern: RegExp): string | undefined {
	return pattern.exec(text)?.[1];
}

function quoteMailbox(name: string): string {
	if (/[\r\n]/.test(name)) throw new ImapError('文件夹名不能包含换行');
	return `"${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function unquote(value: string): string {
	return value.slice(1, -1).replace(/\\(.)/g, '$1');
}
