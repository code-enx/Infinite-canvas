import { describe, expect, it } from 'vitest';
import { cloneObject, createChecklist, createChecklistItem, createConnector, createImage, createLink, createNote, createProject, createShape, createStroke, hostOf, imageContentBox, imageNoteAreaHeight, imageOriginalSize, isProbablyUrl, normalizeUrl, parseProject, ProjectFormatError, serializeProject, strokeBounds, translateObject, withImageNote } from './document';
import { FORMAT_VERSION } from './types';

describe('project file format', () => {
  it('round-trips every object type through JSON without loss', () => {
    const p = createProject('Story');
    const b = p.boards[0];
    const note = createNote(10, 20, { text: 'Chapter 1\n\nJustin walked up the hill.', color: '#caffbf', fontSize: 18, w: 400, h: 300 });
    const shape = createShape({ x: 100, y: 100, w: 200, h: 80 }, 'ellipse', { fill: '#ff000033', stroke: '#ff0000', strokeWidth: 3 });
    const stroke = createStroke(
      [
        [0, 0, 0.12],
        [5, 2, 0.5],
        [10, 9, 0.93],
      ],
      { color: '#000', size: 6, opacity: 0.4, pressureSource: 'pen' },
    );
    b.objects.push(note, shape, stroke);
    b.camera = { x: -120.5, y: 33, zoom: 0.75 };

    const json = serializeProject(p);
    const back = parseProject(json);

    expect(back.formatVersion).toBe(FORMAT_VERSION);
    expect(back.name).toBe('Story');
    expect(back.boards).toHaveLength(1);
    expect(back.boards[0].camera).toEqual({ x: -120.5, y: 33, zoom: 0.75 });
    expect(back.boards[0].objects).toHaveLength(3);
    expect(back.boards[0].objects[0]).toEqual(note);
    expect(back.boards[0].objects[1]).toEqual(shape);
    // Pressure values must survive exactly.
    const s = back.boards[0].objects[2];
    expect(s.type).toBe('stroke');
    if (s.type === 'stroke') {
      expect(s.points.map((p) => p[2])).toEqual([0.12, 0.5, 0.93]);
      expect(s.pressureSource).toBe('pen');
    }
  });

  it('never stores absolute paths or platform locations', () => {
    const json = serializeProject(createProject());
    expect(json).not.toMatch(/\/home\//);
    expect(json).not.toMatch(/location/);
  });

  it('refuses files from a newer format version instead of silently dropping data', () => {
    const p = { ...createProject(), formatVersion: FORMAT_VERSION + 1 };
    expect(() => parseProject(JSON.stringify(p))).toThrow(ProjectFormatError);
  });

  it('rejects garbage and non-project JSON', () => {
    expect(() => parseProject('not json')).toThrow(ProjectFormatError);
    expect(() => parseProject('{"hello":1}')).toThrow(ProjectFormatError);
    expect(() => parseProject('[]')).toThrow(ProjectFormatError);
  });

  it('repairs partially corrupt objects and drops unknown types without crashing', () => {
    const p = createProject();
    const raw = JSON.parse(serializeProject(p));
    raw.boards[0].objects = [
      { id: 'a', type: 'note', x: 'bad', y: 5 }, // missing fields, bad x
      { id: 'b', type: 'hologram', x: 0, y: 0 }, // unknown type (future version minor addition)
      { id: 'c', type: 'stroke', points: [[1, 2], [3, 4, 2]] }, // pressure missing / out of range
      null,
      42,
    ];
    const back = parseProject(JSON.stringify(raw));
    const objs = back.boards[0].objects;
    expect(objs.map((o) => o.id)).toEqual(['a', 'c']);
    expect(objs[0]).toMatchObject({ x: 0, y: 5, text: '', w: 100 });
    if (objs[1].type === 'stroke') expect(objs[1].points).toEqual([[1, 2, 0.5], [3, 4, 1]]);
  });

  it('always yields at least one board', () => {
    const raw = { formatVersion: 1, boards: [] };
    expect(parseProject(JSON.stringify(raw)).boards).toHaveLength(1);
  });
});

describe('object helpers', () => {
  it('translates strokes including their points', () => {
    const s = createStroke([[0, 0, 0.5], [10, 10, 0.5]], { color: '#000', size: 4, opacity: 1, pressureSource: 'simulated' });
    const moved = translateObject(s, 5, -5);
    expect(moved.points).toEqual([[5, -5, 0.5], [15, 5, 0.5]]);
    expect(moved.x).toBe(s.x + 5);
    expect(moved.y).toBe(s.y - 5);
    expect(s.points[0]).toEqual([0, 0, 0.5]); // original untouched
  });

  it('clones with a fresh id and offset', () => {
    const n = createNote(1, 1, { text: 'x' });
    const c = cloneObject(n, 10, 10);
    expect(c.id).not.toBe(n.id);
    expect(c).toMatchObject({ x: 11, y: 11, text: 'x' });
  });

  it('computes stroke bounds padded by the brush size', () => {
    expect(strokeBounds([[10, 10, 1], [20, 30, 1]], 4)).toEqual({ x: 6, y: 6, w: 18, h: 28 });
  });
});

describe('format v2: text kinds, images, links, assets', () => {
  it('round-trips image + link objects and embedded assets; v1 notes become boxes', () => {
    const p = createProject('Refs');
    p.assets['abc'] = { id: 'abc', mime: 'image/png', data: 'data:image/png;base64,iVBORw0KGgo=', name: 'cave.png', bytes: 30 };
    p.boards[0].objects.push(
      createImage(0, 0, { assetId: 'abc', naturalW: 1200, naturalH: 800, caption: 'The cave', opacity: 0.8 }),
      createImage(10, 10, { src: 'https://example.com/a.jpg', naturalW: 640, naturalH: 480 }),
      createLink(5, 5, { url: 'https://www.blender.org/', title: 'Blender Official Website', description: '3D suite' }),
      createNote(0, 0, { kind: 'text', text: 'free text', fontFamily: 'Serif', textColor: '#dc2626' }),
    );
    const back = parseProject(serializeProject(p));
    const [img, ext, link, text] = back.boards[0].objects;
    expect(img).toMatchObject({ type: 'image', assetId: 'abc', w: 480, h: 320, mediaH: 320, noteEnabled: false, noteText: '', caption: 'The cave', opacity: 0.8 });
    expect(ext).toMatchObject({ type: 'image', src: 'https://example.com/a.jpg', assetId: null, w: 480, h: 360, mediaH: 360, noteEnabled: false });
    expect(link).toMatchObject({ type: 'link', url: 'https://www.blender.org/', title: 'Blender Official Website' });
    expect(text).toMatchObject({ kind: 'text', fontFamily: 'Serif', textColor: '#dc2626' });
    expect(back.assets.abc.data).toBe('data:image/png;base64,iVBORw0KGgo=');

    // A v1 file: note without kind → box (they were coloured cards), assets absent → {}
    const v1 = { formatVersion: 1, boards: [{ id: 'b', objects: [{ id: 'n', type: 'note', x: 0, y: 0, w: 10, h: 10, text: 'old', color: '#fff8b8', fontSize: 16 }] }] };
    const migrated = parseProject(JSON.stringify(v1));
    expect(migrated.formatVersion).toBe(FORMAT_VERSION);
    expect(migrated.boards[0].objects[0]).toMatchObject({ kind: 'box', fontFamily: 'Inter', text: 'old' });
    expect(migrated.assets).toEqual({});
  });

  it('garbage-collects unreferenced assets on save but keeps referenced ones', () => {
    const p = createProject();
    p.assets.used = { id: 'used', mime: 'image/png', data: 'data:image/png;base64,AA==', name: 'u', bytes: 4 };
    p.assets.orphan = { id: 'orphan', mime: 'image/png', data: 'data:image/png;base64,BB==', name: 'o', bytes: 4 };
    p.boards[0].objects.push(createImage(0, 0, { assetId: 'used', naturalW: 10, naturalH: 10 }));
    const back = parseProject(serializeProject(p));
    expect(Object.keys(back.assets)).toEqual(['used']);
  });

  it('drops images with neither asset nor valid src, and rejects javascript: srcs', () => {
    const p = createProject();
    const raw = JSON.parse(serializeProject(p));
    raw.boards[0].objects = [
      { id: 'a', type: 'image', x: 0, y: 0, w: 10, h: 10 },
      { id: 'b', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'javascript:alert(1)' },
      { id: 'c', type: 'image', x: 0, y: 0, w: 10, h: 10, src: 'https://ok.example/x.png' },
    ];
    expect(parseProject(JSON.stringify(raw)).boards[0].objects.map((o) => o.id)).toEqual(['c']);
  });

  it('URL helpers', () => {
    expect(normalizeUrl('blender.org')).toBe('https://blender.org/');
    expect(normalizeUrl('https://www.blender.org/')).toBe('https://www.blender.org/');
    expect(normalizeUrl('not a url')).toBeNull();
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(isProbablyUrl('https://x.y/z')).toBe(true);
    expect(isProbablyUrl('www.example.com')).toBe(true);
    expect(isProbablyUrl('docs.blender.org/manual')).toBe(true);
    expect(isProbablyUrl('Justin climbs the hill')).toBe(false);
    expect(hostOf('https://www.blender.org/download/')).toBe('blender.org');
  });
});

describe('format v5: image notes and connector anchors', () => {
  it('keeps imported images plain by default and toggles an attached note without changing media bounds', () => {
    const image = createImage(100, 200, { naturalW: 640, naturalH: 320 });
    expect(image).toMatchObject({ x: 100, y: 200, w: 480, h: 240, mediaH: 240, noteEnabled: false, noteText: '', caption: '' });
    expect(imageContentBox(image)).toEqual({ x: 100, y: 200, w: 480, h: 240 });

    const noted = withImageNote({ ...image, noteText: 'Remember this reference' }, true);
    expect(noted).toMatchObject({ x: 100, y: 200, w: 480, h: 312, mediaH: 240, noteEnabled: true, noteText: 'Remember this reference' });
    expect(imageContentBox(noted)).toEqual({ x: 100, y: 200, w: 480, h: 240 });
    expect(imageNoteAreaHeight(noted)).toBe(64);
    expect(imageOriginalSize(noted)).toEqual({ w: 640, mediaH: 320, h: 392 });

    const hidden = withImageNote(noted, false);
    expect(hidden).toMatchObject({ x: 100, y: 200, w: 480, h: 240, mediaH: 240, noteEnabled: false, noteText: 'Remember this reference' });
  });

  it('migrates v4 image cards to optional notes and preserves plain-image captions', () => {
    const p = createProject('v4 migration');
    const raw = JSON.parse(serializeProject(p));
    raw.formatVersion = 4;
    raw.boards[0].objects = [
      { id: 'card', type: 'image', x: 100, y: 200, w: 498, h: 322, rotation: 0, locked: false, assetId: null, src: 'https://example.com/card.png', naturalW: 640, naturalH: 320, opacity: 1, borderWidth: 0, frame: true, caption: 'A note from the older version' },
      { id: 'plain', type: 'image', x: 400, y: 200, w: 200, h: 100, rotation: 0, locked: false, assetId: null, src: 'https://example.com/plain.png', naturalW: 200, naturalH: 100, opacity: 1, borderWidth: 0, frame: false, caption: 'Existing caption' },
    ];
    const migrated = parseProject(JSON.stringify(raw));
    const card = migrated.boards[0].objects.find((o) => o.id === 'card');
    const plain = migrated.boards[0].objects.find((o) => o.id === 'plain');
    expect(migrated.formatVersion).toBe(5);
    expect(card).toMatchObject({ x: 109, y: 209, w: 480, h: 312, mediaH: 240, noteEnabled: true, noteText: 'A note from the older version', caption: '' });
    expect(plain).toMatchObject({ x: 400, y: 200, w: 200, h: 100, mediaH: 100, noteEnabled: false, noteText: '', caption: 'Existing caption' });
  });

  it('loads v3 images as plain and sanitizes attached relative connector anchors', () => {
    const p = createProject('Migration');
    const image = createImage(0, 0, { assetId: 'asset', naturalW: 100, naturalH: 60, w: 100, h: 60 });
    const note = createNote(300, 0, { kind: 'box', text: 'target' });
    const connector = createConnector(
      { objectId: image.id, x: 100, y: 30, anchor: { side: 'e', offset: 0.25 } },
      { objectId: note.id, x: 300, y: 20, anchor: { side: 'w', offset: 0.8 } },
      { style: 'straight' },
    );
    p.boards[0].objects.push(image, note, connector);
    const raw = JSON.parse(serializeProject(p));
    raw.formatVersion = 3;
    delete raw.boards[0].objects[0].noteEnabled;
    delete raw.boards[0].objects[0].noteText;
    delete raw.boards[0].objects[0].mediaH;
    delete raw.boards[0].objects[2].from.anchor;
    delete raw.boards[0].objects[2].to.anchor;
    const legacy = parseProject(JSON.stringify(raw));
    const legacyImage = legacy.boards[0].objects.find((o) => o.id === image.id);
    const legacyConnector = legacy.boards[0].objects.find((o) => o.id === connector.id);
    expect(legacyImage).toMatchObject({ type: 'image', w: 100, h: 60, mediaH: 60, noteEnabled: false });
    expect(legacyConnector).toMatchObject({ type: 'connector', from: { objectId: image.id }, to: { objectId: note.id } });
    if (legacyConnector?.type === 'connector') expect(legacyConnector.from.anchor).toBeUndefined();

    raw.formatVersion = FORMAT_VERSION;
    raw.boards[0].objects[2].from.anchor = { side: 'e', offset: 8 };
    raw.boards[0].objects[2].to.anchor = { side: 'diagonal', offset: 0.2 };
    const current = parseProject(JSON.stringify(raw));
    const currentConnector = current.boards[0].objects.find((o) => o.id === connector.id);
    if (currentConnector?.type !== 'connector') throw new Error('Connector was not restored');
    expect(currentConnector.from.anchor).toEqual({ side: 'e', offset: 1 });
    expect(currentConnector.to.anchor).toBeUndefined();
  });
});

describe('checklists', () => {
  it('round-trips items with done state and indent; repairs broken items', () => {
    const p = createProject();
    const list = createChecklist(10, 10, { title: 'Dev tasks', items: [createChecklistItem('Model the cave'), { ...createChecklistItem('Texture', 1), done: true }] });
    p.boards[0].objects.push(list);
    const back = parseProject(serializeProject(p));
    const o = back.boards[0].objects[0];
    expect(o).toMatchObject({ type: 'checklist', title: 'Dev tasks' });
    if (o.type === 'checklist') {
      expect(o.items.map((i) => [i.text, i.done, i.indent])).toEqual([['Model the cave', false, 0], ['Texture', true, 1]]);
    }
    const raw = JSON.parse(serializeProject(p));
    raw.boards[0].objects[0].items = [{ text: 'no id' }, 'garbage', { id: 'x', done: 'yes' }];
    const fixed = parseProject(JSON.stringify(raw)).boards[0].objects[0];
    if (fixed.type === 'checklist') {
      expect(fixed.items).toHaveLength(2);
      expect(fixed.items[0].text).toBe('no id');
      expect(fixed.items[0].id).toBeTruthy();
      expect(fixed.items[1].done).toBe(false);
    }
    raw.boards[0].objects[0].items = [];
    const empty = parseProject(JSON.stringify(raw)).boards[0].objects[0];
    if (empty.type === 'checklist') expect(empty.items).toHaveLength(1);
  });
});
