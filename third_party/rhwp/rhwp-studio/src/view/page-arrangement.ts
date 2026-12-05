export type PageArrangement =
  | { kind: 'single' }
  | { kind: 'facing'; coverPage?: boolean }
  | { kind: 'grid'; columns: number };

export const DEFAULT_PAGE_ARRANGEMENT: PageArrangement = { kind: 'single' };
