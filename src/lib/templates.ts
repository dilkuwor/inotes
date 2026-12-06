import type { Template } from './db';

export const TEMPLATES: { id: Template; label: string }[] = [
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'blank', label: 'Blank' },
  { id: 'cornell', label: 'Cornell' },
  { id: 'daily', label: 'Daily planner' },
  { id: 'weekly', label: 'Weekly planner' },
  { id: 'music', label: 'Music staff' },
];
