import type { Session } from '../ado/session';
import { commitSuggestion } from '../ado/suggestions';
import { suggestionVersions, writtenVersion } from '../ado/versions';
import { threadLink } from '../model/links';
import { threadSpan } from '../model/selection';
import { basename } from '../model/tree';
import type { Comment, PrRoute, PullRequest, Thread, ThreadStatus } from '../model/types';
import { workItemDraft, workItemUrl } from '../model/workItems';
import type { SuggestionActions } from './SuggestionCommit';
import type { ThreadActions } from './ThreadView';

interface ThreadContext {
  session: Session;
  route: PrRoute;
  pr: PullRequest | null;
  me: string | null;
  onCommitted(): void;
  onThreadUpdated(id: number, update: (thread: Thread) => Thread): void;
}

export function threadActions(thread: Thread, { session, route, pr, me, onCommitted, onThreadUpdated }: ThreadContext): ThreadActions {
  const { client } = session;
  const updateComment = (id: number, update: (comment: Comment) => Comment) =>
    onThreadUpdated(thread.id, (current) => ({ ...current, comments: current.comments.map((item) => (item.id === id ? update(item) : item)) }));

  const suggestions = (): SuggestionActions | null => {
    const written = thread.written ?? thread;
    if (!pr?.active || pr.fork || !written.context || written.side !== 'right') return null;
    const { first, last } = threadSpan(written);
    const branch = pr.sourceBranch;
    const start = first - 1;
    return {
      branch,
      message: `Apply suggestion to ${basename(thread.path)}`,
      start,
      count: last - first + 1,
      compare: () => suggestionVersions(session, written),
      commit: async (before, after, message) => {
        const version = await writtenVersion(session, written);
        if (!version) throw new Error('The version this comment was written on is unknown, so nothing was committed.');
        const applied = await commitSuggestion(client, { branch, path: thread.path, version, start, before, after, message });
        if (applied.kind === 'committed') onCommitted();
        return applied;
      },
    };
  };

  return {
    link: threadLink(route, thread.path, thread.id),
    onReply: async (content) => {
      const comment = await client.reply(thread.id, thread.comments[0]?.id ?? 1, content);
      onThreadUpdated(thread.id, (current) => ({ ...current, comments: [...current.comments.filter((item) => item.id !== comment.id), comment] }));
    },
    onStatus: async (status: ThreadStatus) => {
      await client.setStatus(thread.id, status);
      onThreadUpdated(thread.id, (current) => ({ ...current, status }));
    },
    onEdit: async (commentId, content) => {
      const updated = await client.editComment(thread.id, commentId, content);
      updateComment(commentId, (item) => ({ ...item, content: updated.content }));
    },
    onDelete: async (commentId) => {
      await client.deleteComment(thread.id, commentId);
      onThreadUpdated(thread.id, (current) => ({ ...current, comments: current.comments.filter((item) => item.id !== commentId) }));
    },
    onLike: async (commentId, liked) => {
      await client.setLike(thread.id, commentId, liked);
      const id = me ?? '';
      updateComment(commentId, (item) =>
        item.likes.includes(id) === liked
          ? item
          : {
              ...item,
              likes: liked ? [...item.likes, id] : item.likes.filter((like) => like !== id),
              likedBy: liked ? [...item.likedBy, 'You'] : item.likedBy.filter((name) => name !== 'You'),
            },
      );
    },
    suggestions: suggestions(),
    onWorkItemTypes: () => client.workItemTypes(),
    onCreateWorkItem: (type, comments) => {
      window.open(workItemUrl(route, type, workItemDraft(route, pr?.title ?? '', thread.path, thread.id, comments)), '_blank', 'noopener');
    },
  };
}
