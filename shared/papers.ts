// Which client papers a Customer Delight person can open. Three ready-made levels; the Admin can change one line.
export const LOOKS = ['no', 'look', 'download'] as const;
export type Look = (typeof LOOKS)[number];
export const LOOK_NAME: Record<Look, string> = { no: 'No', look: 'Look', download: 'Download' };

export const LEVELS = ['basic', 'documents', 'roadshow'] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAME: Record<Level, string> = { basic: 'Basic', documents: 'Documents', roadshow: 'Roadshow' };
export const LEVEL_NOTE: Record<Level, string> = {
  basic: 'Progress and calls', documents: 'Can also open papers', roadshow: 'Can also download papers',
};

export type PaperKind = 'papers' | 'dataRoom' | 'letter';
export const PAPER_NAME: Record<PaperKind, string> = {
  papers: 'Pitch deck, money plan, company papers', dataRoom: 'Data room', letter: 'Engagement letter (shows fees)',
};
export type Papers = { level: Level } & Record<PaperKind, Look>;

// The engagement letter shows our fees: it stays shut at every level until the Admin ticks it.
export const LEVEL_PAPERS: Record<Level, Papers> = {
  basic: { level: 'basic', papers: 'no', dataRoom: 'no', letter: 'no' },
  documents: { level: 'documents', papers: 'look', dataRoom: 'look', letter: 'no' },
  roadshow: { level: 'roadshow', papers: 'look', dataRoom: 'download', letter: 'no' },
};
export const isChanged = (a: Papers) =>
  (['papers', 'dataRoom', 'letter'] as const).some((k) => a[k] !== LEVEL_PAPERS[a.level][k]);
export const papersText = (a: Papers) => LEVEL_NAME[a.level] + (isChanged(a) ? ', changed' : '');
