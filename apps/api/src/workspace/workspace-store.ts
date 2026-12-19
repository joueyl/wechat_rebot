import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { load } from 'sqlite-vec';
import { API_CONFIG, type ApiConfig } from '../config/api-config';

export interface Reminder {
  at: number;
  trigger: string;
  source: 'web' | 'chat';
  thread: string;
  name: string;
  member?: string;
  requestedBy?: string;
  memberName?: string;
  quote?: { messageId: string; serverId: string };
}

export type NotificationPhase = 'notice' | 'delivery';
interface ReminderRow {
  id: string;
  account: string;
  title: string;
  spec: string;
  notice: string | null;
}

interface TaskRow {
  id: string;
  title: string;
  completed: number;
  createdAt: string;
  spec: string | null;
  delivery: string | null;
  notice: string | null;
}

@Injectable()
export class WorkspaceStore implements OnModuleDestroy {
  private connection?: DatabaseSync;

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  private get db() {
    if (this.connection) return this.connection;
    const path = this.config.workspaceDb ?? ':memory:';
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    }
    // Jest's resolver may not know about prefix-only built-ins.
    const sqlite = createRequire(__filename)(
      'node:sqlite',
    ) as typeof import('node:sqlite');
    const db = new sqlite.DatabaseSync(path, {
      allowExtension: true,
      timeout: 2000,
    });
    try {
      load(db);
      db.enableLoadExtension(false);
      db.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS workspace_accounts (
          account_id TEXT PRIMARY KEY NOT NULL,
          note TEXT NOT NULL DEFAULT ''
        ) STRICT;
        CREATE TABLE IF NOT EXISTS workspace_tasks (
          id TEXT PRIMARY KEY NOT NULL,
          account_id TEXT NOT NULL REFERENCES workspace_accounts(account_id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
          created_at TEXT NOT NULL
        ) STRICT;
        CREATE INDEX IF NOT EXISTS workspace_tasks_account ON workspace_tasks(account_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS workspace_reminders (
          task_id TEXT PRIMARY KEY REFERENCES workspace_tasks(id) ON DELETE CASCADE,
          spec TEXT NOT NULL,
          due_at INTEGER NOT NULL,
          next_at INTEGER NOT NULL,
          notice TEXT,
          delivery TEXT NOT NULL DEFAULT 'pending'
        ) STRICT;
        CREATE INDEX IF NOT EXISTS workspace_reminders_next ON workspace_reminders(next_at)
          WHERE notice = 'pending' OR delivery = 'pending';
        CREATE TRIGGER IF NOT EXISTS workspace_reminders_cancel AFTER UPDATE OF completed ON workspace_tasks
        WHEN NEW.completed = 1 BEGIN
          UPDATE workspace_reminders SET
            delivery = CASE WHEN delivery = 'pending' THEN 'cancelled' ELSE delivery END,
            notice = CASE WHEN notice = 'pending' THEN 'cancelled' ELSE notice END
          WHERE task_id = NEW.id;
        END;
      `);
      this.connection = db;
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  read(accountId: string) {
    const row = this.db
      .prepare('SELECT note FROM workspace_accounts WHERE account_id = ?')
      .get(accountId);
    const tasks = this.db
      .prepare(
        `SELECT id, title, completed, created_at AS createdAt, spec, notice, delivery
         FROM workspace_tasks LEFT JOIN workspace_reminders ON task_id = id
         WHERE account_id = ? ORDER BY created_at DESC, id`,
      )
      .all(accountId) as unknown as TaskRow[];
    return {
      note: typeof row?.note === 'string' ? row.note : '',
      tasks: tasks.map(({ spec, notice, delivery, ...task }) => ({
        ...task,
        completed: task.completed === 1,
        ...(spec
          ? {
              reminder: { ...(JSON.parse(spec) as Reminder), notice, delivery },
            }
          : {}),
      })),
    };
  }

  saveNote(accountId: string, note: string) {
    this.db
      .prepare(
        `
      INSERT INTO workspace_accounts (account_id, note) VALUES (?, ?)
      ON CONFLICT (account_id) DO UPDATE SET note = excluded.note
    `,
      )
      .run(accountId, note);
    return { note };
  }

  createTask(accountId: string, title: string, reminder?: Reminder) {
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        'INSERT OR IGNORE INTO workspace_accounts (account_id) VALUES (?)',
      ).run(accountId);
      const task = {
        id: randomUUID(),
        title,
        completed: false,
        createdAt: new Date().toISOString(),
      };
      const result = db
        .prepare(
          `
      INSERT INTO workspace_tasks (id, account_id, title, created_at)
      SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM workspace_tasks WHERE account_id = ?) < 200
    `,
        )
        .run(task.id, accountId, title, task.createdAt, accountId);
      if (!result.changes) throw new ConflictException('Task limit reached.');
      const notice = reminder?.source === 'web' ? 'pending' : null;
      if (reminder) {
        db.prepare(
          `INSERT INTO workspace_reminders(task_id,spec,due_at,next_at,notice)
        VALUES (?,?,?,?,?)`,
        ).run(
          task.id,
          JSON.stringify(reminder),
          reminder.at,
          notice ? Date.now() : reminder.at,
          notice,
        );
      }
      db.exec('COMMIT');
      return {
        ...task,
        ...(reminder
          ? { reminder: { ...reminder, notice, delivery: 'pending' } }
          : {}),
      };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  ready(now: number) {
    const rows = this.db
      .prepare(
        `SELECT id, account_id AS account, title, spec, notice
      FROM workspace_reminders JOIN workspace_tasks ON task_id = id
      WHERE (notice = 'pending' OR delivery = 'pending') AND next_at <= ? AND completed = 0
      ORDER BY next_at LIMIT 12`,
      )
      .all(now) as unknown as ReminderRow[];
    return rows.map(
      ({ spec, notice, ...row }) =>
        ({
          ...row,
          reminder: JSON.parse(spec) as Reminder,
          phase: notice === 'pending' ? 'notice' : 'delivery',
        }) as const,
    );
  }

  defer(id: string, next: number) {
    this.db
      .prepare(
        'UPDATE workspace_reminders SET next_at = ? WHERE task_id = ? AND next_at < ?',
      )
      .run(next, id, next);
  }

  pendingForMember(account: string, thread: string, sender: string) {
    const rows = this.db
      .prepare(
        `SELECT id,title,spec FROM workspace_tasks JOIN workspace_reminders ON task_id=id
     WHERE account_id=? AND completed=0 AND delivery='pending'
       AND json_extract(spec,'$.source')='chat' AND json_extract(spec,'$.thread')=?
       AND coalesce(json_extract(spec,'$.requestedBy'),json_extract(spec,'$.member'))=?
     ORDER BY due_at,id`,
      )
      .all(account, thread, sender) as unknown as Pick<
      ReminderRow,
      'id' | 'title' | 'spec'
    >[];
    return rows.map(({ id, title, spec }) => ({
      id,
      title,
      reminder: JSON.parse(spec) as Reminder,
      ref: '#' + id.slice(0, 8),
    }));
  }

  reschedule(
    account: string,
    id: string,
    title: string,
    reminder: Reminder,
    expected: Reminder,
  ) {
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const updated = db
        .prepare(
          `UPDATE workspace_reminders SET spec=?, due_at=?, next_at=?
        WHERE task_id=? AND delivery='pending' AND spec=? AND task_id IN
        (SELECT id FROM workspace_tasks WHERE account_id=? AND completed=0)`,
        )
        .run(
          JSON.stringify(reminder),
          reminder.at,
          reminder.at,
          id,
          JSON.stringify(expected),
          account,
        );
      if (updated.changes)
        db.prepare(
          'UPDATE workspace_tasks SET title=? WHERE id=? AND account_id=?',
        ).run(title, id, account);
      db.exec('COMMIT');
      return !!updated.changes;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  // Claim before crossing the network. A crash or lost receipt must never cause a second send.
  transition(
    id: string,
    phase: NotificationPhase,
    from: string,
    state: string,
    expected?: Reminder,
  ) {
    return !!this.db
      .prepare(
        `UPDATE workspace_reminders SET ${phase} = ?, next_at = due_at
      WHERE task_id = ? AND ${phase} = ? AND (? IS NULL OR spec = ?)`,
      )
      .run(
        state,
        id,
        from,
        expected ? JSON.stringify(expected) : null,
        expected ? JSON.stringify(expected) : null,
      ).changes;
  }

  setTask(accountId: string, id: string, completed: boolean) {
    const result = this.db
      .prepare(
        'UPDATE workspace_tasks SET completed = ? WHERE account_id = ? AND id = ?',
      )
      .run(completed ? 1 : 0, accountId, id);
    if (!result.changes) throw new NotFoundException('Task not found.');
    return { completed };
  }

  deleteTask(accountId: string, id: string) {
    const result = this.db
      .prepare('DELETE FROM workspace_tasks WHERE account_id = ? AND id = ?')
      .run(accountId, id);
    if (!result.changes) throw new NotFoundException('Task not found.');
  }

  removeAccount(accountId: string) {
    this.db
      .prepare('DELETE FROM workspace_accounts WHERE account_id = ?')
      .run(accountId);
  }

  onModuleDestroy() {
    this.connection?.close();
  }
}
