import {
	Connector,
	del,
	type DocUpdate,
	type PollResult,
	upsert,
	type WireDoc,
} from '@gety-ai/connector-sdk';
import PostalMime, { type Email } from 'postal-mime';
import type { ManifestConfig } from './gen/manifest.d.ts';
import {
	advanceBackfill,
	advanceIncremental,
	bumpPollCounter,
	completeFullScan,
	createFolderState,
	estimateStateBytes,
	filterBackfillUids,
	filterNewUids,
	finishBackfill,
	folderKey,
	getFolderState,
	type ImapState,
	isFullScanDue,
	needsUidNextReset,
	needsUidValidityReset,
	normalizeState,
	toSinceDays,
	toUid,
} from './imap/state.ts';
import { ImapSession, type MessageMeta } from './imap/session.ts';
import type { MailFolder } from './imap/provider.ts';
import { parseServer, resolveFolder } from './imap/provider.ts';
import { parseEmail } from './mail/parse/index.ts';
import { renderEmail, sanitizeEmailSubject } from './mail/templates/index.ts';
import {
	docIdsForUids,
	emptySnapshot,
	loadSnapshot,
	removedUids,
	removeSnapshotEntries,
	resetSnapshot,
	saveSnapshot,
	setSnapshotEntries,
	type UidSnapshot,
} from './imap/uid-snapshot.ts';

/** 超过该大小的邮件只取头部生成 stub（lead 拍板 20MB）。 */
const MAX_RAW_BYTES = 20 * 1024 * 1024;
/** 删除批量大小。 */
const DELETE_BATCH = 100;
/** 删除扫描阈值：达到 30% 且不少于 50 封，视为 UID 重建。 */
const MASS_DELETE_RATIO = 0.3;
const MASS_DELETE_MIN = 50;

const SEARCH_DATE_BUDGET = 3650;

/** 预设邮箱：provider -> host:port。 */
const PROVIDER_HOSTS: Record<string, { host: string; port: number }> = {
	'163': { host: 'imap.163.com', port: 993 },
	'126': { host: 'imap.126.com', port: 993 },
	qq: { host: 'imap.qq.com', port: 993 },
	gmail: { host: 'imap.gmail.com', port: 993 },
	icloud: { host: 'imap.mail.me.com', port: 993 },
	fastmail: { host: 'imap.fastmail.com', port: 993 },
};

interface AccountConfig {
	slot: number;
	provider: string;
	host: string;
	port: number;
	security: 'ssl' | 'starttls';
	username: string;
	password: string;
	accountId: string;
}

interface NormalizedConfig {
	accounts: AccountConfig[];
	folders: string[];
	sinceDays: number;
	maxMessages: number;
	verifyTls: boolean;
	appVersion: string;
}

interface FolderContext {
	session: ImapSession;
	state: ImapState;
	account: AccountConfig;
	config: NormalizedConfig;
	budget: { remaining: number };
	signal: AbortSignal;
}

