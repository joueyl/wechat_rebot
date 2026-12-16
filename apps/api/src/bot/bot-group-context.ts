import type { RagMessage } from './bot-store';

export interface ContextMessage extends RagMessage {
  excerpt?: true;
}

export const groupContextRetention = 30 * 86_400_000;

// Conservative, provider-independent estimate: JSON UTF-8 bytes plus framing.
// It is a budget for the history segment, not total model input.
function estimate(message: ContextMessage) {
  return Buffer.byteLength(JSON.stringify(message), 'utf8') + 16;
}

export interface GroupContextSnapshot {
  anchor?: Pick<RagMessage, 'id' | 'at'>;
  entries: ContextMessage[];
}

export class GroupContext {
  constructor(private readonly budget = 30_000) {}

  merge(
    previous: GroupContextSnapshot | undefined,
    snapshot: RagMessage[],
    removed: string[],
    trigger: string,
    now = Date.now(),
  ): GroupContextSnapshot {
    const buffer: GroupContextSnapshot =
      previous &&
      (!previous.entries[0] ||
        previous.entries[0].at >= now - groupContextRetention)
        ? { anchor: previous.anchor, entries: [...previous.entries] }
        : { entries: [] };
    const gone = new Set(removed);
    const seen = new Set<string>();
    const visible = snapshot.filter((item) => {
      if (item.id === trigger || gone.has(item.id) || seen.has(item.id))
        return false;
      seen.add(item.id);
      return true;
    });
    buffer.entries = buffer.entries.filter((item) => !gone.has(item.id));
    const anchor = buffer.anchor;
    const index = anchor
      ? visible.findIndex((item) => item.id === anchor.id)
      : -1;
    const latest = anchor
      ? index >= 0
        ? visible.slice(index + 1)
        : visible.filter((item) => item.at > anchor.at)
      : visible.slice(-50);
    const existing = new Set(buffer.entries.map((item) => item.id));
    for (const item of latest) {
      if (!existing.has(item.id)) {
        buffer.entries.push(item);
        existing.add(item.id);
      }
    }
    const last = latest.at(-1);
    if (last) buffer.anchor = { id: last.id, at: last.at };
    if (
      buffer.entries.reduce((sum, item) => sum + estimate(item), 0) >
      this.budget
    ) {
      const keep: ContextMessage[] = [];
      let size = 0;
      let split = buffer.entries.length;
      while (split > 0) {
        const item = buffer.entries[split - 1];
        const cost = estimate(item);
        if (size + cost > this.budget * 0.6) break;
        keep.push(item);
        size += cost;
        split--;
      }
      // Extractive compaction, no extra LLM request. Keep message identity so
      // recalls can remove excerpts; full text remains in the original index.
      const excerpts: ContextMessage[] = [];
      let used = 0;
      for (let i = split - 1; i >= 0; i--) {
        const item = buffer.entries[i];
        const body = Array.from(item.body).slice(0, 48).join('');
        const excerpt: ContextMessage = {
          ...item,
          body: body === item.body ? body : body + '…',
          excerpt: true,
        };
        const cost = estimate(excerpt);
        if (used + cost > this.budget * 0.2) break;
        excerpts.push(excerpt);
        used += cost;
      }
      buffer.entries = [...excerpts.reverse(), ...keep.reverse()];
    }
    return buffer;
  }
}
