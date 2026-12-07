/** Picture shown on a notebook's cover or a subject's chip (keys of NOTEBOOK_GLYPHS in icons.tsx). */
export type Glyph =
  | 'notes'
  | 'list'
  | 'book'
  | 'brain'
  | 'laptop'
  | 'leaf'
  | 'bulb'
  | 'pencil'
  | 'briefcase'
  | 'cap'
  | 'bank'
  | 'plane'
  | 'code'
  | 'calc'
  | 'flask'
  | 'globe'
  | 'heart'
  | 'user'
  | 'music'
  | 'palette'
  | 'food'
  | 'fitness'
  | 'camera';

export const GLYPHS: Glyph[] = [
  'notes', 'list', 'book', 'brain', 'laptop', 'leaf', 'bulb', 'pencil', 'briefcase', 'cap', 'bank', 'plane',
  'code', 'calc', 'flask', 'globe', 'heart', 'user', 'music', 'palette', 'food', 'fitness', 'camera',
];

/** Notebooks whose title or subject says nothing get one of these, picked steadily from their id. */
const FALLBACK: Glyph[] = ['notes', 'brain', 'book', 'laptop', 'leaf', 'list', 'bulb', 'pencil'];

const WORDS: [Glyph, string[]][] = [
  ['bank', ['bank', 'banking', 'finance', 'finances', 'budget', 'money', 'tax', 'taxes', 'invest', 'investing', 'accounting']],
  ['cap', ['school', 'class', 'classes', 'course', 'courses', 'university', 'college', 'msai', 'mba', 'lecture', 'lectures', 'homework', 'exam', 'exams', 'semester']],
  ['brain', ['ai', 'ml', 'machine', 'neural', 'brain', 'psychology', 'deep', 'llm']],
  ['book', ['study', 'studies', 'book', 'books', 'read', 'reading', 'literature', 'novel', 'english']],
  ['code', ['code', 'coding', 'programming', 'dev', 'developer', 'software', 'python', 'javascript', 'java', 'algorithms']],
  ['laptop', ['computer', 'laptop', 'tech']],
  ['calc', ['math', 'maths', 'calculus', 'algebra', 'statistics', 'stats', 'geometry']],
  ['flask', ['science', 'chemistry', 'chem', 'biology', 'bio', 'physics', 'lab', 'research']],
  ['globe', ['history', 'geography', 'world', 'language', 'languages', 'spanish', 'french']],
  ['plane', ['travel', 'trip', 'trips', 'vacation', 'holiday', 'flight', 'flights']],
  ['briefcase', ['work', 'job', 'office', 'meeting', 'meetings', 'client', 'clients', 'business', 'project', 'projects']],
  ['leaf', ['health', 'garden', 'gardening', 'plants', 'nature', 'wellness']],
  ['fitness', ['fitness', 'gym', 'workout', 'workouts', 'training', 'sport', 'sports']],
  ['food', ['recipe', 'recipes', 'food', 'cooking', 'meal', 'meals']],
  ['music', ['music', 'song', 'songs', 'guitar', 'piano']],
  ['palette', ['art', 'design', 'sketch', 'sketches', 'drawing', 'drawings']],
  ['camera', ['photo', 'photos', 'photography']],
  ['pencil', ['journal', 'diary', 'writing', 'draft', 'drafts']],
  ['user', ['personal', 'family']],
  ['bulb', ['idea', 'ideas', 'brainstorm', 'brainstorming']],
  ['list', ['todo', 'todos', 'tasks', 'checklist', 'list', 'lists', 'notes', 'plan', 'plans']],
];
const BY_WORD = new Map(WORDS.flatMap(([g, ws]) => ws.map((w) => [w, g] as const)));

/** The glyph a name suggests ("CCB Banking" → bank, "UT Austin – MSAI" → cap), if any. */
export function glyphFromName(name: string | undefined): Glyph | undefined {
  for (const w of (name ?? '').toLowerCase().split(/[^a-z0-9]+/)) {
    const g = BY_WORD.get(w);
    if (g) return g;
  }
  return undefined;
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * A notebook's glyph: the one the user chose, else what its title or subject suggests,
 * else a steady pick from its id so notebooks look different from each other.
 */
export function notebookGlyph(nb: { id: string; title: string; icon?: string }, subjectName?: string): Glyph {
  if (nb.icon && (GLYPHS as string[]).includes(nb.icon)) return nb.icon as Glyph;
  return glyphFromName(nb.title) ?? glyphFromName(subjectName) ?? FALLBACK[hash(nb.id) % FALLBACK.length];
}
