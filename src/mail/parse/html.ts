// deno-lint-ignore-file no-explicit-any
import { parseHTML } from 'linkedom/worker';

const DROP_TAGS = [
	'script',
	'style',
	'noscript',
	'iframe',
	'object',
	'embed',
	'form',
	'input',
	'button',
	'svg',
	'canvas',
	'video',
	'audio',
];

const ALLOWED_PROTOCOLS = /^(https?:|mailto:)/i;
const BLOCK_TAGS = new Set([
	'p',
	'div',
	'section',
	'article',
	'header',
	'footer',
	'main',
	'aside',
	'figure',
	'figcaption',
	'address',
]);

export interface HtmlToMarkdownOptions {
	/** 保留远程图片的 alt 文本（默认 false，直接删图片）。 */
	keepImageAlt?: boolean;
	maxImageCount?: number;
}

export interface HtmlToMarkdownResult {
	markdown: string;
	imagesStripped: number;
	warnings: string[];
}

function safeHref(href: string): string {
	const value = href.trim();
	return ALLOWED_PROTOCOLS.test(value) ? value : '';
}

function textOf(node: any): string {
	return String(node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function inline(node: any): string {
	if (!node) return '';
	if (node.nodeType === 3) {
		return String(node.textContent ?? '').replace(/\s+/g, ' ');
	}
	const tag = String(node.tagName ?? '').toLowerCase();
	if (tag === 'br') return '\n';
	if (tag === 'a') {
		const href = safeHref(node.getAttribute?.('href') ?? '');
		const label = childrenInline(node);
		return href && label ? `[${label}](${href})` : label;
	}
	if (tag === 'strong' || tag === 'b') return `**${childrenInline(node)}**`;
	if (tag === 'em' || tag === 'i') return `*${childrenInline(node)}*`;
	if (tag === 'del' || tag === 's' || tag === 'strike') {
		return `~~${childrenInline(node)}~~`;
	}
	if (tag === 'code') return `\`${textOf(node)}\``;
	if (tag === 'img') return '';
	return childrenInline(node);
}

function childrenInline(node: any): string {
	return [...node.childNodes].map((child: any) => inline(child)).join('')
		.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
}

function renderList(node: any, depth: number): string {
	const ordered = String(node.tagName).toLowerCase() === 'ol';
	const items = [...node.children].filter((item: any) =>
		String(item.tagName).toLowerCase() === 'li'
	);
	const lines: string[] = [];
	items.forEach((item, index) => {
		const marker = ordered ? `${index + 1}.` : '-';
		const nested = [...item.children].filter((child: any) =>
			['ul', 'ol'].includes(String(child.tagName).toLowerCase())
		);
		const clone = item.cloneNode(true);
		for (const list of clone.querySelectorAll('ul,ol')) list.remove();
		const cloneText = childrenInline(clone).replace(/\n+/g, ' ');
		lines.push(`${'  '.repeat(depth)}${marker} ${cloneText}`.trimEnd());
		for (const child of nested) {
			lines.push(renderList(child, depth + 1));
		}
	});
	return lines.filter(Boolean).join('\n') + '\n\n';
}

function renderTable(node: any): string {
	const rows = [...node.querySelectorAll('tr')].map((tr: any) =>
		[...tr.children]
			.filter((cell: any) =>
				['td', 'th'].includes(String(cell.tagName).toLowerCase())
			)
			.map((cell: any) => childrenInline(cell).replace(/\|/g, '\\|'))
	).filter((row) => row.length > 0);
	if (rows.length === 0) return '';
	const width = Math.max(...rows.map((row) => row.length));
	const normalized = rows.map((row) => [
		...row,
		...Array.from({ length: width - row.length }, () => ''),
	]);
	const header = normalized[0];
	const body = normalized.slice(1);
	const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
	return [
		line(header),
		`| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
		...body.map(line),
	].join('\n') + '\n\n';
}

function block(node: any): string {
	if (!node) return '';
	if (node.nodeType === 3) return String(node.textContent ?? '');
	const tag = String(node.tagName ?? '').toLowerCase();
	if (!tag) return '';
	if (/^h[1-6]$/.test(tag)) {
		const level = Number(tag.slice(1));
		const content = childrenInline(node);
		return content ? `${'#'.repeat(level)} ${content}\n\n` : '';
	}
	if (tag === 'p' || BLOCK_TAGS.has(tag)) {
		const content = childrenInline(node);
		return content ? `${content}\n\n` : '';
	}
	if (tag === 'br') return '\n';
	if (tag === 'hr') return '---\n\n';
	if (tag === 'blockquote') {
		const content = childrenBlocks(node).trim();
		if (!content) return '';
		return content.split('\n').map((line) => `> ${line}`).join('\n') + '\n\n';
	}
	if (tag === 'ul' || tag === 'ol') return renderList(node, 0);
	if (tag === 'table') return renderTable(node);
	if (tag === 'pre') {
		const code = String(node.textContent ?? '').replace(/\n+$/, '');
		return '```\n' + code + '\n```\n\n';
	}
	if (tag === 'code') return `\`${textOf(node)}\` `;
	return childrenBlocks(node);
}

function childrenBlocks(node: any): string {
	return [...node.childNodes].map((child: any) => block(child)).join('');
}

function escapeImageAlt(value: string): string {
	return String(value ?? '')
		.replace(/[\r\n\t]+/g, ' ')
		.replace(/[[\]()<>`\\]/g, (char) => `\\${char}`)
		.trim();
}

function tidy(markdown: string): string {
	return markdown
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/**
 * HTML 白名单清洗 + 轻量 GFM Markdown 转换。纯函数，不请求任何远程资源。
 * 不依赖 Node DOM 库，可在 Deno/Gety worker 中直接打包。
 */
export function htmlToMarkdown(
	html: string,
	options: HtmlToMarkdownOptions = {},
): HtmlToMarkdownResult {
	const warnings: string[] = [];
	if (!html.trim()) return { markdown: '', imagesStripped: 0, warnings };

	const parsed = parseHTML(`<html><body>${html}</body></html>`) as unknown as {
		document: any;
	};
	const document = parsed.document;
	for (const tag of DROP_TAGS) {
		for (const node of document.querySelectorAll(tag)) node.remove();
	}
	for (const el of document.querySelectorAll('*')) {
		for (const attr of [...el.attributes]) {
			const name = attr.name.toLowerCase();
			if (
				name.startsWith('on') || name === 'style' || name === 'class' ||
				name === 'srcset'
			) {
				el.removeAttribute(attr.name);
			}
		}
		const href = el.getAttribute('href');
		if (href !== null && !safeHref(href)) el.removeAttribute('href');
	}

	let imagesStripped = 0;
	const maxImages = options.maxImageCount ?? 200;
	for (const img of [...document.querySelectorAll('img')]) {
		const w = Number(img.getAttribute('width') ?? 0);
		const h = Number(img.getAttribute('height') ?? 0);
		if ((w > 0 && w <= 2) || (h > 0 && h <= 2)) {
			img.remove();
			imagesStripped += 1;
			continue;
		}
		imagesStripped += 1;
		if (options.keepImageAlt && imagesStripped <= maxImages) {
			const rawAlt = (img.getAttribute('alt') ?? '').trim();
			const alt = rawAlt && !/https?:\/\/|www\./i.test(rawAlt)
				? escapeImageAlt(rawAlt)
				: '';
			const text = document.createTextNode(alt ? `[图片：${alt}]` : '[图片]');
			img.replaceWith(text);
		} else {
			img.remove();
		}
	}
	if (imagesStripped > 0) warnings.push('images-stripped');

	const markdown = tidy(childrenBlocks(document.body));
	return { markdown, imagesStripped, warnings };
}