export default class ImapMailConnector
	extends Connector<ManifestConfig, ImapState> {
	async *poll(): AsyncGenerator<PollResult, void, unknown> {
		const config = normalizeConfig(this.config);
		const state = normalizeState(this.lastState);
		const signal = this.signal;

		for (const account of config.accounts) {
			signal.throwIfAborted();
			let session: ImapSession;
			try {
				session = await ImapSession.open({
					server: `${account.host}:${account.port}`,
					security: account.security,
					verifyTls: config.verifyTls,
					username: account.username,
					password: account.password,
					appVersion: config.appVersion,
					signal,
				});
			} catch (error) {
				throw accountError(account, error);
			}
			try {
				const folders = await session.list();
				// 每个账号一份预算，跨该账号的所有文件夹共用。
				const budget = { remaining: config.maxMessages };
				for (const requested of config.folders) {
					signal.throwIfAborted();
					const folder = resolveFolder(requested, folders);
					if (!folder) {
						throw new Error(
							`找不到文件夹 "${requested}"。服务器上的文件夹：${
								folders.map((item) => item.decoded).join('、') ||
								'(无)'
							}`,
						);
					}
					const namespace = account.slot === 1
						? folder.wire
						: `${account.accountId}#${account.slot}#${folder.wire}`;
					console.info(
						`IMAP: 账号 ${account.slot} (${account.username}) syncing ${folder.decoded}`,
					);
					yield* this.#syncFolder(
						{
							session,
							state,
							account,
							config,
							budget,
							signal,
						},
						folder,
						namespace,
					);
				}
			} catch (error) {
				throw accountError(account, error);
			} finally {
				await session.close();
			}
		}

		console.info(
			`IMAP: poll done, ${config.accounts.length} account(s), state ${
				estimateStateBytes(state)
			} bytes`,
		);
		yield { updates: [], state };
	}

	async *#syncFolder(
		context: FolderContext,
		folder: MailFolder,
		namespace: string,
	): AsyncGenerator<PollResult, void, unknown> {
		const { session, state, account, config, budget, signal } = context;
		const wire = folder.wire;
		const key = folderKey(namespace);
		const status = await session.examine(wire);
		const validity = status.uidValidity;

		const snapshot = await loadSnapshot(this.dataDir, namespace);
		let folderState = getFolderState(state, namespace);
		let snapshotState: UidSnapshot | null = snapshot.status === 'ok'
			? snapshot.snapshot
			: null;

		const validityChanged = folderState != null &&
			folderState.uidValidity !== validity;
		const uidNextRolledBack = folderState != null &&
			needsUidNextReset(folderState, status.uidNext);

		if (validityChanged || uidNextRolledBack) {
			const known = snapshotState?.entries ?? new Map<number, string>();
			if (!snapshotState || known.size === 0) {
				console.info(
					`IMAP: 账号 ${account.slot} ${folder.decoded} UIDVALIDITY 变化但本地 UID 快照缺失/为空，旧文档未能删除；重建后可能有残留，可在 Gety 里执行「重建索引」`,
				);
			}
			yield* this.#deleteBatches(
				docIdsForUids(
					{
						uidValidity: folderState?.uidValidity ?? '',
						entries: known,
					},
					known.keys(),
				),
			);
			snapshotState = await resetSnapshot(
				this.dataDir,
				namespace,
				validity,
			);
			folderState = createFolderState(
				validity,
				status.uidNext,
				config.sinceDays,
			);
			state.folders[key] = folderState;
			console.info(
				`IMAP: 账号 ${account.slot} ${folder.decoded} uidvalidity -> ${validity}, rebuilt`,
			);
		} else if (!folderState) {
			if (
				snapshotState && snapshotState.uidValidity !== validity
			) {
				snapshotState = await resetSnapshot(
					this.dataDir,
					namespace,
					validity,
				);
			} else if (!snapshotState) {
				snapshotState = await resetSnapshot(
					this.dataDir,
					namespace,
					validity,
				);
			}
			folderState = createFolderState(
				validity,
				status.uidNext,
				config.sinceDays,
			);
			state.folders[key] = folderState;
			console.info(
				`IMAP: 账号 ${account.slot} ${folder.decoded} first sync from UID ${folderState.lastUid}`,
			);
		} else if (needsUidValidityReset(state, namespace, validity)) {
			// 已由上面的 validityChanged 分支覆盖；保留兜底以防状态被外部改写。
			snapshotState = await resetSnapshot(
				this.dataDir,
				namespace,
				validity,
			);
			folderState = createFolderState(
				validity,
				status.uidNext,
				config.sinceDays,
			);
			state.folders[key] = folderState;
		}

		if (!snapshotState) {
			console.info(
				`IMAP: 账号 ${account.slot} ${folder.decoded} snapshot ${snapshot.status}, rebuilding`,
			);
			snapshotState = await this.#rebuildSnapshot(
				session,
				namespace,
				validity,
				account,
				wire,
			);
		}

		// 1) 新邮件优先，保证新信尽快可搜。
		const incremental = filterNewUids(
			await session.searchUidFrom(folderState.lastUid + 1),
			folderState.lastUid,
		);
		const batchSize = Math.max(1, context.session.profile.fetchBatch);
		let incrementalIndex = 0;
		while (incrementalIndex < incremental.length && budget.remaining > 0) {
			// 逐批按当前剩余预算切片：缺失 UID 也计入预算，避免并发删除后超发。
			const take = Math.min(batchSize, budget.remaining);
			const batch = incremental.slice(
				incrementalIndex,
				incrementalIndex + take,
			);
			incrementalIndex += batch.length;
			signal.throwIfAborted();
			const built = await this.#fetchAndBuild(
				session,
				wire,
				validity,
				account,
				batch,
			);
			if (built.updates.length > 0) yield { updates: built.updates };
			folderState = advanceIncremental(folderState, batch);
			state.folders[key] = folderState;
			snapshotState = setSnapshotEntries(snapshotState, built.entries);
			await saveSnapshot(this.dataDir, namespace, snapshotState);
			// 已尝试的 UID 都计入本轮预算（含抓取前被删除的）。
			budget.remaining -= batch.length;
			console.info(
				`IMAP: 账号 ${account.slot} ${folder.decoded} new ${batch.length} (${built.missing.length} missing), remaining budget ${budget.remaining}`,
			);
		}

		// 2) 历史回填：按 beforeUid 从新到旧。
		if (folderState.backfill?.active && budget.remaining > 0) {
			const candidates = filterBackfillUids(
				await session.searchSince(folderState.backfill.sinceDays),
				folderState.backfill.beforeUid,
			);
			let backfillIndex = 0;
			while (backfillIndex < candidates.length && budget.remaining > 0) {
				const take = Math.min(batchSize, budget.remaining);
				const batch = candidates.slice(
					backfillIndex,
					backfillIndex + take,
				);
				backfillIndex += batch.length;
				signal.throwIfAborted();
				const built = await this.#fetchAndBuild(
					session,
					wire,
					validity,
					account,
					batch,
				);
				if (built.updates.length > 0) {
					yield { updates: built.updates };
				}
				folderState = advanceBackfill(folderState, batch);
				state.folders[key] = folderState;
				snapshotState = setSnapshotEntries(
					snapshotState,
					built.entries,
				);
				await saveSnapshot(this.dataDir, namespace, snapshotState);
				budget.remaining -= batch.length;
				console.info(
					`IMAP: 账号 ${account.slot} ${folder.decoded} backfill ${batch.length} (${built.missing.length} missing), remaining budget ${budget.remaining}`,
				);
			}
			if (
				folderState.backfill?.active && backfillIndex >= candidates.length
			) {
				folderState = finishBackfill(folderState);
				state.folders[key] = folderState;
			}
		}

		// 3) 删除对账（24h 或 20 轮）。
		signal.throwIfAborted();
		folderState = bumpPollCounter(folderState);
		state.folders[key] = folderState;
		if (isFullScanDue(folderState)) {
			const all = await session.searchAll();
			const removed = removedUids(snapshotState, all);
			const threshold = Math.max(
				MASS_DELETE_MIN,
				Math.floor(snapshotState.entries.size * MASS_DELETE_RATIO),
			);
			if (removed.length >= threshold && removed.length > 0) {
				// 大面积 UID 消失（Coremail UIDVALIDITY 可能恒为 1）：按重建处理。
				yield* this.#deleteBatches(
					docIdsForUids(snapshotState, snapshotState.entries.keys()),
				);
				snapshotState = await resetSnapshot(
					this.dataDir,
					namespace,
					validity,
				);
				folderState = createFolderState(
					validity,
					status.uidNext,
					config.sinceDays,
				);
				state.folders[key] = folderState;
				console.info(
					`IMAP: 账号 ${account.slot} ${folder.decoded} ${removed.length} uids vanished, treated as rebuild`,
				);
			} else {
				if (removed.length > 0) {
					yield* this.#deleteBatches(
						docIdsForUids(snapshotState, removed),
					);
					snapshotState = removeSnapshotEntries(
						snapshotState,
						removed,
					);
					await saveSnapshot(
						this.dataDir,
						namespace,
						snapshotState,
					);
					console.info(
						`IMAP: 账号 ${account.slot} ${folder.decoded} deleted ${removed.length}`,
					);
				}
				folderState = completeFullScan(folderState);
				state.folders[key] = folderState;
			}
		}
	}

	async *#deleteBatches(
		ids: readonly string[],
	): AsyncGenerator<PollResult, void, unknown> {
		for (let i = 0; i < ids.length; i += DELETE_BATCH) {
			const slice = ids.slice(i, i + DELETE_BATCH);
			if (slice.length === 0) continue;
			yield { updates: slice.map((id) => del(id)) };
		}
	}

	async #rebuildSnapshot(
		session: ImapSession,
		namespace: string,
		uidValidity: string,
		account: AccountConfig,
		folder: string,
	): Promise<UidSnapshot> {
		const uids = await session.searchAll();
		const snapshot = emptySnapshot(uidValidity);
		const entries: [number, string][] = [];
		for (const uid of uids) {
			entries.push([
				uid,
				await docIdFor(
					account.accountId,
					folder,
					uidValidity,
					uid,
				),
			]);
		}
		const next = setSnapshotEntries(snapshot, entries);
		await saveSnapshot(this.dataDir, namespace, next);
		return next;
	}

	async #fetchAndBuild(
		session: ImapSession,
		folder: string,
		uidValidity: string,
		account: AccountConfig,
		uids: readonly number[],
	): Promise<{
		updates: DocUpdate[];
		entries: [number, string][];
		missing: number[];
	}> {
		const metas = await session.fetchMeta(uids);
		const wanted = new Map(metas.map((meta) => [meta.uid, meta]));
		const missing = uids.filter((uid) => !wanted.has(uid));
		if (missing.length > 0) {
			// 并发 expunge：客户端已拿到 UID 列表但服务器已删除。跳过并下一轮自愈。
			console.info(
				`IMAP: ${folder} ${missing.length} 封邮件在抓取前已被删除，跳过`,
			);
		}
		const large = metas.filter((meta) => meta.size > MAX_RAW_BYTES);
		const small = metas.filter((meta) => meta.size <= MAX_RAW_BYTES);
		const rawMap = new Map<number, Uint8Array>();
		for (
			const item of await session.fetchRaw(small.map((meta) => meta.uid))
		) {
			rawMap.set(item.uid, item.raw);
		}
		const headerMap = new Map<number, Uint8Array>();
		if (large.length > 0) {
			for (
				const item of await session.fetchHeader(
					large.map((meta) => meta.uid),
				)
			) {
				headerMap.set(item.uid, item.header);
			}
		}

		const updates: DocUpdate[] = [];
		const entries: [number, string][] = [];
		for (const uid of uids) {
			const meta = wanted.get(uid);
			if (!meta) continue;
			const id = await docIdFor(
				account.accountId,
				folder,
				uidValidity,
				uid,
			);
			const doc = await this.#buildDoc(
				{ id, folder, uidValidity, account, meta },
				rawMap.get(uid),
				headerMap.get(uid),
			);
			updates.push(upsert(doc));
			entries.push([uid, id]);
		}
		return { updates, entries, missing };
	}

	async #buildDoc(
		context: {
			id: string;
			folder: string;
			uidValidity: string;
			account: AccountConfig;
			meta: MessageMeta;
		},
		raw?: Uint8Array,
		header?: Uint8Array,
	): Promise<WireDoc> {
		const { id, folder, uidValidity, account, meta } = context;
		const updatedAt = Number.isNaN(meta.internalDate.getTime())
			? new Date().toISOString()
			: meta.internalDate.toISOString();
		const baseMetadata = {
			uid: meta.uid,
			uid_validity: uidValidity,
			folder,
			account_id: account.accountId,
			account_slot: account.slot,
			size: meta.size,
			flags: meta.flags,
		};

		if (raw) {
			try {
				const parsed = await parseEmail(raw, {
					folder,
					uid: meta.uid,
					uidValidity,
					accountId: account.accountId,
				});
				const rendered = renderEmail(parsed);
				return {
					id,
					title: rendered.title,
					content: rendered.content,
					content_format: 'markdown',
					doc_updated_at: updatedAt,
					doc_type: 'mail:message',
					metadata: asMetadata({
						...baseMetadata,
						...rendered.metadata,
					}),
				};
			} catch (error) {
				const code = error instanceof Error ? error.name : 'parse_error';
				console.info(
					`IMAP: parse failed uid=${meta.uid} (${code})`,
				);
				return stubDoc(id, updatedAt, baseMetadata, {
					reason: 'parse_error',
					detail: error instanceof Error ? error.message : String(error),
				});
			}
		}

		if (header) {
			const summary = await summariseHeader(header);
			return stubDoc(id, updatedAt, {
				...baseMetadata,
				...summary.metadata,
			}, {
				reason: 'too_large',
				detail: `邮件约 ${formatBytes(meta.size)}，超过 20MB 上限`,
				skipped_large: true,
			}, summary.title);
		}

		return stubDoc(id, updatedAt, baseMetadata, {
			reason: 'too_large',
			detail: `邮件约 ${formatBytes(meta.size)}，超过 20MB 上限`,
			skipped_large: true,
		});
	}
}

