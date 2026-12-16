import { requestJson, requestVoid } from '../request';

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid workspace data.');
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string')
    throw new Error('Invalid workspace text field.');
  return value;
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid message count.');
  return value;
}

export interface TaskSchedule {
  kind: 'group' | 'direct';
  thread: string;
  member?: string;
  trigger?: string;
  time?: string;
  minutes?: number;
}

function reminder(value: unknown) {
  if (value == null) return;
  const item = object(value);
  return {
    at: count(item.at),
    source: text(item.source),
    thread: text(item.thread),
    name: text(item.name),
    memberName: item.memberName ? text(item.memberName) : '',
    trigger: text(item.trigger),
    notice: item.notice ? text(item.notice) : '',
    delivery: text(item.delivery),
  };
}

function task(value: unknown) {
  const item = object(value);
  if (typeof item.completed !== 'boolean')
    throw new Error('Invalid task status.');
  return {
    id: text(item.id),
    title: text(item.title),
    completed: item.completed,
    createdAt: text(item.createdAt),
    reminder: reminder(item.reminder),
  };
}

export type WorkspaceTask = ReturnType<typeof task>;

function path(accountId: string) {
  if (!accountId || accountId === '.' || accountId === '..')
    throw new Error('Invalid account identifier.');
  return `/admin/workbench/${encodeURIComponent(accountId)}` as const;
}

export function getWorkspace(accountId: string, signal?: AbortSignal) {
  return requestJson(
    path(accountId),
    (value) => {
      const data = object(value);
      if (!Array.isArray(data.tasks)) throw new Error('Invalid task list.');
      return { note: text(data.note), tasks: data.tasks.map(task) };
    },
    { signal },
  );
}

export function setWorkspaceNote(
  accountId: string,
  note: string,
  signal?: AbortSignal,
) {
  return requestJson(
    `${path(accountId)}/note`,
    (value) => text(object(value).note),
    { method: 'PATCH', json: { note }, signal },
  );
}

export function addWorkspaceTask(
  accountId: string,
  title: string,
  signal?: AbortSignal,
  reminder?: TaskSchedule,
) {
  return requestJson(`${path(accountId)}/tasks`, task, {
    method: 'POST',
    json: { title, reminder },
    timeoutMs: 15000,
    signal,
  });
}

export function updateWorkspaceTask(
  accountId: string,
  id: string,
  completed: boolean,
  signal?: AbortSignal,
) {
  return requestVoid(`${path(accountId)}/tasks/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    json: { completed },
    signal,
  });
}

export function deleteWorkspaceTask(
  accountId: string,
  id: string,
  signal?: AbortSignal,
) {
  return requestVoid(`${path(accountId)}/tasks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    signal,
  });
}

export function removeWorkspaceAccount(
  accountId: string,
  signal?: AbortSignal,
) {
  return requestVoid(path(accountId), {
    method: 'DELETE',
    json: { confirmAccountId: accountId },
    signal,
  });
}

function analytics(value: unknown) {
  const data = object(value);
  if (!Array.isArray(data.series) || typeof data.partial !== 'boolean')
    throw new Error('Invalid analytics series.');
  return {
    received: count(data.received),
    sent: count(data.sent),
    activeChats: count(data.activeChats),
    partial: data.partial,
    series: data.series.map((item: unknown) => {
      const day = object(item);
      return {
        date: text(day.date),
        received: count(day.received),
        sent: count(day.sent),
      };
    }),
  };
}

export type WorkspaceAnalytics = ReturnType<typeof analytics>;

function inboxPage(value: unknown) {
  const data = object(value);
  if (
    !Array.isArray(data.items) ||
    typeof data.snapshot !== 'boolean' ||
    typeof data.hasMore !== 'boolean' ||
    typeof data.reset !== 'boolean'
  )
    throw new Error('Invalid workspace inbox.');
  return {
    cursor: text(data.cursor),
    snapshot: data.snapshot,
    hasMore: data.hasMore,
    reset: data.reset,
    items: data.items.map((raw: unknown) => {
      const item = object(raw);
      if (
        (item.kind !== 'direct' && item.kind !== 'group') ||
        (item.senderId !== null && typeof item.senderId !== 'string') ||
        (item.type !== null && typeof item.type !== 'number') ||
        typeof item.truncated !== 'boolean' ||
        typeof item.recalled !== 'boolean'
      )
        throw new Error('Invalid inbox message.');
      return {
        id: text(item.id),
        threadId: text(item.threadId),
        senderId: item.senderId,
        kind: item.kind,
        at: text(item.at),
        type: item.type,
        text: text(item.text),
        truncated: item.truncated,
        recalled: item.recalled,
      };
    }),
  };
}

export type WorkspaceInboxMessage = ReturnType<
  typeof inboxPage
>['items'][number];

export function getWorkspaceInbox(
  accountId: string,
  after?: string,
  signal?: AbortSignal,
) {
  const query = after === undefined ? '' : `?${new URLSearchParams({ after })}`;
  return requestJson(`${path(accountId)}/inbox${query}`, inboxPage, {
    signal,
    timeoutMs: 22000,
  });
}

export function getWorkspaceAnalytics(
  accountId: string,
  days: 7 | 30,
  signal?: AbortSignal,
) {
  return requestJson(`${path(accountId)}/analytics?days=${days}`, analytics, {
    signal,
    timeoutMs: 15000,
  });
}
