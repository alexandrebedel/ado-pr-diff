export type ChangeKind = 'add' | 'edit' | 'delete' | 'rename';

export interface PrRoute {
  origin: string;
  base: string;
  org: string;
  project: string;
  repo: string;
  prId: number;
  tab: string;
  path: string | null;
  comparison: Comparison | null;
  line: LineSpan | null;
  discussion: number | null;
}

export interface LineSpan {
  side: Side;
  start: number;
  end: number;
}

export interface PullRequest {
  id: number;
  title: string;
  active: boolean;
  closed: 'completed' | 'abandoned' | null;
  projectId: string;
  repoId: string;
  sourceBranch: string;
  targetBranch: string;
  fork: boolean;
  votes: Record<string, number>;
}

export interface Iteration {
  id: number;
  sourceCommit: string;
  commonCommit: string;
  date: string;
  description: string;
}

export interface Comparison {
  base: number;
  target: number;
}

export interface FileChange {
  path: string;
  originalPath: string | null;
  kind: ChangeKind;
  objectId: string | null;
  originalObjectId: string | null;
  changeTrackingId: number;
}

export interface DiffStat {
  added: number;
  deleted: number;
}

export type ThreadStatus = 'active' | 'pending' | 'fixed' | 'wontFix' | 'closed' | 'byDesign' | 'unknown';

export interface Person {
  id: string;
  name: string;
  detail: string;
}

export interface Comment {
  id: number;
  parentId: number;
  author: string;
  authorId: string;
  avatarUrl: string | null;
  content: string;
  date: string;
  likes: string[];
  likedBy: string[];
  automated?: boolean;
}

export type Side = 'left' | 'right';

export interface CommentPosition {
  line: number;
  offset: number;
}

export interface CommentRange {
  side: Side;
  start: CommentPosition;
  end: CommentPosition;
}

export interface Thread {
  id: number;
  status: ThreadStatus;
  path: string;
  side: Side | 'file';
  line: number;
  startOffset: number;
  endLine: number;
  endOffset: number;
  comments: Comment[];
  mentions: Record<string, string>;
  pendingId?: string;
  /** Iterations of the comparison its position refers to. */
  context?: { first: number; second: number };
  /** Commit of the file version its position refers to, when it isn't the displayed one. */
  origin?: string;
  written?: Thread;
  /** Its lines no longer exist in the displayed versions. */
  outdated?: boolean;
  drafts?: PendingComment[];
}

export interface PendingReply {
  thread: number;
  parent: number;
}

export interface PendingComment {
  id: string;
  path: string;
  range: CommentRange | null;
  reply?: PendingReply;
  content: string;
  mentions: Record<string, string>;
  changeTrackingId: number;
  comparison: Comparison;
  created: number;
}

export type Vote = 10 | 5 | -5 | -10;

export interface BuildIssue {
  source: string;
  line: number;
  column: number;
  code: string;
  severity: 'error' | 'warning';
  message: string;
  build: number;
}

export interface BuildSummary {
  id: number;
  name: string;
  status: string;
  result: string;
  url: string;
  source: string;
}

export interface BuildReport {
  builds: BuildSummary[];
  issues: BuildIssue[];
}

export type BlobContent = { kind: 'text'; text: string } | { kind: 'binary' } | { kind: 'large'; size: number };