interface StubExtra {
	reason: string;
	detail: string;
	skipped_large?: boolean;
}

function stubDoc(
	id: string,
	updatedAt: string,
	metadata: Record<string, unknown>,
	extra: StubExtra,
	title?: string,
): WireDoc {
	return {
		id,
		title: title ?? '(无法解析的邮件)',
		content: `> 这封邮件未索引正文：${extra.detail}`,
		content_format: 'markdown',
		doc_updated_at: updatedAt,
		doc_type: 'mail:message',
		metadata: asMetadata({
			...metadata,
			parse_error: extra.reason,
			...(extra.skipped_large ? { skipped_large: true } : {}),
		}),
	};
}

/** WireDoc.metadata 是 JsonValue；内部对象结构已知可 JSON 序列化。 */
function asMetadata(value: Record<string, unknown>): WireDoc['metadata'] {
	return value as unknown as WireDoc['metadata'];
}

async function summariseHeader(
	header: Uint8Array,
): Promise<{
	title: string;
	metadata: Record<string, unknown>;
}> {
	try {
		const email: Email = await PostalMime.parse(header, {
			attachmentEncoding: 'base64',
		} as never);
		const subject = (email.subject ?? '').trim();
		const safeSubject = sanitizeEmailSubject(subject, 'other');
		const from = email.from?.name || email.from?.address || '';
		const date = email.date ? new Date(email.date) : null;
		const validDate = date && !Number.isNaN(date.getTime()) ? date : null;
		const title = [
			safeSubject || '(无主题)',
			from,
			validDate ? formatDate(validDate) : '',
		].filter(Boolean).join(' · ');
		return {
			title,
			metadata: {
				...(email.messageId ? { message_id: email.messageId } : {}),
				...(safeSubject ? { subject: safeSubject } : {}),
				...(from ? { from } : {}),
				...(validDate ? { date: validDate.toISOString() } : {}),
			},
		};
	} catch {
		return { title: '(无法解析的邮件)', metadata: {} };
	}
}

function formatDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${
		pad(date.getDate())
	}`;
}

function formatBytes(size: number): string {
	if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)}MB`;
	if (size >= 1024) return `${(size / 1024).toFixed(1)}KB`;
	return `${size}B`;
}

async function docIdFor(
	accountId: string,
	folder: string,
	uidValidity: string,
	uid: number,
): Promise<string> {
	const input = `${accountId}|${folder}|${uidValidity}|${uid}`;
	const data = new TextEncoder().encode(input);
	const digest = await crypto.subtle.digest('SHA-256', data);
	const hex = [...new Uint8Array(digest)].map((byte) =>
		byte.toString(16).padStart(2, '0')
	).join('');
	return `mail:${hex.slice(0, 32)}`;
}

export function normalizeConfig(config: ManifestConfig): NormalizedConfig {
	const folders = parseFolders(config.folders);
	const sinceDays = Math.min(
		SEARCH_DATE_BUDGET,
		toSinceDays(config.since_days ?? 90),
	);
	const maxMessages = clamp(config.max_messages ?? 200, 1, 1000);
	const verifyTls = config.verify_tls !== false;
	const accounts: AccountConfig[] = [];

	const primary = buildAccount(1, {
		provider: config.provider,
		username: config.username,
		password: config.password,
		server: config.server,
	});
	accounts.push(primary);

	for (const slot of [2, 3] as const) {
		const rawProvider = String(
			(config as unknown as Record<string, unknown>)[`p${slot}_provider`] ?? '',
		).trim();
		const username = String(
			(config as unknown as Record<string, unknown>)[`p${slot}_username`] ?? '',
		).trim();
		// 备用槽位留空即禁用，不报字段错。
		if (!username) continue;
		const password = String(
			(config as unknown as Record<string, unknown>)[`p${slot}_password`] ?? '',
		);
		const server = String(
			(config as unknown as Record<string, unknown>)[`p${slot}_server`] ?? '',
		).trim();
		if (!password) {
			throw new Error(
				`账号 ${slot} 已填写邮箱地址，但缺少授权码 / 应用专用密码（不是网页登录密码）`,
			);
		}
		accounts.push(
			buildAccount(slot, {
				provider: rawProvider,
				username,
				password,
				server,
			}),
		);
	}

	const seen = new Map<string, number>();
	for (const account of accounts) {
		const previous = seen.get(account.accountId);
		if (previous) {
			throw new Error(
				`账号 ${account.slot} 与账号 ${previous} 是同一个邮箱（${account.accountId}），请只保留一个槽位`,
			);
		}
		seen.set(account.accountId, account.slot);
	}

	return {
		accounts,
		folders,
		sinceDays,
		maxMessages,
		verifyTls,
		appVersion: '0.2.0',
	};
}

