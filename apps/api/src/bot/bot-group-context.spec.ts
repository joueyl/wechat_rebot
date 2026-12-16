import { GroupContext, type GroupContextSnapshot } from './bot-group-context';

const now = Date.now();
const msg = (i: number, body = '群消息 ' + i) => ({
  id: String(i),
  at: now + i,
  sender: 'wxid_private',
  body,
});
describe('budgeted group context', () => {
  it('compacts older messages in a batch, then retains the new prefix on append', () => {
    const context = new GroupContext(4000);
    const data = Array.from({ length: 14 }, (_, i) =>
      msg(i, '旧消息内容'.repeat(25)),
    );
    const first = context.merge(undefined, data, [], '14');
    expect(first.entries.some((item) => item.excerpt)).toBe(true);
    expect(first.entries.at(-1)).toEqual(data.at(-1));
    expect(first.entries.length).toBeLessThan(data.length);
    const next = context.merge(first, [...data, msg(14)], [], '15');
    expect(next.entries.slice(0, -1)).toEqual(first.entries);
    expect(next.entries.some((item) => item.id === '0')).toBe(false);
    expect(first.anchor).toEqual({ id: '13', at: now + 13 });
  });
  it('deduplicates overlapping fetches, removes recalled rows and does not save the current trigger', () => {
    const context = new GroupContext();
    const first = context.merge(undefined, [msg(1), msg(2)], [], '3');
    const second = context.merge(
      first,
      [msg(2), msg(2), msg(3), msg(4)],
      ['1'],
      '4',
    );
    expect(second.entries.map((row) => row.id)).toEqual(['2', '3']);
  });
  it('restarts the history when old messages have aged out', () => {
    const previous: GroupContextSnapshot = {
      anchor: { id: '1', at: now },
      entries: [msg(1)],
    };
    const next = new GroupContext().merge(
      previous,
      [],
      [],
      '2',
      now + 31 * 86400000,
    );
    expect(next.entries).toHaveLength(0);
  });
});
