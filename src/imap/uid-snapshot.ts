/**
 * UID → 文档 ID 快照（TSV，存 this.dataDir）。
 *
 * 为什么不放 state：大邮箱的 UID 列表可达数万行，state 必须 <64 KiB。
 * 删除语义：只有快照里记录过的 UID 才会被删除；快照缺失/损坏时返回
 * status="invalid"，调用方只能重建并记录诊断，绝不按 UID 缺口猜删除。
 */

import { folderKey } from './state.ts';

export const SNAPSHOT_HEADER = '# uidvalidity';
export const SNAPSHOT_VERSION = 1;

export interface UidSnapshot {
	/** 服务器 UIDVALIDITY；空字符串表示未知。 */
	uidValidity: string;
	/** uid -> docId。 */
	entries: Map<number, string>;
}

export type SnapshotStatus = 'ok' | 'missing' | 'invalid';

export interface LoadedSnapshot {
	status: SnapshotStatus;
	snapshot: UidSnapshot;
	/** 损坏/跳过的行数，用于诊断。 */
	skippedLines: number;
	error?: string;
}

export function emptySnapshot(uidValidity = ''): UidSnapshot {
	return { uidValidity: String(uidValidity), entries: new Map() };
}

export function parseSnapshot(text: string): LoadedSnapshot {
	const lines = text.split(/\r?\n/);
	let uidValidity = '';
	let headerSeen = false;
	let skipped = 0;
	const entries = new Map<number, string>();
	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line) continue;
		if (line.startsWith('#')) {
			const match = /^#\s*uidvalidity\s+(.+)$/i.exec(line);
			if (match) {
				uidValidity = match[1].trim();
				headerSeen = true;
			}
			continue;
		}
		const parts = line.split('\t');
		if (parts.length !== 2) {
			skipped += 1;
			continue;
		}
		const uid = Number(parts[0]);
		const docId = parts[1].trim();
		if (!Number.isSafeInteger(uid) || uid <= 0 || !docId) {
			skipped += 1;
			continue;
		}
		entries.set(uid, docId);
	}
	if (!headerSeen || !uidValidity) {
		return {
			status: 'invalid',
			snapshot: emptySnapshot(),
			skippedLines: skipped,
			error: 'missing-or-invalid-uidvalidity-header',
		};
	}
	return {
		status: skipped > 0 ? 'ok' : 'ok',
		snapshot: { uidValidity, entries },
		skippedLines: skipped,
	};
}

export function formatSnapshot(snapshot: UidSnapshot): string {
	const uids = [...snapshot.entries.keys()].sort((a, b) => a - b);
	const lines = [`${SNAPSHOT_HEADER} ${snapshot.uidValidity}`];
	for (const uid of uids) {
		const docId = snapshot.entries.get(uid);
		if (!docId) continue;
		lines.push(`${uid}\t${docId}`);
	}
	return `${lines.join('\n')}\n`;
}

/** 当前 UID 集合里已消失的 UID（= 需要删除的文档）。 */
export function removedUids(
	snapshot: UidSnapshot,
	currentUids: Iterable<number>,
): number[] {
	const current = new Set<number>();
	for (const uid of currentUids) current.add(uid);
	const removed: number[] = [];
	for (const uid of snapshot.entries.keys()) {
		if (!current.has(uid)) removed.push(uid);
	}
	return removed.sort((a, b) => a - b);
}

export function docIdsForUids(
	snapshot: UidSnapshot,
	uids: Iterable<number>,
): string[] {
	const ids: string[] = [];
	for (const uid of uids) {
		const docId = snapshot.entries.get(uid);
		if (docId) ids.push(docId);
	}
	return ids;
}

export function setSnapshotEntries(
	snapshot: UidSnapshot,
	entries: Iterable<[number, string]>,
): UidSnapshot {
	const next = new Map(snapshot.entries);
	for (const [uid, docId] of entries) {
		if (Number.isSafeInteger(uid) && uid > 0 && docId) next.set(uid, docId);
	}
	return { uidValidity: snapshot.uidValidity, entries: next };
}

export function removeSnapshotEntries(
	snapshot: UidSnapshot,
	uids: Iterable<number>,
): UidSnapshot {
	const next = new Map(snapshot.entries);
	for (const uid of uids) next.delete(uid);
	return { uidValidity: snapshot.uidValidity, entries: next };
}

async function sha256Hex(input: string): Promise<string> {
	const data = new TextEncoder().encode(input);
	const digest = await crypto.subtle.digest('SHA-256', data);
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

/** 文件名只依赖文件夹 key，避免路径注入；同一 key 稳定映射。 */
export async function snapshotFileName(folder: string): Promise<string> {
	return `${await sha256Hex(folderKey(folder))}.tsv`;
}

export async function snapshotPath(
	dataDir: string,
	folder: string,
): Promise<string> {
	return `${dataDir.replace(/[\\/]+$/, '')}/uid/${await snapshotFileName(
		folder,
	)}`;
}

async function ensureDir(path: string): Promise<void> {
	await Deno.mkdir(path, { recursive: true });
}

export async function loadSnapshot(
	dataDir: string,
	folder: string,
): Promise<LoadedSnapshot> {
	const path = await snapshotPath(dataDir, folder);
	try {
		const text = await Deno.readTextFile(path);
		return parseSnapshot(text);
	} catch (error) {
		if (error instanceof Deno.errors.NotFound) {
			return { status: 'missing', snapshot: emptySnapshot(), skippedLines: 0 };
		}
		return {
			status: 'invalid',
			snapshot: emptySnapshot(),
			skippedLines: 0,
			error: error instanceof Error ? error.message : String(error),
		};
	}
}

/**
 * 原子写：先写临时文件，再 rename。Windows 下目标存在时 rename 会失败，
 * 退回「删旧 + rename」；失败时抛错，调用方不得发出对应删除。
 */
export async function saveSnapshot(
	dataDir: string,
	folder: string,
	snapshot: UidSnapshot,
): Promise<void> {
	const path = await snapshotPath(dataDir, folder);
	const dir = path.slice(0, path.lastIndexOf('/'));
	await ensureDir(dir);
	const tmp = `${path}.tmp-${Deno.pid}-${crypto.randomUUID()}`;
	await Deno.writeTextFile(tmp, formatSnapshot(snapshot));
	try {
		await Deno.rename(tmp, path);
	} catch {
		try {
			await Deno.remove(path);
		} catch { /* target may not exist */ }
		await Deno.rename(tmp, path);
	}
}

export async function removeSnapshot(
	dataDir: string,
	folder: string,
): Promise<void> {
	const path = await snapshotPath(dataDir, folder);
	try {
		await Deno.remove(path);
	} catch (error) {
		if (!(error instanceof Deno.errors.NotFound)) throw error;
	}
}

/** 用户手动重建/UIDVALIDITY 重置后，用新的空快照覆盖旧文件。 */
export async function resetSnapshot(
	dataDir: string,
	folder: string,
	uidValidity: string,
): Promise<UidSnapshot> {
	const snapshot = emptySnapshot(uidValidity);
	await saveSnapshot(dataDir, folder, snapshot);
	return snapshot;
}
