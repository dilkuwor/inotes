import { describe, expect, it } from 'vitest';
import { glyphFromName, notebookGlyph } from './glyphs';

describe('glyphs', () => {
  it('reads the glyph from whole words of a name', () => {
    expect(glyphFromName('CCB Banking')).toBe('bank');
    expect(glyphFromName('UT Austin – MSAI')).toBe('cap');
    expect(glyphFromName('Machine Learning')).toBe('brain');
    expect(glyphFromName('ML & AI')).toBe('brain');
    expect(glyphFromName('Work Notes')).toBe('briefcase');
    expect(glyphFromName('Paint')).toBeUndefined(); // "ai" inside a word does not count
    expect(glyphFromName(undefined)).toBeUndefined();
  });

  it('prefers the chosen icon, then the title, then the subject', () => {
    expect(notebookGlyph({ id: 'a', title: 'Travel', icon: 'music' }, 'Work')).toBe('music');
    expect(notebookGlyph({ id: 'a', title: 'Travel' }, 'Work')).toBe('plane');
    expect(notebookGlyph({ id: 'a', title: 'Untitled notebook' }, 'School')).toBe('cap');
    expect(notebookGlyph({ id: 'a', title: 'x', icon: 'bogus' })).toBe(notebookGlyph({ id: 'a', title: 'x' }));
  });

  it('gives untitled notebooks a steady but varied glyph', () => {
    const pick = (id: string) => notebookGlyph({ id, title: 'Untitled notebook' });
    expect(pick('mxbe2o5teehuekaq')).toBe(pick('mxbe2o5teehuekaq'));
    const seen = new Set(Array.from({ length: 40 }, (_, i) => pick(`nb${i}x${i * 7}`)));
    expect(seen.size).toBeGreaterThan(4);
  });
});
