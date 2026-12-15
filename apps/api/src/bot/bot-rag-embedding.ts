import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { API_CONFIG, type ApiConfig } from '../config/api-config';
import { BotProviders } from './bot-providers';
import { BotStore, type RagHit, vector } from './bot-store';

const local = {
  id: 'local',
  model: 'bge-small-zh-v1.5',
  key: 'bge-small-zh-v1.5:9507db3:q8:cls:512',
  dimensions: 512,
} as const;
type RemoteId = 'openai' | 'backup';
type Remote = {
  id: RemoteId;
  model: string;
  url: string;
  secret: string;
  signature: string;
};
type Check = {
  state:
    | 'supported'
    | 'unsupported'
    | 'unauthorized'
    | 'rate_limited'
    | 'unavailable';
  dimensions?: number;
  ms: number;
  at: number;
};
type Profile = {
  key: string;
  dimensions: number;
  embed: (input: string[], query: boolean) => Promise<Float32Array[]>;
  recheck?: RemoteId;
};

function fuse(keywords: RagHit[], vectors: RagHit[]) {
  const candidates = new Map<string, { hit: RagHit; score: number }>();
  for (const list of [keywords, vectors])
    list.forEach((hit, index) => {
      const previous = candidates.get(hit.message);
      candidates.set(hit.message, {
        hit,
        score: (previous?.score ?? 0) + 1 / (60 + index + 1),
      });
    });
  return [...candidates.values()]
    .sort((a, b) => b.score - a.score || b.hit.at - a.hit.at)
    .slice(0, 8)
    .map(({ hit }) => hit);
}

@Injectable()
export class BotRagEmbedding implements OnModuleInit, OnModuleDestroy {
  private worker?: Worker;
  private idle?: ReturnType<typeof setTimeout>;
  private running = false;
  private closed = false;
  private timer?: ReturnType<typeof setInterval>;
  private localStatus = 'idle';
  private pendingLocal = false;
  private readonly shutdown = new AbortController();

