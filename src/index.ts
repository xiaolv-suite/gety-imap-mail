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
import { MANIFEST_VERSION } from './gen/version.ts';
import {
	type AccountDiagnostics,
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
import { redactSensitive } from './mail/templates/redact.ts';
import {
	extractAttachments,
	type ExtractedAttachment,
} from './mail/attachments/index.ts';
import {
	docIdsForUids,
	emptySnapshot,
	loadSnapshot,
	removedUids,
	removeSnapshot,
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
	extractAttachments: boolean;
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
		const failures: Array<{ slot: number; username: string; message: string }> =
			[];
		const nowIso = new Date().toISOString();
		state.diagnostics ??= { accounts: {} };
		const activeSlots = new Set(
			config.accounts.map((account) => account.slot),
		);
		// 账号被移出配置：删除它的文档、快照、线程父文档与诊断，避免隐私残留。
		for (const [key, entry] of Object.entries(state.diagnostics.accounts)) {
			if (activeSlots.has(entry.slot)) continue;
			yield* this.#cleanupAccount(state, key, entry);
		}
		// 同一槽位换了邮箱：按旧身份清理后，再按新账号重新同步。
		for (const account of config.accounts) {
			const entry = state.diagnostics.accounts[String(account.slot)];
			if (!entry?.username || !entry.host) continue;
			if (`${entry.username}@${entry.host}` === account.accountId) continue;
			yield* this.#cleanupAccount(state, String(account.slot), entry);
		}
		for (const account of config.accounts) {
			const key = String(account.slot);
			const entry = state.diagnostics.accounts[key] ?? {
				slot: account.slot,
				username: account.username,
				host: account.host,
				folders: {},
			};
			entry.username = account.username;
			entry.host = account.host;
			entry.lastError = undefined;
			for (const folder of Object.values(entry.folders)) {
				folder.newThisRound = 0;
			}
			state.diagnostics.accounts[key] = entry;
		}

		// OTP 降噪：24h 后删除；删除记录保留 7 天；总量上限 500。
		state.otpNoise ??= [];
		const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
		const cutoff7d = Date.now() - 7 * 24 * 60 * 60 * 1000;
		const toDelete = state.otpNoise.filter((entry) =>
			!entry.deletedAt && Date.parse(entry.emittedAt) <= cutoff24h
		);
		if (toDelete.length > 0) {
			yield { updates: toDelete.map((entry) => del(entry.id)) };
			for (const entry of toDelete) entry.deletedAt = nowIso;
		}
		state.otpNoise = state.otpNoise
			.filter((entry) =>
				!entry.deletedAt || Date.parse(entry.deletedAt) > cutoff7d
			)
			.sort((a, b) => Date.parse(b.emittedAt) - Date.parse(a.emittedAt))
			.slice(0, 500);

		for (const account of config.accounts) {
			signal.throwIfAborted();
			let session: ImapSession | null = null;
			let currentNamespace: string | null = null;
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
				const folders = await session.list();
				// 先解析全部配置文件夹：任一缺失就让该账号失败，不做删除，避免误删。
				const resolved: Array<{ folder: MailFolder; namespace: string }> = [];
				for (const requested of config.folders) {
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
					resolved.push({ folder, namespace });
				}
				// 文件夹从配置移除：删除它的文档、快照与诊断行。
				const activeNamespaces = new Set(
					resolved.map((item) => folderKey(item.namespace)),
				);
				for (const [key, folderState] of Object.entries(state.folders)) {
					if (folderState.accountId !== account.accountId) continue;
					if (activeNamespaces.has(key)) continue;
					const snapshot = await loadSnapshot(this.dataDir, key);
					if (snapshot.status === 'ok') {
						yield* this.#deleteBatches(
							docIdsForUids(
								snapshot.snapshot,
								snapshot.snapshot.entries.keys(),
							),
						);
					}
					await removeSnapshot(this.dataDir, key);
					delete state.folders[key];
					const diagEntry = state.diagnostics?.accounts[String(account.slot)];
					if (diagEntry) {
						for (const namespace of Object.keys(diagEntry.folders)) {
							if (folderKey(namespace) === key) {
								delete diagEntry.folders[namespace];
							}
						}
					}
					console.info(
						`IMAP: 账号 ${account.slot} 文件夹 ${key} 已不在配置中，删除其文档`,
					);
				}
				// 每个账号一份预算，跨该账号的所有文件夹共用。
				const budget = { remaining: config.maxMessages };
				for (const { folder, namespace } of resolved) {
					signal.throwIfAborted();
					currentNamespace = namespace;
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
				if (signal.aborted) throw error;
				const wrapped = accountError(account, error);
				const message = sanitizePollError(wrapped.message);
				failures.push({
					slot: account.slot,
					username: account.username,
					message,
				});
				const diag = state.diagnostics?.accounts[String(account.slot)];
				if (diag) diag.lastError = message;
				if (currentNamespace) {
					folderDiagnostics(state, account, currentNamespace).lastError =
						message;
				}
				console.info(
					`IMAP: 账号 ${account.slot}（${account.username}）失败：${message}`,
				);
			} finally {
				await session?.close().catch(() => undefined);
			}
		}

		const summary = config.accounts.map((account) => {
			const failed = failures.find((item) => item.slot === account.slot);
			return failed
				? `账号${account.slot} 失败: ${failed.message}`
				: `账号${account.slot} ok`;
		}).join(', ');
		console.info(
			`IMAP: poll done; ${summary}; state ${estimateStateBytes(state)} bytes`,
		);

		const diagDoc = stabilizeDiagnostics(
			state,
			diagnosticsDoc(state, '1970-01-01T00:00:00.000Z'),
			nowIso,
		);
		if (
			config.accounts.length > 0 &&
			failures.length === config.accounts.length
		) {
			yield { updates: [upsert(diagDoc)] };
			throw new Error(
				`全部 ${config.accounts.length} 个账号同步失败：${
					failures.map((item) =>
						`账号 ${item.slot}（${item.username}）：${item.message}`
					).join('；')
				}`,
			);
		}

		yield { updates: [upsert(diagDoc)], state };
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
		let emittedDocs = 0;
		let backfillRemaining = 0;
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
		// 槽位换了邮箱：doc id 与快照都含账号，直接按重建处理，避免沿用旧游标。
		const accountChanged = folderState?.accountId !== undefined &&
			folderState.accountId !== account.accountId;

		if (validityChanged || uidNextRolledBack || accountChanged) {
			const known = snapshotState?.entries ?? new Map<number, string>();
			if (!snapshotState || known.size === 0) {
				console.info(
					`IMAP: 账号 ${account.slot} ${folder.decoded} 账号或 UIDVALIDITY 变化但本地 UID 快照缺失/为空，旧文档未能删除；重建后可能有残留，可在 Gety 里执行「重建索引」`,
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
				Date.now(),
				account.accountId,
			);
			state.folders[key] = folderState;
			console.info(
				`IMAP: 账号 ${account.slot} ${folder.decoded} ${
					accountChanged
						? `account -> ${account.accountId}`
						: `uidvalidity -> ${validity}`
				}, rebuilt`,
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
				Date.now(),
				account.accountId,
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
				Date.now(),
				account.accountId,
			);
			state.folders[key] = folderState;
		}
		// 旧版本 state 没有 accountId：首次同步时补上，之后才能按账号清理/重置。
		if (folderState && folderState.accountId !== account.accountId) {
			folderState = { ...folderState, accountId: account.accountId };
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
				config,
				state,
				batch,
			);
			if (built.updates.length > 0) yield { updates: built.updates };
			recordOtpNoise(state, built.updates);
			emittedDocs += built.entries.length;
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
					config,
					state,
					batch,
				);
				if (built.updates.length > 0) {
					yield { updates: built.updates };
				}
				recordOtpNoise(state, built.updates);
				emittedDocs += built.entries.length;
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
			backfillRemaining = folderState.backfill?.active
				? Math.max(0, candidates.length - backfillIndex)
				: 0;
			if (
				folderState.backfill?.active && backfillIndex >= candidates.length
			) {
				folderState = finishBackfill(folderState);
				state.folders[key] = folderState;
				backfillRemaining = 0;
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
					Date.now(),
					account.accountId,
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

		const diag = folderDiagnostics(state, account, namespace);
		if (!diag.lastSuccessAt || emittedDocs > 0) {
			diag.lastSuccessAt = new Date().toISOString();
		}
		diag.uidValidity = validity;
		diag.lastUid = folderState.lastUid;
		diag.newThisRound = (diag.newThisRound ?? 0) + emittedDocs;
		diag.totalIndexed = (diag.totalIndexed ?? 0) + emittedDocs;
		diag.backfillRemaining = backfillRemaining;
		delete diag.lastError;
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

	/** 旧账号身份失效（移出配置或同槽位换邮箱）：删文档、快照、线程父文档与诊断。 */
	async *#cleanupAccount(
		state: ImapState,
		key: string,
		entry: AccountDiagnostics,
	): AsyncGenerator<PollResult, void, unknown> {
		const accountId = `${entry.username}@${entry.host}`;
		const namespaces = new Set<string>();
		for (const namespace of Object.keys(entry.folders)) {
			namespaces.add(folderKey(namespace));
		}
		for (const [folder, folderState] of Object.entries(state.folders)) {
			if (folderState.accountId === accountId) {
				namespaces.add(folderKey(folder));
			}
		}
		let deleted = 0;
		for (const namespace of namespaces) {
			const snapshot = await loadSnapshot(this.dataDir, namespace);
			if (snapshot.status === 'ok') {
				const ids = docIdsForUids(
					snapshot.snapshot,
					snapshot.snapshot.entries.keys(),
				);
				deleted += ids.length;
				yield* this.#deleteBatches(ids);
			} else if (snapshot.status === 'invalid') {
				console.info(
					`IMAP: 账号 ${entry.slot} ${namespace} UID 快照损坏，旧文档可能残留；可在 Gety 里执行「重建索引」`,
				);
			}
			await removeSnapshot(this.dataDir, namespace);
			delete state.folders[namespace];
		}
		const threads = state.threads ?? {};
		for (const [threadId, thread] of Object.entries(threads)) {
			if (thread.accountId !== accountId) continue;
			yield { updates: [del(`mail:thread:${threadId}`)] };
			delete threads[threadId];
		}
		delete state.diagnostics?.accounts[key];
		console.info(
			`IMAP: 账号 ${entry.slot} 旧账号状态已清理，删除 ${deleted} 篇文档及本地状态`,
		);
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
		config: NormalizedConfig,
		state: ImapState,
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
		const threads = new Set<string>();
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
				{ id, folder, uidValidity, account, config, meta },
				rawMap.get(uid),
				headerMap.get(uid),
			);
			const metadata = doc.metadata as unknown as Record<string, unknown>;
			const isOtp = metadata?.category === 'otp';
			const deletedOtp = isOtp &&
				(state.otpNoise ?? []).some((entry) =>
					entry.id === doc.id && entry.deletedAt
				);
			if (!isOtp) {
				const threadId = attachThread(doc, state);
				if (threadId) threads.add(threadId);
			}
			if (!deletedOtp) updates.push(upsert(doc));
			entries.push([uid, id]);
		}
		for (const threadId of threads) {
			const thread = state.threads?.[threadId];
			if (thread) updates.push(upsert(threadDoc(threadId, thread)));
		}
		return { updates, entries, missing };
	}

	async #buildDoc(
		context: {
			id: string;
			folder: string;
			uidValidity: string;
			account: AccountConfig;
			config: NormalizedConfig;
			meta: MessageMeta;
		},
		raw?: Uint8Array,
		header?: Uint8Array,
	): Promise<WireDoc> {
		const { id, folder, uidValidity, account, config, meta } = context;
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
					keepImageAlt: true,
					maxImageCount: 10,
				});
				const rendered = renderEmail(parsed);
				const attachments = parsed.metadata.attachments ?? [];
				const extracted = config.extractAttachments && attachments.length > 0
					? await extractAttachmentTexts(raw)
					: [];
				const category = String(
					(rendered.metadata as unknown as Record<string, unknown>).category ??
						'other',
				);
				const sanitize = (value: string): string =>
					category === 'otp'
						? hideOtpPreservingDates(
							redactSensitive(maskCardLikeNumbers(value)).text,
						)
						: redactSensitive(maskCardLikeNumbers(value)).text;
				const sanitizeName = (value: string): string =>
					category === 'otp'
						? hideOtpPreservingDates(
							redactSensitive(maskCardLikeNumbers(value)).text,
						)
						: redactSensitive(maskCardLikeNumbers(value)).text;
				const safeAttachments = attachments.map((attachment) => ({
					...attachment,
					filename: sanitizeName(attachment.filename),
				}));
				const safeExtracted = extracted.map((item) => ({
					...item,
					filename: sanitizeName(item.filename),
					...(item.text ? { text: sanitize(item.text) } : {}),
				}));
				const safeContent = category === 'otp'
					? hideOtpPreservingDates(
						redactSensitive(maskCardLikeNumbers(rendered.content)).text,
					)
					: redactSensitive(maskCardLikeNumbers(rendered.content)).text;
				const mailboxLine = attachments.length > 0
					? mailboxLink(account.host, parsed.metadata, rendered.metadata)
					: '';
				const content = [
					safeContent,
					mailboxLine,
					attachments.length > 0
						? formatAttachmentSection(safeAttachments, safeExtracted)
						: '',
				].filter(Boolean).join('\n\n');
				const redactions = collectRedactions(
					category,
					parsed.metadata.subject,
					parsed.content,
					attachments,
					extracted,
				);
				return {
					id,
					title: rendered.title,
					content,
					content_format: 'markdown',
					doc_updated_at: updatedAt,
					doc_type: 'mail:message',
					...(category === 'otp' ? { hide_from_search: true } : {}),
					metadata: asMetadata({
						...baseMetadata,
						...rendered.metadata,
						...(attachments.length > 0
							? {
								attachments: safeAttachments,
								attachment_names: safeAttachments
									.map((item) => item.filename)
									.filter(Boolean),
							}
							: {}),
						...(redactions.length > 0
							? { redactions: redactions.join(',') }
							: {}),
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

interface AttachmentMetaLike {
	filename: string;
	mime: string;
	size: number;
}

/** OTP 文本/文件名：保护合法日期时间，隐藏其余 4–8 位验证码数字。 */
function hideOtpPreservingDates(value: string): string {
	const protectedValues: string[] = [];
	const keep = (match: string): string => {
		protectedValues.push(match);
		return `\uE000${protectedValues.length - 1}\uE001`;
	};
	let text = value.replace(
		/\b(\d{4})([-/.])(\d{1,2})\2(\d{1,2})\b/g,
		(match, _year: string, _sep: string, month: string, day: string) => {
			const valid = Number(month) >= 1 && Number(month) <= 12 &&
				Number(day) >= 1 && Number(day) <= 31;
			return valid ? keep(match) : '[验证码已隐藏]';
		},
	);
	text = text.replace(
		/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g,
		(
			match,
			hour: string,
			minute: string,
			second: string | undefined,
		) => {
			const valid = Number(hour) <= 23 && Number(minute) <= 59 &&
				(second === undefined || Number(second) <= 59);
			return valid ? keep(match) : '[验证码已隐藏]';
		},
	);
	text = text.replace(/(?<!\d)\d{4,8}(?!\d)/g, '[验证码已隐藏]');
	return text.replace(
		/\uE000(\d+)\uE001/g,
		(_, index: string) => protectedValues[Number(index)] ?? '',
	);
}

function maskCardLikeNumbers(value: string): string {
	return value.replace(/\d{13,19}/g, (digits) => {
		if (!luhnValid(digits)) return digits;
		return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
	});
}

function luhnValid(digits: string): boolean {
	let sum = 0;
	let double = false;
	for (let i = digits.length - 1; i >= 0; i -= 1) {
		let number = Number(digits[i]);
		if (double) {
			number *= 2;
			if (number > 9) number -= 9;
		}
		sum += number;
		double = !double;
	}
	return sum % 10 === 0;
}

const ATTACHMENT_REASONS: Record<string, string> = {
	'empty': '空附件',
	'too-large-file': '超过 10MB，未提取',
	'too-large-total': '附件总量超限，未提取',
	'attachment-limit': '超过 3 个，仅列名',
	'unsupported-type': '类型不支持提取',
	'scanned-pdf': '扫描件无文本',
	'encrypted-pdf': 'PDF 已加密',
	'empty-text': '没有可提取文本',
	'timeout': '提取超时',
	'extract-failed': '提取失败',
	'cjk-font-missing': 'PDF 中文提取受限',
	'xml-preferred': '已用同封 XML 发票提取',
	'too-large-uncompressed': '附件解压过大，已跳过',
	'too-many-entries': '附件条目过多，已跳过',
};

/** 二次解析整封邮件以取附件字节；仅在存在附件且开启提取时调用。 */
async function extractAttachmentTexts(
	raw: Uint8Array,
): Promise<ExtractedAttachment[]> {
	const email: Email = await PostalMime.parse(raw, {
		attachmentEncoding: 'base64',
	} as never);
	const parts = (email.attachments ?? []).map((item) => ({
		filename: item.filename ?? '',
		mime: item.mimeType ?? '',
		content: attachmentBytes(item.content, item.encoding),
		...(item.disposition ? { disposition: item.disposition } : {}),
		...(item.contentId ? { cid: item.contentId } : {}),
	}));
	return await extractAttachments(parts, { maxAttachments: 3 });
}

function attachmentBytes(
	content: ArrayBuffer | Uint8Array | string,
	encoding?: 'base64' | 'utf8',
): Uint8Array {
	if (typeof content === 'string') {
		if (encoding === 'base64') {
			try {
				const binary = atob(content);
				const bytes = new Uint8Array(binary.length);
				for (let i = 0; i < binary.length; i += 1) {
					bytes[i] = binary.charCodeAt(i);
				}
				return bytes;
			} catch {
				return new Uint8Array(0);
			}
		}
		return new TextEncoder().encode(content);
	}
	if (content instanceof Uint8Array) return content;
	return new Uint8Array(content);
}

function escapeMarkdownText(value: string): string {
	return String(value ?? '')
		.replace(/[\r\n\t]+/g, ' ')
		.replace(/[\\`[\]()<>]/g, (char) => `\\${char}`)
		.trim();
}

export function attachThread(doc: WireDoc, state: ImapState): string {
	const metadata = doc.metadata as unknown as Record<string, unknown>;
	const threadId = typeof metadata?.thread_id === 'string'
		? metadata.thread_id.trim()
		: '';
	if (!threadId) return '';
	doc.parent_id = `mail:thread:${threadId}`;
	updateThreadState(state, threadId, doc, metadata);
	return threadId;
}

function updateThreadState(
	state: ImapState,
	threadId: string,
	doc: WireDoc,
	metadata: Record<string, unknown>,
): void {
	state.threads ??= {};
	const subject = String(
		metadata.thread_subject ?? metadata.subject ?? '(无主题)',
	).slice(0, 120);
	const date = doc.doc_updated_at ?? new Date().toISOString();
	const previous = state.threads[threadId];
	const dedupeKey = typeof metadata.message_id === 'string' &&
			metadata.message_id.trim()
		? metadata.message_id.trim()
		: doc.id;
	const accountId = typeof metadata.account_id === 'string'
		? metadata.account_id.trim()
		: '';
	if (previous?.ids?.includes(dedupeKey)) {
		if (accountId && !previous.accountId) previous.accountId = accountId;
		return;
	}
	if (!previous && Object.keys(state.threads).length >= 2000) {
		const oldest = Object.entries(state.threads).sort((a, b) =>
			a[1].lastDate.localeCompare(b[1].lastDate)
		)[0];
		if (oldest) {
			delete state.threads[oldest[0]];
		}
	}
	const ids = previous?.ids ?? [];
	ids.push(dedupeKey);
	if (ids.length > 50) ids.splice(0, ids.length - 50);
	state.threads[threadId] = {
		subject,
		count: (previous?.count ?? 0) + 1,
		lastDate: previous && previous.lastDate > date ? previous.lastDate : date,
		...(previous?.accountId || accountId
			? { accountId: previous?.accountId ?? accountId }
			: {}),
		ids,
	};
	enforceThreadIdBudget(state);
}

function enforceThreadIdBudget(state: ImapState): void {
	const total = () =>
		Object.values(state.threads ?? {}).reduce(
			(sum, thread) => sum + (thread.ids?.length ?? 0),
			0,
		);
	while (total() > 20_000) {
		const oldest = Object.entries(state.threads ?? {}).sort((a, b) =>
			a[1].lastDate.localeCompare(b[1].lastDate)
		).find(([, thread]) => (thread.ids?.length ?? 0) > 0);
		if (!oldest) break;
		oldest[1].ids = [];
	}
}

function threadDoc(
	threadId: string,
	thread: { subject: string; count: number; lastDate: string },
): WireDoc {
	return {
		id: `mail:thread:${threadId}`,
		title: `会话：${thread.subject}`.slice(0, 120),
		content: `本会话共 ${thread.count} 封，最近 ${
			thread.lastDate.slice(0, 10)
		}`,
		content_format: 'markdown',
		doc_type: 'mail:thread',
		doc_updated_at: thread.lastDate,
		metadata: asMetadata({
			thread_id: threadId,
			thread_subject: thread.subject,
			thread_count: thread.count,
		}),
	};
}

function recordOtpNoise(state: ImapState, updates: DocUpdate[]): void {
	state.otpNoise ??= [];
	const seen = new Set(state.otpNoise.map((entry) => entry.id));
	for (const update of updates) {
		if (update.kind !== 'upsert') continue;
		const doc = update.doc;
		const metadata = doc.metadata as unknown as Record<string, unknown>;
		if (metadata?.category !== 'otp') continue;
		if (seen.has(doc.id)) continue;
		seen.add(doc.id);
		state.otpNoise.push({
			id: doc.id,
			emittedAt: new Date().toISOString(),
		});
	}
}

function folderDiagnostics(
	state: ImapState,
	account: AccountConfig,
	namespace: string,
): import('./imap/state.ts').FolderDiagnostics {
	state.diagnostics ??= { accounts: {} };
	const key = String(account.slot);
	const entry = state.diagnostics.accounts[key] ?? {
		slot: account.slot,
		username: account.username,
		host: account.host,
		folders: {},
	};
	entry.folders[namespace] ??= {};
	state.diagnostics.accounts[key] = entry;
	return entry.folders[namespace];
}

function contentSignature(value: string): string {
	let hash = 2166136261;
	for (let i = 0; i < value.length; i += 1) {
		hash ^= value.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(16);
}

function stabilizeDiagnostics(
	state: ImapState,
	doc: WireDoc,
	now: string,
): WireDoc {
	state.diagnostics ??= { accounts: {} };
	const signature = contentSignature(doc.content ?? '');
	if (
		state.diagnostics.signature === signature && state.diagnostics.updatedAt
	) {
		doc.doc_updated_at = state.diagnostics.updatedAt;
		doc.metadata = asMetadata({ updated_at: state.diagnostics.updatedAt });
		return doc;
	}
	state.diagnostics.signature = signature;
	state.diagnostics.updatedAt = doc.doc_updated_at ?? now;
	return doc;
}

function diagnosticsDoc(state: ImapState, fallbackNow: string): WireDoc {
	const diagnostics = state.diagnostics ?? { accounts: {} };
	const successTimes = Object.values(diagnostics.accounts).flatMap((account) =>
		Object.values(account.folders).map((folder) => folder.lastSuccessAt ?? '')
	).filter(Boolean).sort();
	const latest = successTimes.at(-1) ??
		state.diagnostics?.updatedAt ??
		fallbackNow;
	const lines = ['# 邮件同步状态', '', `更新：${latest}`];
	const accounts = Object.values(diagnostics.accounts).sort((a, b) =>
		a.slot - b.slot
	);
	if (accounts.length === 0) lines.push('', '还没有同步过任何账号。');
	for (const account of accounts) {
		lines.push('', `## 账号 ${account.slot} · ${account.username}`);
		if (account.lastError) {
			lines.push(`> 最近错误：${account.lastError}`);
		}
		const folders = Object.entries(account.folders).sort((a, b) =>
			a[0].localeCompare(b[0])
		);
		if (folders.length === 0) {
			lines.push('', '（还没有文件夹记录）');
			continue;
		}
		lines.push(
			'',
			'| 文件夹 | 最近成功 | UIDVALIDITY | Last UID | 本轮新增 | 回填剩余 | 总收录 | 最近错误 |',
			'| --- | --- | --- | --- | --- | --- | --- | --- |',
		);
		for (const [name, folder] of folders) {
			lines.push(
				`| ${cell(name)} | ${cell(folder.lastSuccessAt ?? '-')} | ${
					cell(folder.uidValidity ?? '-')
				} | ${folder.lastUid ?? '-'} | ${folder.newThisRound ?? 0} | ${
					folder.backfillRemaining ?? 0
				} | ${folder.totalIndexed ?? 0} | ${cell(folder.lastError ?? '-')} |`,
			);
		}
	}
	return {
		id: 'mail:diagnostics',
		title: '邮件同步状态',
		content: lines.join('\n'),
		content_format: 'markdown',
		doc_type: 'mail:diagnostics',
		doc_updated_at: latest,
		metadata: asMetadata({ updated_at: latest }),
	};
}

function cell(value: string): string {
	return value.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
}

function mailboxLink(
	host: string,
	parsedMetadata: { message_id?: string; subject: string },
	renderedMetadata: { subject?: string },
): string {
	const name = host.toLowerCase();
	const subject = escapeMarkdownText(
		(renderedMetadata.subject ?? parsedMetadata.subject ?? '').slice(0, 60),
	);
	const label = subject ? `（可搜主题：${subject}）` : '';
	if (name === 'imap.gmail.com' || name === 'imap.googlemail.com') {
		const messageId = parsedMetadata.message_id;
		if (!messageId) return '';
		const query = encodeURIComponent(`rfc822msgid:${messageId}`);
		return `- 原邮箱查看：[在原邮箱打开这封](https://mail.google.com/mail/u/0/#search/${query})`;
	}
	const map: Record<string, [string, string]> = {
		'imap.qq.com': ['https://mail.qq.com/', 'QQ 邮箱'],
		'imap.foxmail.com': ['https://mail.qq.com/', 'QQ 邮箱'],
		'imap.163.com': ['https://mail.163.com/', '163 邮箱'],
		'imap.126.com': ['https://mail.126.com/', '126 邮箱'],
		'imap.mail.me.com': ['https://www.icloud.com/mail', 'iCloud 邮箱'],
		'imap.fastmail.com': ['https://app.fastmail.com/mail', 'Fastmail'],
	};
	const entry = map[name];
	if (!entry) return '';
	return `- 原邮箱查看：[打开 ${entry[1]}](${entry[0]})${label}`;
}

function collectRedactions(
	category: string,
	subject: string,
	content: string,
	attachments: readonly AttachmentMetaLike[],
	extracted: readonly ExtractedAttachment[],
): string[] {
	const found = new Set<string>();
	const add = (text: string | undefined): void => {
		if (!text) return;
		for (const item of redactSensitive(text).redactions) found.add(item);
	};
	add(subject);
	add(content);
	for (const attachment of attachments) add(attachment.filename);
	for (const item of extracted) {
		add(item.filename);
		add(item.text);
	}
	if (category === 'otp') found.add('otp');
	return [...found].sort();
}

function formatAttachmentSection(
	attachments: readonly AttachmentMetaLike[],
	extracted: readonly ExtractedAttachment[],
): string {
	const lines = ['## 附件'];
	attachments.forEach((attachment, index) => {
		const item = extracted[index];
		const label = item?.note
			? `（${item.note}）`
			: item?.reason
			? `（${ATTACHMENT_REASONS[item.reason] ?? '未提取'}）`
			: '';
		lines.push(
			`- ${attachment.filename || '(未命名)'}（${
				formatBytes(attachment.size)
			}）${label}`,
		);
	});
	for (const item of extracted) {
		if (!item.text) continue;
		lines.push('', `### ${item.filename || '附件'} 文本`, item.text);
	}
	return lines.join('\n');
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
		extractAttachments: config.extract_attachments !== false,
		folders,
		sinceDays,
		maxMessages,
		verifyTls,
		appVersion: MANIFEST_VERSION || '0.0.0',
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

/** 汇总日志用：去掉 LOGIN/AUTHENTICATE 后的凭据，并限制长度。 */
function sanitizePollError(message: string): string {
	return String(message ?? '')
		.replace(
			/(LOGIN|AUTHENTICATE)\s+(?:"[^"]*"|\S+)(?:\s+(?:"[^"]*"|\S+))?/gi,
			'$1 ***',
		)
		.slice(0, 240);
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
export const __testing = {
	toUid,
	stabilizeDiagnostics,
	docIdFor,
	normalizeConfig,
	mailboxLink,
	attachThread,
	threadDoc,
	diagnosticsDoc,
};
