import { describe, expect, it } from 'vitest';
import { readServerEvents } from '../server-events';

describe('reading server-sent events while they stream in', () => {
  it('returns only finished events and where to read on from', () => {
    const text = 'event: start\ndata: {"a":1}\n\nevent: lesson\ndata: {"b"';
    const first = readServerEvents(text);
    expect(first.events).toEqual([{ event: 'start', data: '{"a":1}' }]);

    const more = `${text}:2}\n\n`;
    const second = readServerEvents(more, first.next);
    expect(second.events).toEqual([{ event: 'lesson', data: '{"b":2}' }]);
    expect(second.next).toBe(more.length);
  });

  it('reads CRLF line ends and data spread over several lines', () => {
    const { events } = readServerEvents('event: note\r\ndata: line 1\r\ndata: line 2\r\n\r\ndata: plain\n\n');
    expect(events).toEqual([
      { event: 'note', data: 'line 1\nline 2' },
      { event: 'message', data: 'plain' },
    ]);
  });
});