  constructor(
    @Inject(API_CONFIG) private readonly api: ApiConfig,
    private readonly store: BotStore,
    private readonly providers: BotProviders,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), 3500);
    this.timer.unref();
  }

  onModuleDestroy() {
    this.closed = true;
    this.shutdown.abort();
    clearInterval(this.timer);
    this.releaseWorker();
  }

  private releaseWorker() {
    clearTimeout(this.idle);
    if (this.worker) void this.worker.terminate();
    this.worker = undefined;
  }

  private localEmbed(input: string[], query: boolean): Promise<Float32Array[]> {
    if (this.pendingLocal || this.closed)
      return Promise.reject(new Error('Local embedding busy.'));
    clearTimeout(this.idle);
    const worker = (this.worker ??= new Worker(
      join(__dirname, 'rag-embedding-worker.js'),
    ));
    this.pendingLocal = true;
    this.localStatus = 'working';
    return new Promise<Float32Array[]>((resolve, reject) => {
      const done = (error?: Error, value?: Float32Array[]) => {
        clearTimeout(timer);
        worker.off('message', receive);
        worker.off('error', failed);
        worker.off('exit', exited);
        this.pendingLocal = false;
        this.localStatus = error ? 'unavailable' : 'ready';
        if (error) {
          this.releaseWorker();
          reject(error);
        } else {
          this.idle = setTimeout(() => {
            this.releaseWorker();
            this.localStatus = 'idle';
          }, 300_000);
          this.idle.unref();
          resolve(value ?? []);
        }
      };
      const failed = () => done(new Error('Local model failed.'));
      const exited = () => failed();
      const receive = (result: unknown) => {
        try {
          if (!Array.isArray(result) || result.length !== input.length)
            return failed();
          const vectors = result.map(vector);
          if (vectors.some((item) => item.length !== local.dimensions))
            return failed();
          done(undefined, vectors);
        } catch {
          failed();
        }
      };
      const timer = setTimeout(failed, query ? 4000 : 180_000);
      worker.once('message', receive);
      worker.once('error', failed);
      worker.once('exit', exited);
      worker.postMessage(
        query
          ? input.map((text) => `为这个句子生成表示以用于检索相关文章：${text}`)
          : input,
      );
    });
  }

  private remote(id: RemoteId): Remote | undefined {
    try {
      const backup = this.api.bot?.ragEmbedding;
      if (id === 'backup' && !backup) return;
      const model =
        id === 'openai'
          ? (this.api.bot?.embedModel ?? 'text-embedding-3-small')
          : backup!.model;
      const url =
        id === 'openai'
          ? 'https://api.openai.com/v1/embeddings'
          : `${backup!.baseUrl}/embeddings`;
      const secret =
        id === 'openai' ? this.providers.credential('openai') : backup!.key;
      const signature = createHash('sha256')
        .update(JSON.stringify([id, model, url, secret]))
        .digest('hex');
      return { id, model, url, secret, signature };
    } catch {
      return;
    }
  }

  private async request(remote: Remote, input: string[], timeout: number) {
    const response = await fetch(remote.url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([
        this.shutdown.signal,
        AbortSignal.timeout(timeout),
      ]),
      headers: {
        Authorization: `Bearer ${remote.secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: remote.model, input }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      const status = response.status;
      throw new Error(
        status === 401 || status === 403
          ? 'unauthorized'
          : status === 429
            ? 'rate_limited'
            : status === 404 || status === 405 || status === 501
              ? 'unsupported'
              : 'unavailable',
      );
    }
    const payload = (await response.json()) as {
      data?: { index: number; embedding: unknown }[];
    };
    if (!Array.isArray(payload.data) || payload.data.length !== input.length)
      throw new Error('unavailable');
    const sorted = [...payload.data].sort((a, b) => a.index - b.index);
    const output = sorted.map((item, i) => {
      if (item.index !== i) throw new Error('unavailable');
      return vector(item.embedding);
    });
    if (output.some((value) => value.length !== output[0]?.length))
      throw new Error('unavailable');
    return output;
  }

  private readCheck(remote: Remote): Check | undefined {
    const status = this.store.ragSetting(`capability:${remote.id}`);
    if (!status) return;
    const parsed = JSON.parse(status) as Check & { signature: string };
    if (parsed.signature !== remote.signature) return;
    const { state, dimensions, ms, at } = parsed;
    return { state, dimensions, ms, at };
  }

  async test(id: RemoteId) {
    const remote = this.remote(id);
    if (!remote) return { state: 'unconfigured' };
    const at = Date.now();
    let details: Pick<Check, 'state' | 'dimensions'>;
    try {
      const [result] = await this.request(remote, ['向量化能力检测'], 8000);
      details = { state: 'supported', dimensions: result.length };
    } catch (error) {
      const status = error instanceof Error ? error.message : '';
      details = {
        state:
          status === 'unauthorized' ||
          status === 'rate_limited' ||
          status === 'unsupported'
            ? status
            : 'unavailable',
      };
    }
    const state: Check = { ...details, at, ms: Date.now() - at };
    if (!this.closed)
      this.store.setRagSetting(
        `capability:${id}`,
        JSON.stringify({ ...state, signature: remote.signature }),
      );
    return state;
  }

  status() {
    return [
      ...(['openai', 'backup'] as const).map((id) => {
        const remote = this.remote(id);
        return {
          id,
          model: remote?.model,
          ...(remote
            ? (this.readCheck(remote) ?? { state: 'unknown' })
            : { state: 'unconfigured' }),
        };
      }),
      {
        id: local.id,
        model: local.model,
        dimensions: local.dimensions,
        state: this.localStatus,
      },
    ];
  }

  private async profile(
    account: string,
    thread: string,
    strategy: string,
    detect: boolean,
    matching?: string,
  ): Promise<Profile | undefined> {
    if (strategy !== 'local') {
      const config = this.store.read(account).config;
      const mode = config.conversations.find(
        ({ target }) => target === thread,
      )?.mode;
      const scene = !mode || mode === 'inherit' ? config.defaults.mode : mode;
      const ids: RemoteId[] =
        strategy === 'backup'
          ? ['backup']
          : config.replyProviders?.[scene]?.provider === 'deepseek'
            ? ['backup']
            : ['openai', 'backup'];
      for (const id of ids) {
        const candidate = this.remote(id);
        if (!candidate) continue;
        let checked = this.readCheck(candidate);
        if (
          detect &&
          (!checked ||
            ((checked.state === 'unavailable' ||
              checked.state === 'rate_limited') &&
              Date.now() - checked.at > 300_000))
        ) {
          const result = await this.test(id);
          checked = 'at' in result ? result : undefined;
        }
        if (checked?.state === 'supported' && checked.dimensions) {
          const dimensions = checked.dimensions;
          const key = createHash('sha256')
            .update(
              JSON.stringify([
                candidate.id,
                candidate.url,
                candidate.model,
                dimensions,
              ]),
            )
            .digest('hex');
          if (matching && key !== matching) continue;
          return {
            key,
            dimensions,
            recheck: candidate.id,
            embed: (input, query) =>
              this.request(candidate, input, query ? 3000 : 12_000),
          };
        }
      }
      if (strategy === 'backup') return;
    }
    if (matching && matching !== local.key) return;
    return {
      key: local.key,
      dimensions: local.dimensions,
      embed: (input, query) => this.localEmbed(input, query),
    };
  }

  async search(account: string, thread: string, query: string, excluding = '') {
    const scope = this.store.ragStrategy(account, thread);
    if (!scope) return [];
    const keyword = this.store.searchRag(account, thread, query, excluding);
    try {
      const active = this.store.activeRagProfile(scope.id);
      if (!active) return keyword;
      const profile = await this.profile(
        account,
        thread,
        scope.strategy,
        false,
        active,
      );
      if (!profile || !this.store.hasVectors(scope.id, profile.key))
        return keyword;
      const [value] = await profile.embed([query.slice(0, 512)], true);
      const current = this.store.ragStrategy(account, thread);
      if (current?.id !== scope.id || current.revision !== scope.revision)
        return [];
      const refreshed = this.store.searchRag(account, thread, query, excluding);
      return value?.length === profile.dimensions
        ? fuse(
            refreshed,
            this.store.vectorRag(
              account,
              thread,
              profile.key,
              value,
              excluding,
            ),
          )
        : refreshed;
    } catch {
      const current = this.store.ragStrategy(account, thread);
      return current?.id === scope.id && current.revision === scope.revision
        ? this.store.searchRag(account, thread, query, excluding)
        : [];
    }
  }

  async tick(now = Date.now()) {
    if (this.running || this.closed) return;
    this.running = true;
    let scope: ReturnType<BotStore['nextVectorScope']>;
    try {
      scope = this.store.nextVectorScope(now);
      if (!scope) return;
      const profile = await this.profile(
        scope.account,
        scope.thread,
        scope.strategy,
        true,
      );
      const rows = profile ? this.store.unembedded(scope.id, profile.key) : [];
      if (profile && rows.length && !this.closed) {
        const current = this.store.ragStrategy(scope.account, scope.thread);
        if (current?.id !== scope.id || current.revision !== scope.revision)
          return;
        const vectors = await profile.embed(
          rows.map(({ body }) => body),
          false,
        );
        if (
          vectors.length !== rows.length ||
          vectors.some((item) => item.length !== profile.dimensions)
        ) {
          if (profile.recheck) await this.test(profile.recheck);
          throw new Error('Embedding dimensions changed.');
        }
        if (!this.closed)
          this.store.saveVectors(
            scope,
            profile.key,
            rows.map((row, index) => ({ ...row, vector: vectors[index] })),
          );
      }
      if (profile && !this.closed)
        this.store.activateRagProfile(scope, profile.key);
      if (!this.closed)
        this.store.vectorDue(scope, Date.now() + (rows.length ? 2500 : 60_000));
    } catch {
      if (scope && !this.closed) {
        try {
          this.store.vectorDue(scope, Date.now() + 60_000);
        } catch {
          /* Leave the task recoverable. */
        }
      }
    } finally {
      this.running = false;
    }
  }
}