function buildAccount(
	slot: number,
	input: {
		provider: unknown;
		username: unknown;
		password: unknown;
		server: unknown;
	},
): AccountConfig {
	const provider = normalizeProvider(input.provider);
	if (provider === 'off') {
		throw new Error(`账号 ${slot} 未启用`);
	}
	const username = String(input.username ?? '').trim();
	const password = String(input.password ?? '');
	if (!username) {
		throw new Error(`账号 ${slot} 缺少邮箱账号`);
	}
	if (!password) {
		throw new Error(
			`账号 ${slot} 缺少授权码 / 应用专用密码（不是网页登录密码）`,
		);
	}
	let host: string;
	let port: number;
	if (provider === 'custom') {
		const server = String(input.server ?? '').trim();
		if (!server) {
			throw new Error(
				`账号 ${slot} 选择了「自定义」，请在 IMAP 服务器填写 host:port`,
			);
		}
		const address = parseServer(server);
		host = address.host;
		port = address.port;
	} else {
		const preset = PROVIDER_HOSTS[provider];
		host = preset.host;
		port = preset.port;
	}
	return {
		slot,
		provider,
		host,
		port,
		security: 'ssl',
		username,
		password,
		accountId: `${username}@${host}`,
	};
}

function normalizeProvider(value: unknown): string {
	const provider = String(value ?? '').trim().toLowerCase();
	if (!provider) return 'custom';
	if (provider === 'off') return 'off';
	if (provider === 'custom') return 'custom';
	return Object.hasOwn(PROVIDER_HOSTS, provider) ? provider : 'custom';
}

