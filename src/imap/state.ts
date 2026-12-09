/**
 * IMAP 增量同步状态（纯数据 + 纯函数）。
 *
 * 设计约束（topic#87）：
 * - 每个文件夹只保存游标，不保存 UID 列表；UID 列表在 dataDir 快照里。
 * - 删除只按「已索引 UID 快照 vs 当前 UID SEARCH ALL」对比，禁止用 UID 缺口推断。
 * - 全量删除扫描固定 24h 或 20 轮，取先到者（v1 不加配置项）。
 * - 文件夹游标很小；线程/OTP 记录另有预算（线程 2000、全局 20000 个 id、
 *   OTP 500 条），整份 state 必须远低于 Gety 的 16 MiB 上限。
 */

export const STATE_VERSION = 1 as const;
export const DEFAULT_FULL_SCAN_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_FULL_SCAN_POLLS = 20;

export interface BackfillState {
	/** 只处理小于该值的 UID；初始为创建时的最大 UID + 1。 */
	beforeUid: number;
	/** 0 表示回填整个邮箱。 */
	sinceDays: number;
	active: boolean;
}

export interface FolderState {
	/** 服务器返回的 UIDVALIDITY，按字符串保存，避免大整数精度问题。 */
	uidValidity: string;
	/** 同步该文件夹的账号；账号槽位换了邮箱时据此重置，避免沿用旧游标。 */
	accountId?: string;
	/** 已处理的最大 UID（新邮件游标）。 */
	lastUid: number;
	/** 上次成功完成全量 UID 对比的时间（RFC3339）。 */
	lastFullScanAt?: string;
	/** 距上次全量扫描的轮数。 */
	pollsSinceFullScan: number;
	/** since_days > 0 的首次回填；完成后 active=false。 */
	backfill?: BackfillState;
}

export interface FolderDiagnostics {
	lastSuccessAt?: string;
	lastError?: string;
	uidValidity?: string;
	lastUid?: number;
	newThisRound?: number;
	backfillRemaining?: number;
	totalIndexed?: number;
}

export interface AccountDiagnostics {
	slot: number;
	username: string;
	host: string;
	lastError?: string;
	folders: Record<string, FolderDiagnostics>;
}

export interface DiagnosticsState {
	updatedAt?: string;
	signature?: string;
	accounts: Record<string, AccountDiagnostics>;
}

export interface OtpNoiseEntry {
	id: string;
	emittedAt: string;
	deletedAt?: string;
}

export interface ThreadState {
	subject: string;
	count: number;
	lastDate: string;
	/** 会话所属账号（用于删除账号时清理父文档）。 */
	accountId?: string;
	/** 已计数的消息 message-id（每线程最多 50 个，重投去重用）。 */
	ids?: string[];
}

export interface ImapState {
	v: typeof STATE_VERSION;
	folders: Record<string, FolderState>;
	diagnostics?: DiagnosticsState;
	otpNoise?: OtpNoiseEntry[];
	threads?: Record<string, ThreadState>;
}

export interface FullScanPolicy {
	intervalMs?: number;
	maxPolls?: number;
}

export interface IncrementalRange {
	from: number;
	to: number;
}

const MAX_SAFE_UID = Number.MAX_SAFE_INTEGER;

export function emptyState(): ImapState {
	return { v: STATE_VERSION, folders: {} };
}

/** 文件夹 key：去空白 + NFC；保留大小写，IMAP 文件夹名本身可能区分大小写。 */
export function folderKey(name: string): string {
	return String(name ?? '').trim().normalize('NFC');
}

export function toUid(value: unknown): number {
	const n = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(n) || n < 0) return 0;
	return Math.min(MAX_SAFE_UID, Math.trunc(n));
}

export function toSinceDays(value: unknown): number {
	const n = typeof value === 'number' ? value : Number(value);
	if (!Number.isFinite(n) || n <= 0) return 0;
	return Math.min(36500, Math.trunc(n));
}

/** 首次 SELECT 后建基线：已有邮件不会被增量阶段当成新邮件。 */
export function initialLastUid(uidNext: number): number {
	return Math.max(0, toUid(uidNext) - 1);
}

export function createFolderState(
	uidValidity: string | number,
	uidNext: number,
	sinceDays: number,
	now: number = Date.now(),
	accountId?: string,
): FolderState {
	const lastUid = initialLastUid(uidNext);
	return {
		uidValidity: String(uidValidity),
		...(accountId ? { accountId } : {}),
		lastUid,
		lastFullScanAt: new Date(now).toISOString(),
		pollsSinceFullScan: 0,
		backfill: {
			beforeUid: lastUid + 1,
			sinceDays: toSinceDays(sinceDays),
			active: true,
		},
	};
}

