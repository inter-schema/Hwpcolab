export interface UnicodeBlock {
  name: string;
  start: number;
  end: number;
}

export function isCodePointInBlock(cp: number, block: UnicodeBlock): boolean {
  return cp >= block.start && cp <= block.end;
}
