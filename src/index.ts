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

interface NormalizedConfig {
	server: string;
	host: string;
	security: 'ssl' | 'starttls';
	username: string;
	password: string;
	folders: string[];
	sinceDays: number;
	maxMessages: number;
	verifyTls: boolean;
	accountId: string;
	appVersion: string;
}

interface SyncContext {
	session: ImapSession;
	state: ImapState;
	config: NormalizedConfig;
	budget: { remaining: number };
	signal: AbortSignal;
}

export default class ImapMailConnector
	extends Connector<ManifestConfig, ImapState> {
	async *poll(): AsyncGenerator<PollResult, void, unknown> {
		const config = normalizeConfig(this.config);
		const state = normalizeState(this.lastState);
		const budget = { remaining: config.maxMessages };
		const signal = this.signal;

		signal.throwIfAborted();
		const session = await ImapSession.open({
			server: config.server,
			security: config.security,
			verifyTls: config.verifyTls,
			username: config.username,
			password: config.password,
			appVersion: config.appVersion,
			signal,
		});

		try {
			const folders = await session.list();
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
				console.info(`IMAP: syncing ${folder.decoded}`);
				yield* this.#syncFolder({
					session,
					state,
					config,
					budget,
					signal,
				}, folder);
			}
		} finally {
			await session.close();
		}

		console.info(
			`IMAP: poll done, state ${estimateStateBytes(state)} bytes`,
		);
		yield { updates: [], state };
	}

	async *#syncFolder(
		context: SyncContext,
		folder: MailFolder,
	): AsyncGenerator<PollResult, void, unknown> {
		const { session, state, config, budget, signal } = context;
		const wire = folder.wire;
		const key = folderKey(wire);
		const status = await session.examine(wire);
		const validity = status.uidValidity;

		const snapshot = await loadSnapshot(this.dataDir, wire);
		let folderState = getFolderState(state, wire);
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
					`IMAP: ${folder.decoded} UIDVALIDITY 变化但本地 UID 快照缺失/为空，旧文档未能删除；重建后可能有残留，可在 Gety 里执行「重建索引」`,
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
			snapshotState = await resetSnapshot(this.dataDir, wire, validity);
			folderState = createFolderState(
				validity,
				status.uidNext,
				config.sinceDays,
			);
			state.folders[key] = folderState;
			console.info(
				`IMAP: ${folder.decoded} uidvalidity -> ${validity}, rebuilt`,
			);
		} else if (!folderState) {
			if (
				snapshotState && snapshotState.uidValidity !== validity
			) {
				snapshotState = await resetSnapshot(this.dataDir, wire, validity);
			} else if (!snapshotState) {
				snapshotState = await resetSnapshot(this.dataDir, wire, validity);
			}
			folderState = createFolderState(
				validity,
				status.uidNext,
				config.sinceDays,
			);
			state.folders[key] = folderState;
			console.info(
				`IMAP: ${folder.decoded} first sync from UID ${folderState.lastUid}`,
			);
		} else if (needsUidValidityReset(state, wire, validity)) {
			// 已由上面的 validityChanged 分支覆盖；保留兜底以防状态被外部改写。
			snapshotState = await resetSnapshot(this.dataDir, wire, validity);
			folderState = createFolderState(
				validity,
				status.uidNext,
				config.sinceDays,
			);
			state.folders[key] = folderState;
		}

		if (!snapshotState) {
			console.info(
				`IMAP: ${folder.decoded} snapshot ${snapshot.status}, rebuilding`,
			);
			snapshotState = await this.#rebuildSnapshot(
				session,
				wire,
				validity,
				config,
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
				config,
				batch,
			);
			if (built.updates.length > 0) yield { updates: built.updates };
			folderState = advanceIncremental(folderState, batch);
			state.folders[key] = folderState;
			snapshotState = setSnapshotEntries(snapshotState, built.entries);
			await saveSnapshot(this.dataDir, wire, snapshotState);
			// 已尝试的 UID 都计入本轮预算（含抓取前被删除的）。
			budget.remaining -= batch.length;
			console.info(
				`IMAP: ${folder.decoded} new ${batch.length} (${built.missing.length} missing), remaining budget ${budget.remaining}`,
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
					config,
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
				await saveSnapshot(this.dataDir, wire, snapshotState);
				budget.remaining -= batch.length;
				console.info(
					`IMAP: ${folder.decoded} backfill ${batch.length} (${built.missing.length} missing), remaining budget ${budget.remaining}`,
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
					wire,
					validity,
				);
				folderState = createFolderState(
					validity,
					status.uidNext,
					config.sinceDays,
				);
				state.folders[key] = folderState;
				console.info(
					`IMAP: ${folder.decoded} ${removed.length} uids vanished, treated as rebuild`,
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
					await saveSnapshot(this.dataDir, wire, snapshotState);
					console.info(
						`IMAP: ${folder.decoded} deleted ${removed.length}`,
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
		folder: string,
		uidValidity: string,
		config: NormalizedConfig,
	): Promise<UidSnapshot> {
		const uids = await session.searchAll();
		const snapshot = emptySnapshot(uidValidity);
		const entries: [number, string][] = [];
		for (const uid of uids) {
			entries.push([
				uid,
				await docIdFor(config.accountId, folder, uidValidity, uid),
			]);
		}
		const next = setSnapshotEntries(snapshot, entries);
		await saveSnapshot(this.dataDir, folder, next);
		return next;
	}

	async #fetchAndBuild(
		session: ImapSession,
		folder: string,
		uidValidity: string,
		config: NormalizedConfig,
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
				config.accountId,
				folder,
				uidValidity,
				uid,
			);
			const doc = await this.#buildDoc(
				{ id, folder, uidValidity, config, meta },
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
			config: NormalizedConfig;
			meta: MessageMeta;
		},
		raw?: Uint8Array,
		header?: Uint8Array,
	): Promise<WireDoc> {
		const { id, folder, uidValidity, config, meta } = context;
		const updatedAt = Number.isNaN(meta.internalDate.getTime())
			? new Date().toISOString()
			: meta.internalDate.toISOString();
		const baseMetadata = {
			uid: meta.uid,
			uid_validity: uidValidity,
			folder,
			account_id: config.accountId,
			size: meta.size,
			flags: meta.flags,
		};

		if (raw) {
			try {
				const parsed = await parseEmail(raw, {
					folder,
					uid: meta.uid,
					uidValidity,
					accountId: config.accountId,
				});
				return {
					id,
					title: parsed.title,
					content: parsed.content,
					content_format: 'markdown',
					doc_updated_at: updatedAt,
					doc_type: 'mail:message',
					metadata: asMetadata({
						...baseMetadata,
						...parsed.metadata,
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
		const from = email.from?.name || email.from?.address || '';
		const date = email.date ? new Date(email.date) : null;
		const validDate = date && !Number.isNaN(date.getTime()) ? date : null;
		const title = [
			subject || '(无主题)',
			from,
			validDate ? formatDate(validDate) : '',
		]
			.filter(Boolean).join(' · ');
		return {
			title,
			metadata: {
				...(email.messageId ? { message_id: email.messageId } : {}),
				...(subject ? { subject } : {}),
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

function normalizeConfig(config: ManifestConfig): NormalizedConfig {
	const server = String(config.server ?? '').trim();
	if (!server) {
		throw new Error('请在配置中填写 IMAP 服务器，例如 imap.163.com:993');
	}
	const address = parseServer(server);
	const username = String(config.username ?? '').trim();
	if (!username) throw new Error('请在配置中填写邮箱账号');
	const password = String(config.password ?? '');
	if (!password) {
		throw new Error(
			'请在配置中填写授权码 / 应用专用密码（不是网页登录密码）',
		);
	}
	const security = config.security === 'starttls' ? 'starttls' : 'ssl';
	const folderList = String(config.folders ?? 'INBOX')
		.split(/[,，;；\n]/)
		.map((item) => item.trim())
		.filter(Boolean);
	const folders = folderList.length > 0 ? folderList : ['INBOX'];
	const sinceDays = Math.min(
		SEARCH_DATE_BUDGET,
		toSinceDays(config.since_days ?? 90),
	);
	const maxMessages = clamp(config.max_messages ?? 200, 1, 1000);
	return {
		server,
		host: address.host,
		security,
		username,
		password,
		folders: [...new Set(folders)],
		sinceDays,
		maxMessages,
		verifyTls: config.verify_tls !== false,
		accountId: `${username}@${address.host}`,
		// 与 manifest.json 的 version 保持一致；发布时同步修改。
		appVersion: '0.1.0',
	};
}

function clamp(value: unknown, min: number, max: number): number {
	const number = Number(value);
	if (!Number.isFinite(number)) return min;
	return Math.min(max, Math.max(min, Math.trunc(number)));
}

// 保留给测试：确认 UID 数值归一化与状态模块一致。
export const __testing = { toUid, docIdFor };
