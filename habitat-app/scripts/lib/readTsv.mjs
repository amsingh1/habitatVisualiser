import { readFileSync } from 'node:fs';

// Reads a tab-separated file whose first line is exactly `columns`.
// Returns one object per line; throws on a wrong header or an empty cell.
export function readTsv(path, columns) {
  const lines = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  if (lines.shift() !== columns.join('\t')) {
    throw new Error(`The first line must be: ${columns.join(' <tab> ')}`);
  }
  return lines.map((line, i) => {
    const cells = line.split('\t').map((c) => c.trim());
    if (cells.length !== columns.length || cells.some((c) => !c)) {
      throw new Error(`Line ${i + 2}: expected ${columns.length} filled columns: "${line}"`);
    }
    return Object.fromEntries(columns.map((c, j) => [c, cells[j]]));
  });
}

// Letters from another alphabet that look Latin (e.g. Cyrillic "с") break search.
export const NON_LATIN = /[\u0370-\u1DFF]/;
