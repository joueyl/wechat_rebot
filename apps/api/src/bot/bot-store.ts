import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { load } from 'sqlite-vec';
import { API_CONFIG, type ApiConfig } from '../config/api-config';
import { type BotConfig, emptyConfig, parseConfig } from './bot-rules';
import {
  GroupContext,
  groupContextRetention,
  type GroupContextSnapshot,
} from './bot-group-context';
import {
  parseLearnedTraits,
  traitLabels,
  learnedProfileFields,
  type LearnedTrait,
} from './bot-profile-learning';

export function vector(values: unknown): Float32Array {
  if (
    !Array.isArray(values) ||
    values.length < 1 ||
    values.length > 8192 ||
    values.some((v) => typeof v !== 'number' || !Number.isFinite(v))
  ) {
    throw new Error('Invalid embedding.');
  }
  const result = Float32Array.from(values as number[]);
  if (!result.every(Number.isFinite) || !result.some((x) => x !== 0))
    throw new Error('Invalid embedding norm.');
  return result;
}

export interface Chunk {
  text: string;
  embedding: Float32Array;
}
export interface DocumentVersion {
  id: string;
  title: string;
  kb: string;
  source: string;
}

export interface RagScope {
  id: number;
  account: string;
  thread: string;
  enabled: number;
  revision: number;
  cursor: string | null;
  complete: number;
  updated: number;
  due: number;
  failed: number;
}

export interface RagMessage {
  id: string;
  at: number;
  sender: string;
  body: string;
}

export interface RagHit {
  message: string;
  body: string;
  sender: string;
  at: number;
}

function ragTokens(text: string, query = false) {
  const words: string[] = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.flatMap((word) =>
    /\p{Script=Han}/u.test(word)
      ? Array.from(word).flatMap((char, i, chars) =>
          i + 1 < chars.length
            ? query
              ? [char + chars[i + 1]]
              : [char, char + chars[i + 1]]
            : query && chars.length > 1
              ? []
              : [char],
        )
      : [word.slice(0, 64)],
  );
}

@Injectable()
export class BotStore implements OnModuleDestroy {
  private readonly groupContext = new GroupContext();
  private connection?: DatabaseSync;
  constructor(@Inject(API_CONFIG) private readonly api: ApiConfig) {}

