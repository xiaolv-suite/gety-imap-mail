/**
 * 测试专用最小 IMAP 客户端（只覆盖假服务器需要的命令）。
 * 不进入产品代码；用于验证状态机/快照与 fake-imap 的协议契约。
 */

export interface FetchResult {
	uid: number;
	raw: Uint8Array;
}

import { decodeMailbox } from '../../dev/fake-imap/utf7.ts';

export interface ListedFolder {
	name: string;
	attributes: string[];
}

export class TestImapClient {
	private buffer = new Uint8Array(0);
	private tagSeq = 0;

	private constructor(private readonly conn: Deno.Conn) {}

	static async connect(port: number): Promise<TestImapClient> {
		const conn = await Deno.connect({ hostname: '127.0.0.1', port });
		const client = new TestImapClient(conn);
		await client.readLine(); // greeting
		return client;
	}

	async close(): Promise<void> {
		try {
			await this.command('LOGOUT');
		} catch { /* ignore */ }
		try {
			this.conn.close();
		} catch { /* ignore */ }
	}

	async list(command: 'LIST' | 'XLIST' = 'LIST'): Promise<ListedFolder[]> {
		const { lines } = await this.command(`${command} "" "*"`);
		const out: ListedFolder[] = [];
		for (const line of lines) {
			const match = /^\* (?:LIST|XLIST) \(([^)]*)\) "[^"]*" "([^"]*)"/i.exec(
				line,
			);
			if (!match) continue;
			out.push({
				attributes: match[1].split(/\s+/).filter(Boolean),
				name: decodeMailbox(match[2]),
			});
		}
		return out;
	}

	async id(): Promise<void> {
		await this.command('ID ("name" "test-client")');
	}

	async login(user = 'test@example.com', pass = 'test-token'): Promise<void> {
		await this.command(`LOGIN "${user}" "${pass}"`);
	}

	async select(
		folder: string,
	): Promise<{ uidValidity: number; uidNext: number; exists: number }> {
		const { lines } = await this.command(`SELECT "${folder}"`);
		const uidValidity = Number(
			/\* OK \[UIDVALIDITY (\d+)\]/i.exec(lines.join('\n'))?.[1] ?? 0,
		);
		const uidNext = Number(
			/\* OK \[UIDNEXT (\d+)\]/i.exec(lines.join('\n'))?.[1] ?? 0,
		);
		const exists = Number(/\* (\d+) EXISTS/i.exec(lines.join('\n'))?.[1] ?? 0);
		return { uidValidity, uidNext, exists };
	}

	async uidSearch(criteria: string): Promise<number[]> {
		const { lines } = await this.command(`UID SEARCH ${criteria}`);
		const line = lines.find((l) => /^\* SEARCH\b/i.test(l));
		if (!line) return [];
		return line.replace(/^\* SEARCH\s*/i, '').trim().split(/\s+/).filter(
			Boolean,
		).map(Number);
	}

	uidFetch(uids: readonly number[]): Promise<FetchResult[]> {
		return this.uidFetchWith(uids, 'BODY.PEEK[]');
	}

	async uidFetchWith(
		uids: readonly number[],
		items: string,
	): Promise<FetchResult[]> {
		if (uids.length === 0) return [];
		const { bodies } = await this.command(
			`UID FETCH ${
				uids.join(',')
			} (UID FLAGS INTERNALDATE RFC822.SIZE ${items})`,
		);
		return bodies.map((body) => {
			const uid = Number(/UID (\d+)/i.exec(body.head)?.[1] ?? 0);
			return { uid, raw: body.raw };
		}).filter((item) => item.uid > 0);
	}

	private async command(
		text: string,
	): Promise<{ lines: string[]; bodies: { head: string; raw: Uint8Array }[] }> {
		const tag = `T${++this.tagSeq}`;
		await this.conn.write(new TextEncoder().encode(`${tag} ${text}\r\n`));
		const lines: string[] = [];
		const bodies: { head: string; raw: Uint8Array }[] = [];
		while (true) {
			const line = await this.readLine();
			lines.push(line);
			const literal = /\{(\d+)\}\s*$/.exec(line);
			if (literal) {
				const size = Number(literal[1]);
				const raw = await this.readExact(size);
				bodies.push({ head: line, raw });
				continue;
			}
			if (line.startsWith(`${tag} `)) {
				if (!/ OK\b/i.test(line)) {
					throw new Error(`IMAP ${text} failed: ${line}`);
				}
				return { lines, bodies };
			}
		}
	}

	private async readLine(): Promise<string> {
		while (true) {
			const idx = this.buffer.indexOf(0x0d);
			if (idx >= 0 && this.buffer[idx + 1] === 0x0a) {
				const line = new TextDecoder().decode(this.buffer.subarray(0, idx));
				this.buffer = this.buffer.subarray(idx + 2);
				return line;
			}
			await this.fill();
		}
	}

	private async readExact(size: number): Promise<Uint8Array> {
		while (this.buffer.byteLength < size) await this.fill();
		const out = this.buffer.slice(0, size);
		this.buffer = this.buffer.subarray(size);
		// 字面量后的 CRLF
		while (this.buffer.byteLength < 2) await this.fill();
		if (this.buffer[0] === 0x0d && this.buffer[1] === 0x0a) {
			this.buffer = this.buffer.subarray(2);
		}
		return out;
	}

	private async fill(): Promise<void> {
		const chunk = new Uint8Array(65536);
		const read = await this.conn.read(chunk);
		if (read === null) throw new Error('fake-imap: connection closed');
		const merged = new Uint8Array(this.buffer.byteLength + read);
		merged.set(this.buffer, 0);
		merged.set(chunk.subarray(0, read), this.buffer.byteLength);
		this.buffer = merged;
	}
}