/** 防御式解析：未知版本/坏数据一律回到空状态，绝不猜测已有游标。 */
export function normalizeState(raw: unknown): ImapState {
	if (!raw || typeof raw !== 'object') return emptyState();
	const value = raw as {
		v?: unknown;
		folders?: unknown;
		diagnostics?: unknown;
		otpNoise?: unknown;
		threads?: unknown;
	};
	if (toUid(value.v) !== STATE_VERSION) return emptyState();
	const foldersRaw = value.folders;
	if (
		!foldersRaw || typeof foldersRaw !== 'object' || Array.isArray(foldersRaw)
	) {
		return emptyState();
	}
	const folders: Record<string, FolderState> = {};
	for (
		const [rawName, rawFolder] of Object.entries(
			foldersRaw as Record<string, unknown>,
		)
	) {
		if (!rawFolder || typeof rawFolder !== 'object') continue;
		const key = folderKey(rawName);
		if (!key) continue;
		const folder = rawFolder as Record<string, unknown>;
		const uidValidity = String(folder.uidValidity ?? '').trim();
		if (!uidValidity) continue;
		const lastUid = toUid(folder.lastUid);
		const backfillRaw = folder.backfill as Record<string, unknown> | undefined;
		const backfill = backfillRaw && typeof backfillRaw === 'object'
			? {
				beforeUid: Math.max(1, toUid(backfillRaw.beforeUid) || lastUid + 1),
				sinceDays: toSinceDays(backfillRaw.sinceDays),
				active: backfillRaw.active !== false,
			}
			: undefined;
		folders[key] = {
			uidValidity,
			...(typeof folder.accountId === 'string' && folder.accountId.trim()
				? { accountId: folder.accountId.trim() }
				: {}),
			lastUid,
			lastFullScanAt: typeof folder.lastFullScanAt === 'string'
				? folder.lastFullScanAt
				: undefined,
			pollsSinceFullScan: Math.max(0, toUid(folder.pollsSinceFullScan)),
			...(backfill ? { backfill } : {}),
		};
	}
	const diagnostics = normalizeDiagnostics(value.diagnostics);
	const otpNoise = normalizeOtpNoise(value.otpNoise);
	const threads = normalizeThreads(value.threads);
	return {
		v: STATE_VERSION,
		folders,
		...(diagnostics ? { diagnostics } : {}),
		...(otpNoise ? { otpNoise } : {}),
		...(threads ? { threads } : {}),
	};
}

function normalizeDiagnostics(raw: unknown): DiagnosticsState | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const value = raw as {
		updatedAt?: unknown;
		signature?: unknown;
		accounts?: unknown;
	};
	const accountsRaw = value.accounts;
	if (!accountsRaw || typeof accountsRaw !== 'object') return undefined;
	const accounts: Record<string, AccountDiagnostics> = {};
	for (
		const [key, accountRaw] of Object.entries(
			accountsRaw as Record<string, unknown>,
		)
	) {
		if (!accountRaw || typeof accountRaw !== 'object') continue;
		const account = accountRaw as Record<string, unknown>;
		const foldersRaw = account.folders;
		const folders: Record<string, FolderDiagnostics> = {};
		if (foldersRaw && typeof foldersRaw === 'object') {
			for (
				const [folder, folderRaw] of Object.entries(
					foldersRaw as Record<string, unknown>,
				)
			) {
				if (!folderRaw || typeof folderRaw !== 'object') continue;
				const item = folderRaw as Record<string, unknown>;
				folders[folder] = {
					...(typeof item.lastSuccessAt === 'string'
						? { lastSuccessAt: item.lastSuccessAt }
						: {}),
					...(typeof item.lastError === 'string'
						? { lastError: item.lastError }
						: {}),
					...(typeof item.uidValidity === 'string'
						? { uidValidity: item.uidValidity }
						: {}),
					...(typeof item.lastUid === 'number'
						? { lastUid: item.lastUid }
						: {}),
					...(typeof item.newThisRound === 'number'
						? { newThisRound: item.newThisRound }
						: {}),
					...(typeof item.backfillRemaining === 'number'
						? { backfillRemaining: item.backfillRemaining }
						: {}),
					...(typeof item.totalIndexed === 'number'
						? { totalIndexed: item.totalIndexed }
						: {}),
				};
			}
		}
		accounts[key] = {
			slot: toUid(account.slot),
			username: String(account.username ?? ''),
			host: String(account.host ?? ''),
			...(typeof account.lastError === 'string'
				? { lastError: account.lastError }
				: {}),
			folders,
		};
	}
	return {
		...(typeof value.updatedAt === 'string'
			? { updatedAt: value.updatedAt }
			: {}),
		...(typeof value.signature === 'string'
			? { signature: value.signature }
			: {}),
		accounts,
	};
}

function normalizeOtpNoise(raw: unknown): OtpNoiseEntry[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const out: OtpNoiseEntry[] = [];
	for (const item of raw) {
		if (!item || typeof item !== 'object') continue;
		const value = item as Record<string, unknown>;
		if (typeof value.id !== 'string' || !value.id) continue;
		if (typeof value.emittedAt !== 'string') continue;
		out.push({
			id: value.id,
			emittedAt: value.emittedAt,
			...(typeof value.deletedAt === 'string'
				? { deletedAt: value.deletedAt }
				: {}),
		});
	}
	return out;
}

