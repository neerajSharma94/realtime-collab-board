import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  TEMPLATES,
  applyTemplate,
  applyTextChange,
  boardStats,
  canEdit,
  canManage,
  colorForUser,
  createBoardInput,
  createId,
  diffText,
  exportBoard,
  getColumns,
  handleFromName,
  hasRole,
  initials,
  parseMentions,
  registerInput,
} from '../src/index.js';

describe('mentions', () => {
  it('extracts unique lowercase handles and ignores emails', () => {
    expect(parseMentions('hey @Leo and @mia, ping @leo. mail ava@example.com')).toEqual(['leo', 'mia']);
    expect(parseMentions('(@sam_r) @x')).toEqual(['sam_r']);
    expect(parseMentions('no mentions')).toEqual([]);
  });

  it('derives handles from names', () => {
    expect(handleFromName('Ava Lindqvist')).toBe('ava');
    expect(handleFromName('Zoë Brandt')).toBe('zoe');
    expect(handleFromName('J')).toBe('userj');
  });
});

describe('text diffing', () => {
  it('computes a minimal splice', () => {
    expect(diffText('hello world', 'hello brave world')).toEqual({ index: 6, remove: 0, insert: 'brave ' });
    expect(diffText('abc', 'abc')).toBeNull();
    expect(diffText('abcdef', 'abXYef')).toEqual({ index: 2, remove: 2, insert: 'XY' });
  });

  it('applies changes to Y.Text', () => {
    const doc = new Y.Doc();
    const t = doc.getText('t');
    t.insert(0, 'kanban');
    applyTextChange(t, 'kanban board');
    applyTextChange(t, 'a board');
    expect(t.toString()).toBe('a board');
  });
});

describe('roles', () => {
  it('orders roles owner > editor > viewer', () => {
    expect(canEdit('viewer')).toBe(false);
    expect(canEdit('editor')).toBe(true);
    expect(canManage('editor')).toBe(false);
    expect(canManage('owner')).toBe(true);
    expect(hasRole(null, 'viewer')).toBe(false);
  });
});

describe('identity helpers', () => {
  it('creates unique ids', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => createId()));
    expect(ids.size).toBe(1000);
  });
  it('assigns a stable colour and initials', () => {
    expect(colorForUser('u1')).toBe(colorForUser('u1'));
    expect(initials('Ava Marie Lindqvist')).toBe('AL');
    expect(initials('  ')).toBe('?');
  });
});

describe('templates and export', () => {
  it('applies every template', () => {
    for (const t of Object.values(TEMPLATES)) {
      const doc = new Y.Doc();
      applyTemplate(doc, t.id);
      expect(getColumns(doc).map((c) => c.title)).toEqual(t.columns);
      const exported = exportBoard(doc, t.name);
      expect(exported.format).toBe('corkloom.board');
      expect(JSON.parse(JSON.stringify(exported))).toEqual(exported);
      expect(boardStats(doc).columns).toBe(t.columns.length);
    }
  });
});

describe('API schemas', () => {
  it('validates and normalises registration', () => {
    const ok = registerInput.safeParse({ name: ' Ava ', email: 'Ava@Example.com', password: 'longenough' });
    expect(ok.success && ok.data).toEqual({ name: 'Ava', email: 'ava@example.com', password: 'longenough' });
    expect(registerInput.safeParse({ name: 'A', email: 'nope', password: 'short' }).success).toBe(false);
  });
  it('defaults board template', () => {
    expect(createBoardInput.parse({ name: 'Roadmap' }).template).toBe('blank');
    expect(createBoardInput.safeParse({ name: 'x', template: 'nope' }).success).toBe(false);
  });
});
