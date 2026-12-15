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

interface TaskRow {
  id: string;
  title: string;
  completed: number;
  createdAt: string;
}

@Injectable()
export class WorkspaceStore implements OnModuleDestroy {
  private connection?: DatabaseSync;

  constructor(@Inject(API_CONFIG) private readonly config: ApiConfig) {}

  private get db() {
    if (this.connection) return this.connection;
    const path = this.config.workspaceDb ?? ':memory:';
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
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
        'SELECT id, title, completed, created_at AS createdAt FROM workspace_tasks WHERE account_id = ? ORDER BY created_at DESC, id',
      )
      .all(accountId) as unknown as TaskRow[];
    return {
      note: typeof row?.note === 'string' ? row.note : '',
      tasks: tasks.map((task) => ({
        ...task,
        completed: task.completed === 1,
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

  createTask(accountId: string, title: string) {
    const db = this.db;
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
    return task;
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
