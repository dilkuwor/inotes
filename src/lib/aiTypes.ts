export type AIAction = 'transcribe' | 'convert' | 'summarize' | 'flashcards';

export interface AIImage {
  /** Base64 without the data: prefix. */
  data: string;
  mediaType: 'image/png' | 'image/jpeg';
}

export interface AIRequest {
  action: AIAction;
  images: AIImage[];
  title?: string;
  /** For transcribe: the page, so the text can be stored for search. */
  pageId?: string;
  count?: number;
}

export type AIResponse =
  | { text: string }
  | { summary: string }
  | { cards: { question: string; answer: string }[] }
  | { error: string };