  private get db() {
    if (this.connection) return this.connection;
    const path = this.api.bot?.db ?? ':memory:';
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    }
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
        CREATE TABLE IF NOT EXISTS bot_config(account TEXT PRIMARY KEY, rev INTEGER NOT NULL, json TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS bot_provider_secret(provider TEXT PRIMARY KEY, envelope BLOB NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS bot_cursor(account TEXT PRIMARY KEY, cursor TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS bot_doc(account TEXT, id TEXT, version INTEGER, kb TEXT NOT NULL, title TEXT NOT NULL, source TEXT NOT NULL, published INTEGER NOT NULL,
          PRIMARY KEY(account,id,version)) STRICT;
        CREATE UNIQUE INDEX IF NOT EXISTS bot_doc_current ON bot_doc(account,id) WHERE published=1;
        CREATE TABLE IF NOT EXISTS bot_chunk(id INTEGER PRIMARY KEY, account TEXT NOT NULL, doc TEXT NOT NULL, version INTEGER NOT NULL, model TEXT NOT NULL, dim INTEGER NOT NULL, body TEXT NOT NULL, embedding BLOB NOT NULL,
          FOREIGN KEY(account,doc,version) REFERENCES bot_doc(account,id,version) ON DELETE CASCADE) STRICT;
        CREATE INDEX IF NOT EXISTS bot_chunk_scope ON bot_chunk(account,model,dim);
        CREATE TABLE IF NOT EXISTS bot_log(account TEXT, key TEXT, at TEXT NOT NULL, state TEXT NOT NULL, detail TEXT NOT NULL, PRIMARY KEY(account,key)) STRICT;
        CREATE INDEX IF NOT EXISTS bot_log_recent ON bot_log(account,at DESC);
        CREATE TABLE IF NOT EXISTS rag_scope(
          id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, thread TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0,
          cursor TEXT, complete INTEGER NOT NULL DEFAULT 0,
          updated INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0,
          failed INTEGER NOT NULL DEFAULT 0, UNIQUE(account,thread)) STRICT;
        CREATE INDEX IF NOT EXISTS rag_scope_due ON rag_scope(enabled,due);
        CREATE TABLE IF NOT EXISTS rag_member_learning(
          scope INTEGER NOT NULL REFERENCES rag_scope(id) ON DELETE CASCADE,
          sender TEXT NOT NULL, attempt_at INTEGER NOT NULL,
          pending_ids TEXT NOT NULL, evidence_ids TEXT NOT NULL DEFAULT '[]',
          traits TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY(scope,sender)) STRICT;
        CREATE TABLE IF NOT EXISTS rag_member_learning_pinned(
          scope INTEGER NOT NULL, sender TEXT NOT NULL, PRIMARY KEY(scope,sender),
          FOREIGN KEY(scope,sender) REFERENCES rag_member_learning(scope,sender) ON DELETE CASCADE) STRICT;
        CREATE TRIGGER IF NOT EXISTS rag_member_learning_reset AFTER UPDATE OF revision,enabled ON rag_scope
          WHEN OLD.revision<>NEW.revision OR NEW.enabled=0 BEGIN
          DELETE FROM rag_member_learning WHERE scope=NEW.id;
        END;
        CREATE TABLE IF NOT EXISTS rag_group_context(
          scope INTEGER PRIMARY KEY REFERENCES rag_scope(id) ON DELETE CASCADE,
          snapshot TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;
        CREATE INDEX IF NOT EXISTS rag_group_context_expiration ON rag_group_context(expires_at);
        CREATE TRIGGER IF NOT EXISTS rag_group_context_reset AFTER UPDATE OF revision, enabled ON rag_scope
          WHEN OLD.revision<>NEW.revision OR NEW.enabled=0 BEGIN
            DELETE FROM rag_group_context WHERE scope=NEW.id;
          END;
        CREATE TABLE IF NOT EXISTS rag_checkpoint(
          scope INTEGER PRIMARY KEY REFERENCES rag_scope(id) ON DELETE CASCADE, cursor TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS rag_strategy(scope INTEGER PRIMARY KEY REFERENCES rag_scope(id) ON DELETE CASCADE,
          strategy TEXT NOT NULL, vector_due INTEGER NOT NULL DEFAULT 0) STRICT;
        CREATE TABLE IF NOT EXISTS rag_messages(
          id INTEGER PRIMARY KEY, scope INTEGER NOT NULL REFERENCES rag_scope(id) ON DELETE CASCADE,
          message TEXT NOT NULL, at INTEGER NOT NULL, sender TEXT NOT NULL, body TEXT NOT NULL,
          tokens TEXT NOT NULL, UNIQUE(scope,message)) STRICT;
        CREATE INDEX IF NOT EXISTS rag_messages_time ON rag_messages(scope,at DESC,id DESC);
        CREATE TABLE IF NOT EXISTS rag_vectors(message INTEGER NOT NULL REFERENCES rag_messages(id) ON DELETE CASCADE,
          profile TEXT NOT NULL, dim INTEGER NOT NULL, value BLOB NOT NULL, PRIMARY KEY(message,profile)) STRICT;
        CREATE TABLE IF NOT EXISTS rag_active_profile(scope INTEGER PRIMARY KEY REFERENCES rag_scope(id) ON DELETE CASCADE,
          profile TEXT NOT NULL) STRICT;
        CREATE TABLE IF NOT EXISTS rag_embedding_settings(name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
        CREATE VIRTUAL TABLE IF NOT EXISTS rag_fts USING fts5(tokens);
        CREATE TRIGGER IF NOT EXISTS rag_message_insert AFTER INSERT ON rag_messages BEGIN
          INSERT INTO rag_fts(rowid,tokens) VALUES(new.id,new.tokens);
        END;
        CREATE TRIGGER IF NOT EXISTS rag_message_update AFTER UPDATE OF tokens ON rag_messages BEGIN
          UPDATE rag_fts SET tokens=new.tokens WHERE rowid=new.id;
        END;
        CREATE TRIGGER IF NOT EXISTS rag_message_embedding_invalidate AFTER UPDATE OF body ON rag_messages BEGIN
          DELETE FROM rag_vectors WHERE message=new.id AND new.body<>old.body;
        END;
        CREATE TRIGGER IF NOT EXISTS rag_message_delete AFTER DELETE ON rag_messages BEGIN
          DELETE FROM rag_fts WHERE rowid=old.id;
        END;
      `);
      this.connection = db;
      return db;
    } catch (e) {
      db.close();
      throw e;
    }
  }

  providerSecret(provider: string) {
    return this.db
      .prepare('SELECT envelope FROM bot_provider_secret WHERE provider=?')
      .get(provider)?.envelope as Uint8Array | undefined;
  }

  saveProviderSecret(provider: string, envelope: Uint8Array | null) {
    if (envelope === null) {
      this.db
        .prepare('DELETE FROM bot_provider_secret WHERE provider=?')
        .run(provider);
    } else {
      this.db
        .prepare(
          'INSERT INTO bot_provider_secret VALUES (?,?) ON CONFLICT(provider) DO UPDATE SET envelope=excluded.envelope',
        )
        .run(provider, envelope);
    }
  }

  read(account: string) {
    const stored = this.db
      .prepare('SELECT rev,json FROM bot_config WHERE account=?')
      .get(account);
    return stored
      ? {
          revision: Number(stored.rev),
          config: parseConfig(JSON.parse(String(stored.json))),
        }
      : { revision: 0, config: emptyConfig() };
  }

  private edit<T>(callback: () => T) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = callback();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  save(account: string, revision: number, config: BotConfig) {
    return this.edit(() => {
      const previous = this.read(account);
      if (previous.revision !== revision)
        throw new ConflictException('配置已变化，请重新加载。');
      if (previous.config.embedModel !== config.embedModel)
        throw new BadRequestException('请先重建资料，再切换嵌入模型。');
      for (const row of this.db
        .prepare(
          'SELECT DISTINCT kb FROM bot_doc WHERE account=? AND published=1',
        )
        .all(account)) {
        const before = previous.config.libraries.find(
          (library) => library.id === row.kb,
        );
        const after = config.libraries.find((library) => library.id === row.kb);
        if (
          !before ||
          !after ||
          before.kind !== after.kind ||
          before.target !== after.target
        ) {
          throw new ConflictException({
            code: 'bot_library_published',
            message: '请先撤回该库已发布的资料，再更改知识库的可见范围。',
          });
        }
      }
      this.db
        .prepare(
          'INSERT INTO bot_config VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET rev=excluded.rev,json=excluded.json',
        )
        .run(account, revision + 1, JSON.stringify(config));
      this.db
        .prepare(
          `DELETE FROM rag_member_learning
        WHERE scope IN (SELECT id FROM rag_scope WHERE account=$account)
        AND NOT EXISTS(SELECT 1 FROM rag_scope s
          WHERE s.id=rag_member_learning.scope AND (
            EXISTS(SELECT 1 FROM json_each($conversations) c WHERE json_extract(c.value,'$.target')=s.thread
              AND json_extract(c.value,'$.learnProfile')=1)
            OR (s.thread LIKE '%@chatroom'
              AND NOT EXISTS(SELECT 1 FROM json_each($conversations) c WHERE json_extract(c.value,'$.target')=s.thread
                AND json_extract(c.value,'$.learnProfile')=0)
              AND EXISTS(SELECT 1 FROM json_each($members) m WHERE s.thread=json_extract(m.value,'$.groupId')
                AND rag_member_learning.sender=json_extract(m.value,'$.senderId')
                AND json_extract(m.value,'$.learnProfile')=1))
          ))`,
        )
        .run({
          $account: account,
          $conversations: JSON.stringify(config.conversations),
          $members: JSON.stringify(config.members),
        });
      if (previous.config.enabled !== config.enabled)
        this.db.prepare('DELETE FROM bot_cursor WHERE account=?').run(account);
      return revision + 1;
    });
  }

  enabled() {
    return this.db
      .prepare(
        "SELECT account FROM bot_config WHERE json_extract(json,'$.enabled')=1",
      )
      .all()
      .map((x) => String(x.account));
  }

  cursor(account: string) {
    const row = this.db
      .prepare('SELECT cursor FROM bot_cursor WHERE account=?')
      .get(account);
    return typeof row?.cursor === 'string' ? row.cursor : undefined;
  }

  setCursor(account: string, cursor: string, revision: number) {
    if (this.read(account).revision !== revision) return;
    this.db
      .prepare(
        'INSERT INTO bot_cursor VALUES (?,?) ON CONFLICT(account) DO UPDATE SET cursor=excluded.cursor',
      )
      .run(account, cursor);
  }

  docs(account: string) {
    return this.db
      .prepare(
        `
      SELECT d.id,d.version,d.kb,d.title,d.published,
        (SELECT model FROM bot_chunk c WHERE c.account=d.account AND c.doc=d.id AND c.version=d.version LIMIT 1) AS model
      FROM bot_doc d WHERE account=? AND version=(SELECT max(version) FROM bot_doc WHERE account=d.account AND id=d.id)
      ORDER BY title, id
    `,
      )
      .all(account);
  }

  private bump(account: string) {
    const { revision, config } = this.read(account);
    this.db
      .prepare(
        'INSERT INTO bot_config VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET rev=excluded.rev',
      )
      .run(account, revision + 1, JSON.stringify(config));
  }

  publish(
    account: string,
    revision: number,
    id: string,
    kb: string,
    title: string,
    source: string,
    model: string,
    chunks: Chunk[],
  ) {
    return this.edit(() => {
      const record = this.read(account);
      if (
        record.revision !== revision ||
        !record.config.libraries.some((k) => k.id === kb)
      ) {
        throw new ConflictException('知识库配置已变化，请重新加载。');
      }
      const version = this.insertDocument(
        account,
        { id, kb, title, source },
        model,
        chunks,
      );
      this.bump(account);
      return version;
    });
  }

  private insertDocument(
    account: string,
    item: DocumentVersion,
    model: string,
    chunks: Chunk[],
  ) {
    const { id, kb, title, source } = item;
    const db = this.db;
    const current = db
      .prepare('SELECT max(version) AS v FROM bot_doc WHERE account=? AND id=?')
      .get(account, id);
    const version = Number(current?.v ?? 0) + 1;
    if (version === 1 && this.docs(account).length >= 200)
      throw new ConflictException('每个账号最多保存 200 份资料。');
    db.prepare(
      'UPDATE bot_doc SET published=0 WHERE account=? AND id=? AND published=1',
    ).run(account, id);
    db.prepare('INSERT INTO bot_doc VALUES (?,?,?,?,?,?,1)').run(
      account,
      id,
      version,
      kb,
      title,
      source,
    );
    const insert = db.prepare(
      'INSERT INTO bot_chunk(account,doc,version,model,dim,body,embedding) VALUES (?,?,?,?,?,?,?)',
    );
    for (const chunk of chunks)
      insert.run(
        account,
        id,
        version,
        model,
        chunk.embedding.length,
        chunk.text,
        new Uint8Array(chunk.embedding.buffer),
      );
    return version;
  }

  publishedSources(account: string): DocumentVersion[] {
    return this.db
      .prepare(
        'SELECT id,title,kb,source FROM bot_doc WHERE account=? AND published=1 ORDER BY id',
      )
      .all(account)
      .map((row) => ({
        id: String(row.id),
        title: String(row.title),
        kb: String(row.kb),
        source: String(row.source),
      }));
  }

  switchEmbeddings(
    account: string,
    revision: number,
    embedModel: string,
    key: string,
    staged: (DocumentVersion & { chunks: Chunk[] })[],
  ) {
    return this.edit(() => {
      const current = this.read(account);
      if (current.revision !== revision)
        throw new ConflictException('资料或配置已变化，未切换模型。');
      for (const doc of staged)
        this.insertDocument(account, doc, key, doc.chunks);
      const config = { ...current.config, embedModel };
      this.db
        .prepare(
          `INSERT INTO bot_config VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET rev=excluded.rev,json=excluded.json`,
        )
        .run(account, revision + 1, JSON.stringify(config));
      return revision + 1;
    });
  }

  withdraw(account: string, id: string) {
    return this.edit(() => {
      this.db
        .prepare('UPDATE bot_doc SET published=0 WHERE account=? AND id=?')
        .run(account, id);
      this.bump(account);
    });
  }

  source(account: string, id: string) {
    return this.db
      .prepare(
        'SELECT source,title,kb FROM bot_doc WHERE account=? AND id=? ORDER BY version DESC LIMIT 1',
      )
      .get(account, id);
  }

  retrieve(
    account: string,
    allowed: string[],
    model: string,
    query: Float32Array,
    threshold: number,
  ) {
    if (!allowed.length) return [];
    const rows = this.db
      .prepare(
        `
      SELECT c.id,c.body,d.title,d.id AS documentId,d.kb AS libraryId,d.version,
        vec_distance_cosine(c.embedding, ?) AS distance
      FROM bot_chunk c JOIN bot_doc d ON d.account=c.account AND d.id=c.doc AND d.version=c.version
      WHERE c.account=? AND c.model=? AND c.dim=? AND d.published=1
        AND d.kb IN (SELECT value FROM json_each(?))
      ORDER BY distance, c.id LIMIT 8
    `,
      )
      .all(
        new Uint8Array(query.buffer),
        account,
        model,
        query.length,
        JSON.stringify(allowed),
      );
    const seen = new Set<string>();
    return rows
      .flatMap((r) => {
        const body = String(r.body);
        if (Number(r.distance) > threshold || seen.has(body)) return [];
        seen.add(body);
        return [
          {
            id: Number(r.id),
            body,
            title: String(r.title),
            documentId: String(r.documentId),
            libraryId: String(r.libraryId),
            version: Number(r.version),
            distance: Number(r.distance),
          },
        ];
      })
      .slice(0, 3);
  }

  claim(account: string, key: string) {
    return Boolean(
      this.db
        .prepare('INSERT OR IGNORE INTO bot_log VALUES (?,?,?,?,?)')
        .run(account, key, new Date().toISOString(), 'processing', '{}')
        .changes,
    );
  }

  record(account: string, key: string, state: string, detail: object) {
    this.db
      .prepare('UPDATE bot_log SET state=?,detail=? WHERE account=? AND key=?')
      .run(state, JSON.stringify(detail), account, key);
  }

  logs(account: string) {
    return this.db
      .prepare(
        'SELECT key,at,state,detail FROM bot_log WHERE account=? ORDER BY at DESC LIMIT 100',
      )
      .all(account)
      .map((row) => ({
        key: String(row.key),
        at: String(row.at),
        state: String(row.state),
        detail: JSON.parse(String(row.detail)) as unknown,
      }));
  }

  removeAccount(account: string) {
    this.edit(() => {
      for (const sql of [
        'DELETE FROM bot_config WHERE account=?',
        'DELETE FROM bot_cursor WHERE account=?',
        'DELETE FROM bot_doc WHERE account=?',
        'DELETE FROM bot_log WHERE account=?',
        'DELETE FROM rag_scope WHERE account=?',
      ])
        this.db.prepare(sql).run(account);
    });
  }

  learnedProfiles(account: string, now = Date.now()) {
    return this.db
      .prepare(
        `SELECT s.thread AS groupId, l.sender AS senderId, l.traits, l.updated_at AS updatedAt, p.sender IS NOT NULL AS pinned
      FROM rag_member_learning l JOIN rag_scope s ON s.id=l.scope
      LEFT JOIN rag_member_learning_pinned p ON p.scope=l.scope AND p.sender=l.sender
      WHERE s.account=? AND s.enabled=1 AND (l.updated_at>? OR p.sender IS NOT NULL) AND l.traits<>'[]'`,
      )
      .all(account, now - 30 * 86_400_000)
      .map((row) => {
        const traitIds = parseLearnedTraits(String(row.traits)) ?? [];
        return {
          groupId: String(row.groupId),
          senderId: String(row.senderId),
          updatedAt: Number(row.updatedAt),
          traitIds,
          pinned: row.pinned === 1,
          traits: traitLabels(traitIds),
        };
      });
  }

  private learnedTraitIds(
    account: string,
    thread: string,
    sender: string,
    now = Date.now(),
  ) {
    const row = this.db
      .prepare(
        `SELECT l.traits FROM rag_member_learning l JOIN rag_scope s ON s.id=l.scope
      LEFT JOIN rag_member_learning_pinned p ON p.scope=l.scope AND p.sender=l.sender
      WHERE s.account=? AND s.thread=? AND s.enabled=1 AND l.sender=? AND (l.updated_at>? OR p.sender IS NOT NULL)`,
      )
      .get(account, thread, sender, now - 30 * 86_400_000);
    return typeof row?.traits === 'string'
      ? (parseLearnedTraits(row.traits) ?? [])
      : [];
  }

  learnedProfile(account: string, thread: string, sender: string) {
    return traitLabels(this.learnedTraitIds(account, thread, sender));
  }

  learnedProfileData(account: string, thread: string, sender: string) {
    return learnedProfileFields(this.learnedTraitIds(account, thread, sender));
  }

  clearLearnedProfile(account: string, thread: string, sender: string) {
    this.db
      .prepare(
        `DELETE FROM rag_member_learning WHERE scope IN
     (SELECT id FROM rag_scope WHERE account=? AND thread=?) AND sender=?`,
      )
      .run(account, thread, sender);
  }

  editLearnedProfile(
    account: string,
    thread: string,
    sender: string,
    updatedAt: number,
    traits: LearnedTrait[] | 'resume',
  ) {
    return this.edit(() => {
      const scope = this.ragStrategy(account, thread);
      if (!scope) throw new NotFoundException('档案不存在。');
      const now = Math.max(Date.now(), updatedAt + 1);
      const write = this.db
        .prepare(
          `UPDATE rag_member_learning SET
        traits=COALESCE(?,traits),updated_at=?,attempt_at=0,pending_ids='[]',evidence_ids='[]'
        WHERE scope=? AND sender=? AND updated_at=? AND traits<>'[]'`,
        )
        .run(
          traits === 'resume' ? null : JSON.stringify(traits),
          now,
          scope.id,
          sender,
          updatedAt,
        );
      if (!write.changes)
        throw new ConflictException({ code: 'learned_profile_changed' });
      this.db
        .prepare(
          traits === 'resume'
            ? 'DELETE FROM rag_member_learning_pinned WHERE scope=? AND sender=?'
            : 'INSERT OR IGNORE INTO rag_member_learning_pinned(scope,sender) VALUES(?,?)',
        )
        .run(scope.id, sender);
      return this.learnedProfiles(account, now).find(
        (item) => item.groupId === thread && item.senderId === sender,
      )!;
    });
  }

  reserveProfileLearning(
    account: string,
    thread: string,
    sender: string,
    revision: number,
    ids: string[],
    now = Date.now(),
  ) {
    return this.edit(() => {
      const state = this.read(account);
      const scope = this.ragStrategy(account, thread);
      const group = thread.endsWith('@chatroom');
      const conversation = state.config.conversations.find(
        (item) =>
          item.target === thread && item.kind === (group ? 'group' : 'direct'),
      );
      const learning =
        conversation?.learnProfile ??
        (group &&
          state.config.members.some(
            (member) =>
              member.groupId === thread &&
              member.senderId === sender &&
              member.learnProfile,
          ));
      if (
        !scope ||
        !state.config.enabled ||
        state.revision !== revision ||
        !learning ||
        (!group && sender !== thread)
      )
        return;
      const row = this.db
        .prepare(
          `INSERT INTO rag_member_learning(scope,sender,attempt_at,pending_ids) VALUES(?,?,?,?)
        ON CONFLICT(scope,sender) DO UPDATE SET attempt_at=excluded.attempt_at,pending_ids=excluded.pending_ids
        WHERE rag_member_learning.attempt_at<=? AND rag_member_learning.pending_ids<>excluded.pending_ids
        AND NOT EXISTS(SELECT 1 FROM rag_member_learning_pinned p WHERE p.scope=rag_member_learning.scope AND p.sender=rag_member_learning.sender)`,
        )
        .run(
          scope.id,
          sender,
          now,
          JSON.stringify(ids),
          now - 12 * 60 * 60_000,
        );
      return row.changes ? { scope: scope.id, at: now } : undefined;
    });
  }

  releaseProfileLearning(
    sender: string,
    reservation: { scope: number; at: number },
  ) {
    this.db
      .prepare(
        `UPDATE rag_member_learning SET attempt_at=0,pending_ids='[]'
      WHERE scope=? AND sender=? AND attempt_at=? AND updated_at<>attempt_at`,
      )
      .run(reservation.scope, sender, reservation.at);
  }

  finishProfileLearning(
    account: string,
    revision: number,
    sender: string,
    reservation: { scope: number; at: number },
    traits: LearnedTrait[],
  ) {
    this.edit(() => {
      if (this.read(account).revision !== revision) return;
      this.db
        .prepare(
          `UPDATE rag_member_learning
        SET traits=?,updated_at=?,evidence_ids=pending_ids
        WHERE scope=? AND sender=? AND attempt_at=?`,
        )
        .run(
          JSON.stringify(traits),
          reservation.at,
          reservation.scope,
          sender,
          reservation.at,
        );
    });
  }

  ragScopes(account: string) {
    return this.db
      .prepare(
        `
      SELECT s.thread, s.enabled, s.complete, s.updated, s.failed,
        COALESCE((SELECT strategy FROM rag_strategy WHERE scope=s.id),'local') AS strategy,
        (SELECT count(*) FROM rag_vectors v JOIN rag_messages m ON m.id=v.message
          JOIN rag_active_profile a ON a.scope=m.scope AND a.profile=v.profile WHERE m.scope=s.id) AS vectors,
        (SELECT count(*) FROM rag_messages m WHERE m.scope=s.id) AS messages
      FROM rag_scope s WHERE s.account=? ORDER BY s.thread
    `,
      )
      .all(account);
  }

  configureRag(
    account: string,
    thread: string,
    action: 'enable' | 'pause' | 'clear' | 'rebuild',
    strategy?: string,
  ) {
    this.edit(() => {
      if (action === 'clear') {
        this.db
          .prepare('DELETE FROM rag_scope WHERE account=? AND thread=?')
          .run(account, thread);
        return;
      }
      if (action === 'enable')
        this.db
          .prepare(
            `
        INSERT INTO rag_scope(account,thread,enabled) VALUES(?,?,?)
        ON CONFLICT(account,thread) DO UPDATE SET enabled=excluded.enabled,
        revision=revision+1,due=0,failed=0
      `,
          )
          .run(account, thread, 1);
      else
        this.db
          .prepare(
            `UPDATE rag_scope SET enabled=?, revision=revision+1,due=0,failed=0
          WHERE account=? AND thread=?`,
          )
          .run(Number(action === 'rebuild'), account, thread);
      if (strategy)
        this.db
          .prepare(
            `INSERT INTO rag_strategy(scope,strategy)
          SELECT id,? FROM rag_scope WHERE account=? AND thread=?
          ON CONFLICT(scope) DO UPDATE SET strategy=excluded.strategy,vector_due=0
        `,
          )
          .run(strategy, account, thread);
      if (action === 'rebuild') {
        this.db
          .prepare(
            'UPDATE rag_scope SET cursor=NULL,complete=0 WHERE account=? AND thread=?',
          )
          .run(account, thread);
        this.db
          .prepare(
            'DELETE FROM rag_checkpoint WHERE scope=(SELECT id FROM rag_scope WHERE account=? AND thread=?)',
          )
          .run(account, thread);
        this.db
          .prepare(
            `DELETE FROM rag_vectors WHERE message IN (SELECT m.id FROM rag_messages m
          JOIN rag_scope s ON s.id=m.scope WHERE s.account=? AND s.thread=?)`,
          )
          .run(account, thread);
      }
    });
  }

  mergeGroupContext(
    account: string,
    thread: string,
    scope: Pick<RagScope, 'id' | 'revision'>,
    messages: RagMessage[],
    removed: string[],
    trigger: string,
    now = Date.now(),
  ) {
    if (!thread.endsWith('@chatroom')) return [];
    return this.edit(() => {
      const match = this.ragStrategy(account, thread);
      if (match?.id !== scope.id || match.revision !== scope.revision)
        return [];
      const previous = this.readGroupContext(scope.id, now);
      const next = this.groupContext.merge(
        previous,
        messages,
        removed,
        trigger,
        now,
      );
      this.saveGroupContext(scope.id, next, now);
      const position = next.entries.findIndex((item) => item.id === trigger);
      return position < 0 ? next.entries : next.entries.slice(0, position);
    });
  }

  private readGroupContext(id: number, now: number) {
    const row = this.db
      .prepare(
        'SELECT snapshot FROM rag_group_context WHERE scope=? AND expires_at>=?',
      )
      .get(id, now);
    return typeof row?.snapshot === 'string'
      ? (JSON.parse(row.snapshot) as GroupContextSnapshot)
      : undefined;
  }

  private saveGroupContext(
    id: number,
    next: GroupContextSnapshot,
    now: number,
  ) {
    if (!next.entries.length && !next.anchor) {
      this.db.prepare('DELETE FROM rag_group_context WHERE scope=?').run(id);
      return;
    }
    const expiresAt =
      (next.entries[0]?.at ?? next.anchor?.at ?? now) + groupContextRetention;
    this.db
      .prepare(
        `INSERT INTO rag_group_context(scope,snapshot,expires_at) VALUES(?,?,?)
      ON CONFLICT(scope) DO UPDATE SET snapshot=excluded.snapshot,expires_at=excluded.expires_at
      WHERE snapshot<>excluded.snapshot OR expires_at<>excluded.expires_at`,
      )
      .run(id, JSON.stringify(next), expiresAt);
  }

  nextRag(now: number) {
    this.db
      .prepare('DELETE FROM rag_group_context WHERE expires_at<?')
      .run(now);
    return this.db
      .prepare(
        'SELECT * FROM rag_scope WHERE enabled=1 AND due<=? ORDER BY due,id LIMIT 1',
      )
      .get(now) as RagScope | undefined;
  }

  failRag(scope: RagScope, now: number) {
    this.db
      .prepare(
        'UPDATE rag_scope SET failed=failed+1,due=? WHERE id=? AND revision=?',
      )
      .run(
        now + Math.min(30_000 * 2 ** Math.min(scope.failed, 6), 900_000),
        scope.id,
        scope.revision,
      );
  }

  ragCheckpoint(scope: number) {
    return this.db
      .prepare('SELECT cursor FROM rag_checkpoint WHERE scope=?')
      .get(scope)?.cursor as string | undefined;
  }

  resetRag(scope: RagScope) {
    this.edit(() => {
      const progress = this.db
        .prepare(
          `UPDATE rag_scope SET revision=revision+1,
        cursor=NULL,complete=0,failed=0,due=0 WHERE id=? AND revision=? AND enabled=1`,
        )
        .run(scope.id, scope.revision);
      if (!progress.changes) return;
      this.db.prepare('DELETE FROM rag_messages WHERE scope=?').run(scope.id);
      this.db.prepare('DELETE FROM rag_checkpoint WHERE scope=?').run(scope.id);
    });
  }

  saveRagPage(
    scope: RagScope,
    cursor: string | null,
    messages: RagMessage[],
    removed: string[],
    now: number,
    eventCursor?: string,
    delta = false,
    hasMore = false,
  ) {
    this.edit(() => {
      const progress = this.db
        .prepare(
          `
        UPDATE rag_scope SET cursor=?,complete=?,updated=?,failed=0,due=?
        WHERE id=? AND enabled=1 AND revision=?
      `,
        )
        .run(
          cursor,
          Number(!cursor),
          now,
          now +
            (cursor || hasMore ? 3000 : delta || eventCursor ? 15_000 : 60_000),
          scope.id,
          scope.revision,
        );
      if (!progress.changes) return;
      if (eventCursor)
        this.db
          .prepare(
            `INSERT INTO rag_checkpoint VALUES(?,?) ON CONFLICT(scope) DO UPDATE SET
          cursor=CASE WHEN ? THEN excluded.cursor ELSE cursor END`,
          )
          .run(scope.id, eventCursor, Number(delta));
      const write = this.db.prepare(`
        INSERT INTO rag_messages(scope,message,at,sender,body,tokens) VALUES(?,?,?,?,?,?)
        ON CONFLICT(scope,message) DO UPDATE SET at=excluded.at,sender=excluded.sender,
        body=excluded.body,tokens=excluded.tokens WHERE body<>excluded.body OR at<>excluded.at OR sender<>excluded.sender
      `);
      for (const message of messages)
        write.run(
          scope.id,
          message.id,
          message.at,
          message.sender,
          message.body,
          ragTokens(message.body).join(' '),
        );
      const drop = this.db.prepare(
        'DELETE FROM rag_messages WHERE scope=? AND message=?',
      );
      for (const id of removed) drop.run(scope.id, id);
      if (removed.length) {
        this.db
          .prepare(
            `DELETE FROM rag_member_learning WHERE scope=? AND EXISTS(
          SELECT 1 FROM json_each(?) gone WHERE gone.value IN
            (SELECT value FROM json_each(pending_ids) UNION SELECT value FROM json_each(evidence_ids)))`,
          )
          .run(scope.id, JSON.stringify(removed));
        const context = this.readGroupContext(scope.id, now);
        if (context) {
          const ids = new Set(removed);
          this.saveGroupContext(
            scope.id,
            {
              ...context,
              entries: context.entries.filter((item) => !ids.has(item.id)),
            },
            now,
          );
        }
      }
      this.db
        .prepare('DELETE FROM rag_messages WHERE scope=? AND at<?')
        .run(scope.id, now - 30 * 86_400_000);
      this.db
        .prepare(
          `DELETE FROM rag_messages WHERE scope=? AND id NOT IN (
        SELECT id FROM rag_messages WHERE scope=? ORDER BY at DESC,id DESC LIMIT 2000
      )`,
        )
        .run(scope.id, scope.id);
    });
  }

  searchRag(account: string, thread: string, query: string, excluding = '') {
    const tokens = [...new Set(ragTokens(query.slice(0, 512), true))].slice(
      0,
      32,
    );
    if (!tokens.length) return [];
    return this.db
      .prepare(
        `
      SELECT m.message, m.body, m.sender, m.at FROM rag_fts
      JOIN rag_messages m ON m.id=rag_fts.rowid
      JOIN rag_scope s ON s.id=m.scope
      WHERE rag_fts MATCH ? AND s.account=? AND s.thread=? AND s.enabled=1 AND m.message<>?
      ORDER BY rank,m.at DESC LIMIT 8
    `,
      )
      .all(
        tokens.map((token) => `"${token}"`).join(' OR '),
        account,
        thread,
        excluding,
      ) as unknown as RagHit[];
  }

  ragSetting(name: string) {
    return this.db
      .prepare('SELECT value FROM rag_embedding_settings WHERE name=?')
      .get(name)?.value as string | undefined;
  }

  setRagSetting(name: string, value: string) {
    this.db
      .prepare(
        `INSERT INTO rag_embedding_settings VALUES(?,?)
      ON CONFLICT(name) DO UPDATE SET value=excluded.value`,
      )
      .run(name, value);
  }

  ragStrategy(account: string, thread: string) {
    return this.db
      .prepare(
        `SELECT s.id, s.revision, COALESCE(r.strategy,'local') AS strategy
      FROM rag_scope s LEFT JOIN rag_strategy r ON r.scope=s.id WHERE s.account=? AND s.thread=? AND s.enabled=1
    `,
      )
      .get(account, thread) as
      { id: number; revision: number; strategy: string } | undefined;
  }

  nextVectorScope(now: number) {
    return this.db
      .prepare(
        `SELECT s.*, COALESCE(r.strategy,'local') AS strategy FROM rag_scope s
      LEFT JOIN rag_strategy r ON r.scope=s.id WHERE s.enabled=1 AND COALESCE(r.vector_due,0)<=?
      AND EXISTS (SELECT 1 FROM rag_messages WHERE scope=s.id)
      ORDER BY COALESCE(r.vector_due,0),s.id LIMIT 1`,
      )
      .get(now) as (RagScope & { strategy: string }) | undefined;
  }

  vectorDue(scope: RagScope, due: number) {
    this.db
      .prepare(
        `INSERT INTO rag_strategy(scope,strategy,vector_due)
      SELECT id,'local',? FROM rag_scope WHERE id=? AND revision=?
      ON CONFLICT(scope) DO UPDATE SET vector_due=excluded.vector_due`,
      )
      .run(due, scope.id, scope.revision);
  }

  unembedded(scope: number, profile: string) {
    return this.db
      .prepare(
        `SELECT m.id, m.body FROM rag_messages m WHERE m.scope=? AND NOT EXISTS
      (SELECT 1 FROM rag_vectors v WHERE v.message=m.id AND v.profile=?)
      ORDER BY m.at DESC LIMIT 4`,
      )
      .all(scope, profile) as { id: number; body: string }[];
  }

  saveVectors(
    scope: RagScope,
    profile: string,
    rows: { id: number; body: string; vector: Float32Array }[],
  ) {
    this.edit(() => {
      const write = this.db
        .prepare(`INSERT OR REPLACE INTO rag_vectors(message,profile,dim,value)
        SELECT m.id,?,?,? FROM rag_messages m JOIN rag_scope s ON s.id=m.scope
        WHERE m.id=? AND m.body=? AND s.id=? AND s.revision=? AND s.enabled=1`);
      for (const row of rows)
        write.run(
          profile,
          row.vector.length,
          row.vector,
          row.id,
          row.body,
          scope.id,
          scope.revision,
        );
    });
  }

  hasVectors(scope: number, profile: string) {
    return !!this.db
      .prepare(
        `SELECT 1 FROM rag_vectors v JOIN rag_messages m ON m.id=v.message
      WHERE m.scope=? AND v.profile=? LIMIT 1`,
      )
      .get(scope, profile);
  }

  activeRagProfile(scope: number) {
    return this.db
      .prepare('SELECT profile FROM rag_active_profile WHERE scope=?')
      .get(scope)?.profile as string | undefined;
  }

  activateRagProfile(scope: RagScope, profile: string) {
    this.edit(() => {
      const current = this.db
        .prepare(
          'SELECT revision,complete FROM rag_scope WHERE id=? AND enabled=1',
        )
        .get(scope.id);
      if (current?.revision !== scope.revision) return;
      const active = this.activeRagProfile(scope.id);
      if (active === profile || !this.hasVectors(scope.id, profile)) return;
      // First-time indexing can serve partial results. A replacement must finish
      // staging all eligible messages before changing the active model.
      if (
        active &&
        (!current.complete || this.unembedded(scope.id, profile).length)
      )
        return;
      this.db
        .prepare(
          `INSERT INTO rag_active_profile VALUES(?,?)
        ON CONFLICT(scope) DO UPDATE SET profile=excluded.profile`,
        )
        .run(scope.id, profile);
      this.db
        .prepare(
          `DELETE FROM rag_vectors WHERE profile<>?
        AND message IN (SELECT id FROM rag_messages WHERE scope=?)`,
        )
        .run(profile, scope.id);
    });
  }

  vectorRag(
    account: string,
    thread: string,
    profile: string,
    vector: Float32Array,
    excluding: string,
  ) {
    return this.db
      .prepare(
        `SELECT m.message,m.body,m.sender,m.at,vec_distance_cosine(v.value,?) AS distance
      FROM rag_scope s JOIN rag_messages m ON m.scope=s.id JOIN rag_vectors v ON v.message=m.id
      WHERE s.account=? AND s.thread=? AND s.enabled=1 AND v.profile=? AND v.dim=? AND m.message<>?
      AND distance<=0.45 ORDER BY distance LIMIT 8
    `,
      )
      .all(
        vector,
        account,
        thread,
        profile,
        vector.length,
        excluding,
      ) as unknown as RagHit[];
  }

  onModuleDestroy() {
    this.connection?.close();
    this.connection = undefined;
  }
}