function parseFolders(value: unknown): string[] {
	const list = String(value ?? 'INBOX')
		.split(/[,，;；\n]/)
		.map((item) => item.trim())
		.filter(Boolean);
	return list.length > 0 ? [...new Set(list)] : ['INBOX'];
}

function accountError(account: AccountConfig, error: unknown): Error {
	const message = error instanceof Error ? error.message : String(error);
	const prefix = `账号 ${account.slot}（${account.username}，${account.host}）`;
	if (message.startsWith('账号 ')) {
		return error instanceof Error ? error : new Error(message);
	}
	return new Error(`${prefix}：${friendlyError(account, message)}`);
}

/** 把底层错误映射成 README 的 8 类可操作文案（保留原始信息作为补充）。 */
function friendlyError(account: AccountConfig, message: string): string {
	if (/permission denied|网络权限|not granted/i.test(message)) {
		return `Gety 未授予 ${account.host} 网络权限。请重新安装/更新连接器；预设邮箱使用内置白名单，自建服务器需与安装时授权的主机一致。`;
	}
	if (/证书|certificate|tls handshake|invalid peer/i.test(message)) {
		return 'TLS 证书校验失败。公共邮箱请保持校验开启；仅自建测试服务器可临时关闭「校验 TLS 证书」。';
	}
	if (
		/ECONNREFUSED|ConnectionRefused|连接超时|timed out|无法连接|Connection reset|ECONNRESET/i
			.test(message)
	) {
		return `无法连接 ${account.host}:${account.port}。请检查地址、端口和网络；企业邮箱可能需要 VPN。`;
	}
	if (
		/认证失败|登录失败|AUTHENTICATIONFAILED|invalid credentials|authorization failed/i
			.test(message)
	) {
		return '认证失败：授权码不正确或已失效。163/126/QQ 请用网页端生成的授权码，不是登录密码。';
	}
	if (/unsafe login/i.test(message)) {
		return '163/126 拒绝了客户端身份（Unsafe Login）：请确认使用客户端授权码，并在网页端开启 IMAP。';
	}
	if (/IMAP.*(未开启|disabled|not enabled)|IMAP service/i.test(message)) {
		return '邮箱未开启 IMAP 服务。请到网页端 设置 → POP3/SMTP/IMAP（QQ：设置 → 账号）开启后重试。';
	}
	return message;
}

function clamp(value: unknown, min: number, max: number): number {
	const number = Number(value);
	if (!Number.isFinite(number)) return min;
	return Math.min(max, Math.max(min, Math.trunc(number)));
}

// 保留给测试：确认 UID 数值归一化与状态模块一致。
export const __testing = { toUid, docIdFor, normalizeConfig };
