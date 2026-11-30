// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { useStore } from './useStore';
import { createNote, createShape, createStroke, parseProject } from '../model/document';

const S = () => useStore.getState();

beforeEach(() => {
  S().newProject();
});

describe('objects and history', () => {
  it('adds, moves, and undoes/redoes', () => {
    const n = createNote(0, 0, { text: 'hello' });
    S().addObjects([n]);
    expect(S().board().objects).toHaveLength(1);
    expect(S().selection).toEqual([n.id]);

    S().commit();
    S().updateObjects({ [n.id]: { x: 100, y: 50 } });
    expect(S().board().objects[0]).toMatchObject({ x: 100, y: 50 });

    S().undo();
    expect(S().board().objects[0]).toMatchObject({ x: 0, y: 0 });
    S().undo();
    expect(S().board().objects).toHaveLength(0);
    expect(S().canUndo()).toBe(false);
    S().redo();
    expect(S().board().objects).toHaveLength(1);
    S().redo();
    expect(S().board().objects[0]).toMatchObject({ x: 100, y: 50 });
    expect(S().canRedo()).toBe(false);
  });

  it('a new action after undo clears the redo stack', () => {
    S().addObjects([createNote(0, 0)]);
    S().undo();
    S().addObjects([createShape({ x: 0, y: 0, w: 10, h: 10 }, 'rect')]);
    expect(S().canRedo()).toBe(false);
    expect(S().board().objects[0].type).toBe('shape');
  });

  it('deletes selected objects but never locked ones', () => {
    const a = createNote(0, 0);
    const b = { ...createNote(10, 10), locked: true };
    S().addObjects([a, b]);
    S().deleteObjects([a.id, b.id]);
    expect(S().board().objects.map((o) => o.id)).toEqual([b.id]);
  });

  it('duplicate / copy / paste create fresh ids offset from the source', () => {
    const a = createNote(0, 0, { text: 'A' });
    S().addObjects([a]);
    S().duplicateSelection();
    expect(S().board().objects).toHaveLength(2);
    expect(S().board().objects[1].id).not.toBe(a.id);
    expect(S().board().objects[1]).toMatchObject({ x: 24, y: 24 });
    S().setSelection([a.id]);
    S().copySelection();
    S().pasteClipboard();
    expect(S().board().objects).toHaveLength(3);
    expect(new Set(S().board().objects.map((o) => o.id)).size).toBe(3);
  });

  it('z-order: bring forward / send backward / to front / to back', () => {
    const [a, b, c] = [createNote(0, 0, { text: 'a' }), createNote(0, 0, { text: 'b' }), createNote(0, 0, { text: 'c' })];
    S().addObjects([a, b, c]);
    const names = () => S().board().objects.map((o) => (o.type === 'note' ? o.text : ''));
    S().bringForward([a.id]);
    expect(names()).toEqual(['b', 'a', 'c']);
    S().sendBackward([c.id], true);
    expect(names()).toEqual(['c', 'b', 'a']);
    S().bringForward([c.id], true);
    expect(names()).toEqual(['b', 'a', 'c']);
    S().sendBackward([a.id]);
    expect(names()).toEqual(['a', 'b', 'c']);
  });

  it('nudging moves strokes including their points', () => {
    const s = createStroke([[0, 0, 0.3], [10, 0, 0.9]], { color: '#000', size: 4, opacity: 1, pressureSource: 'pen' });
    S().addObjects([s]);
    S().nudgeSelection(5, 5);
    const moved = S().board().objects[0];
    expect(moved.type === 'stroke' && moved.points).toEqual([[5, 5, 0.3], [15, 5, 0.9]]);
  });

  it('history is per board and survives switching boards', () => {
    S().addObjects([createNote(0, 0)]);
    S().addBoard('Characters');
    expect(S().board().objects).toHaveLength(0);
    expect(S().canUndo()).toBe(false);
    S().addObjects([createShape({ x: 0, y: 0, w: 5, h: 5 }, 'rect')]);
    S().switchBoard(S().project.boards[0].id);
    expect(S().canUndo()).toBe(true);
    S().undo();
    expect(S().board().objects).toHaveLength(0);
    expect(S().project.boards[1].objects).toHaveLength(1);
  });
});

describe('boards', () => {
  it('create, rename, duplicate, delete with last-board protection', () => {
    S().renameBoard(S().boardId, 'Main Story');
    S().addBoard('World');
    S().addObjects([createNote(1, 1, { text: 'cave' })]);
    S().duplicateBoard(S().boardId);
    expect(S().project.boards.map((b) => b.name)).toEqual(['Main Story', 'World', 'World (copy)']);
    expect(S().board().objects[0].id).not.toBe(S().project.boards[1].objects[0].id);
    S().deleteBoard(S().boardId);
    S().deleteBoard(S().boardId);
    expect(S().project.boards).toHaveLength(1);
    S().deleteBoard(S().boardId); // refuses
    expect(S().project.boards).toHaveLength(1);
  });
});

describe('persistence', () => {
  it('serialises the live project and reloads it identically (dirty flag resets)', () => {
    S().addObjects([createNote(3, 4, { text: 'Justin → the hill' })]);
    S().setCamera({ x: 10, y: 20, zoom: 2 });
    expect(S().dirty).toBe(true);
    const json = JSON.stringify(S().project);
    S().loadProjectFromJson(json, '/tmp/story.icanvas.json');
    expect(S().dirty).toBe(false);
    expect(S().location).toBe('/tmp/story.icanvas.json');
    expect(S().board().objects[0]).toMatchObject({ text: 'Justin → the hill' });
    expect(S().board().camera).toEqual({ x: 10, y: 20, zoom: 2 });
  });

  it('autosave through the platform layer round-trips', async () => {
    S().addObjects([createNote(0, 0, { text: 'autosaved' })]);
    await S().platform.writeAutosave(S().project);
    const back = await S().platform.readAutosave();
    expect(back).not.toBeNull();
    expect(parseProject(JSON.stringify(back)).boards[0].objects[0]).toMatchObject({ text: 'autosaved' });
    await S().platform.clearAutosave();
    expect(await S().platform.readAutosave()).toBeNull();
  });
});
