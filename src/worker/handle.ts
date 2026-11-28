import { computeDiff, lineStats } from '../content/model/diff';
import { highlightLines } from '../content/model/highlight';

export type WorkRequest =
  | { type: 'highlight'; lines: string[]; language: string | null }
  | { type: 'diff'; oldLines: string[]; newLines: string[]; ignoreWhitespace: boolean }
  | { type: 'stats'; oldLines: string[]; newLines: string[] };

export function handle(request: WorkRequest): unknown {
  switch (request.type) {
    case 'highlight':
      return highlightLines(request.lines, request.language);
    case 'diff':
      return computeDiff(request.oldLines, request.newLines, request.ignoreWhitespace);
    case 'stats':
      return lineStats(request.oldLines, request.newLines);
  }
}
