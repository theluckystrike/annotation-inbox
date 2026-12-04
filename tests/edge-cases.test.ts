import { describe, expect, it, vi } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import { DEFAULT_WAIT_MS, waitFrom } from '../src/client';
import { normalizeFolder, parseProperties, renderBlock, rewindCursor, sanitizeFileName, searchQuery } from '../src/logic';
import { SyncService, emptyState, normalizeState } from '../src/sync';
import { HypothesisClient } from '../src/client';

describe('defensive edge cases', () => {
	it('handles UTF-8 BOM and NaN limits in sanitizeFileName, normalizeFolder, searchQuery, and rewindCursor', () => {
		expect(sanitizeFileName('\uFEFFReading Notes', Number.NaN)).toBe('Reading Notes');
		expect(normalizeFolder('\uFEFFInbox\\Web\\Highlights')).toBe('Inbox/Web/Highlights');
		expect(searchQuery('acct:jane@hypothes.is', null, Number.NaN)).toBe('user=acct%3Ajane%40hypothes.is&sort=updated&order=asc&limit=200');
		expect(rewindCursor('2026-10-01T08:00:00+00:00', Number.NaN)).toBe('2026-10-01T08:00:00+00:00');
		expect(rewindCursor('2026-10-01T08:00:00+00:00', -500)).toBe('2026-10-01T08:00:00+00:00');
	});

	it('handles UTF-8 BOM and CRLF/CR line endings in parseProperties and renderBlock', () => {
		expect(parseProperties('\uFEFFcreated: {created}\r\nstatus: unread\rsource: web')).toEqual([
			{ name: 'created', value: '{created}' },
			{ name: 'status', value: 'unread' },
			{ name: 'source', value: 'web' },
		]);
		const block = renderBlock({
			id: 'ann1234',
			created: '2026-10-01T08:00:00+00:00',
			updated: '2026-10-01T08:00:00+00:00',
			uri: 'https://example.com/a',
			title: 'A',
			quote: '\uFEFFLine 1\r\nLine 2\rLine 3',
			text: '\uFEFFNote 1\r\nNote 2\rNote 3',
			tags: [],
			position: 0,
			link: '',
		});
		expect(block).toContain('> Line 1\n> Line 2\n> Line 3');
		expect(block).toContain('Note 1\nNote 2\nNote 3');
		expect(block).not.toContain('\r');
		expect(block).not.toContain('\uFEFF');
	});

	it('sanitizes malformed state, Windows paths, array pages, and unsafe keys in normalizeState', () => {
		expect(normalizeState({ pages: ['bad'], deleted: ['', 'https://a.com'] })).toEqual({
			cursor: null,
			cursorUser: '',
			pages: {},
			deleted: ['https://a.com'],
			lastSync: null,
		});
		const state = normalizeState({
			pages: {
				'': { path: 'Blank.md' },
				constructor: { path: 'Bad.md' },
				prototype: { path: 'Bad2.md' },
				'https://example.com/a': { path: '\uFEFFAnnotation Inbox\\A.md', metadataPending: true },
			},
		});
		expect(Object.keys(state.pages)).toEqual(['https://example.com/a']);
		expect(state.pages['https://example.com/a']).toEqual({ path: 'Annotation Inbox/A.md', metadataPending: true });
	});

	it('skips save callbacks when unrelated vault files are deleted or renamed', () => {
		const save = vi.fn();
		const app = App.createConfigured__({});
		const client = new HypothesisClient({ getToken: () => null, http: () => Promise.resolve({ status: 200, json: {}, headers: {} }) });
		const svc = new SyncService(
			{
				app: app as never,
				client,
				options: () => ({ user: 'acct:jane@hypothes.is', folder: 'Annotation Inbox', template: '{title}', properties: '' }),
				now: () => 0,
				sleep: () => Promise.resolve(),
				save,
			},
			{ ...emptyState(), pages: { 'https://example.com/a': { path: 'Annotation Inbox/A.md' } } },
		);
		svc.noteDeleted('Unrelated/Note.md');
		svc.noteRenamed('Unrelated/Old.md', 'Unrelated/New.md');
		expect(save).not.toHaveBeenCalled();

		svc.noteRenamed('Annotation Inbox/A.md', 'Archive/A.md');
		expect(save).toHaveBeenCalledTimes(1);
		expect(svc.state.pages['https://example.com/a']?.path).toBe('Archive/A.md');
	});

	it('handles nullish headers in waitFrom without throwing', () => {
		expect(waitFrom(null as unknown as Record<string, string>)).toBe(DEFAULT_WAIT_MS);
		expect(waitFrom(undefined as unknown as Record<string, string>)).toBe(DEFAULT_WAIT_MS);
	});
});