function normalizeThreads(
	raw: unknown,
): Record<string, ThreadState> | undefined {
	if (!raw || typeof raw !== 'object') return undefined;
	const out: Record<string, ThreadState> = {};
	for (const [id, item] of Object.entries(raw as Record<string, unknown>)) {
		if (!item || typeof item !== 'object') continue;
		const value = item as Record<string, unknown>;
		if (
			typeof value.subject !== 'string' || typeof value.lastDate !== 'string'
		) continue;
		out[id] = {
			subject: value.subject,
			count: toUid(value.count),
			lastDate: value.lastDate,
			...(typeof value.accountId === 'string' && value.accountId.trim()
				? { accountId: value.accountId.trim() }
				: {}),
			ids: Array.isArray(value.ids)
				? value.ids
					.filter((item): item is string => typeof item === 'string')
					.slice(-50)
				: [],
		};
	}
	return out;
}

export function getFolderState(
	state: ImapState,
	folder: string,
): FolderState | undefined {
	return state.folders[folderKey(folder)];
}

/** UIDVALIDITY 变化（或 state 缺失）→ 该文件夹必须重置。 */
export function needsUidValidityReset(
	state: ImapState,
	folder: string,
	uidValidity: string | number,
): boolean {
	const current = getFolderState(state, folder);
	if (!current) return true;
	return current.uidValidity !== String(uidValidity);
}

/** 服务器 UIDNEXT 变小/压缩 UID 的防御检测。 */
export function needsUidNextReset(
	folderState: FolderState,
	uidNext: number,
): boolean {
	const next = toUid(uidNext);
	return next > 0 && next <= folderState.lastUid;
}

export function nextIncrementalRange(
	lastUid: number,
	uidNext: number,
): IncrementalRange | null {
	const from = toUid(lastUid) + 1;
	const to = toUid(uidNext) - 1;
	if (to < from) return null;
	return { from, to };
}

/** 服务器对 `n:*` 的防御：部分实现会返回最大 UID，即使它小于 n。 */
export function filterNewUids(
	uids: readonly number[],
	lastUid: number,
): number[] {
	return uids.map(toUid).filter((uid) => uid > lastUid).sort((a, b) => a - b);
}

export function filterBackfillUids(
	uids: readonly number[],
	beforeUid: number,
): number[] {
	return uids.map(toUid).filter((uid) => uid > 0 && uid < beforeUid).sort((
		a,
		b,
	) => b - a);
}

/** 推进新邮件游标（批次必须至少有一个 UID）。 */
export function advanceIncremental(
	folder: FolderState,
	uids: readonly number[],
): FolderState {
	if (uids.length === 0) return folder;
	const lastUid = Math.max(folder.lastUid, ...uids.map(toUid));
	return { ...folder, lastUid };
}

/** 推进回填游标：uids 按从新到旧处理，保留已处理的最小 UID。 */
export function advanceBackfill(
	folder: FolderState,
	uids: readonly number[],
): FolderState {
	if (!folder.backfill || uids.length === 0) return folder;
	const smallest = Math.min(...uids.map(toUid));
	return {
		...folder,
		backfill: {
			...folder.backfill,
			beforeUid: Math.min(folder.backfill.beforeUid, smallest),
		},
	};
}

export function finishBackfill(folder: FolderState): FolderState {
	if (!folder.backfill) return folder;
	return { ...folder, backfill: { ...folder.backfill, active: false } };
}

/** 每轮 SELECT 后递增；全量扫描完成时清零。 */
export function bumpPollCounter(folder: FolderState): FolderState {
	return { ...folder, pollsSinceFullScan: folder.pollsSinceFullScan + 1 };
}

export function isFullScanDue(
	folder: FolderState,
	now: number = Date.now(),
	policy: FullScanPolicy = {},
): boolean {
	const maxPolls = Math.max(
		1,
		toUid(policy.maxPolls ?? DEFAULT_FULL_SCAN_POLLS),
	);
	if (folder.pollsSinceFullScan >= maxPolls) return true;
	const interval = Math.max(
		0,
		policy.intervalMs ?? DEFAULT_FULL_SCAN_INTERVAL_MS,
	);
	if (!folder.lastFullScanAt) return true;
	const last = Date.parse(folder.lastFullScanAt);
	if (!Number.isFinite(last)) return true;
	return now - last >= interval;
}

export function completeFullScan(
	folder: FolderState,
	now: number = Date.now(),
): FolderState {
	return {
		...folder,
		lastFullScanAt: new Date(now).toISOString(),
		pollsSinceFullScan: 0,
	};
}

/** state 必须保持精简：文件夹游标很小；线程/OTP 预算见文件头，整体须远低于 16 MiB。 */
export function estimateStateBytes(state: ImapState): number {
	return new TextEncoder().encode(JSON.stringify(state)).byteLength;
}

/** 把 UID 数组按每批上限切分；返回的批次顺序保持不变。 */
export function chunkUids(
	uids: readonly number[],
	batchSize: number,
): number[][] {
	const size = Math.max(1, Math.trunc(batchSize));
	const batches: number[][] = [];
	for (let i = 0; i < uids.length; i += size) {
		batches.push(uids.slice(i, i + size));
	}
	return batches;
}
