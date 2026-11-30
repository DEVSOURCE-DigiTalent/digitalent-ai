/** One server-sent event: `event: name` + `data: …` lines, ended by a blank line. */
export interface ServerEvent {
  event: string;
  data: string;
}

/**
 * The complete events in `text` from position `from` (a response read while it streams in). `next` = where the
 * unfinished part starts, to read from on the next call.
 */
export function readServerEvents(text: string, from = 0): { events: ServerEvent[]; next: number } {
  const events: ServerEvent[] = [];
  let start = from;
  for (;;) {
    const lf = text.indexOf('\n\n', start);
    const crlf = text.indexOf('\r\n\r\n', start);
    const end = lf === -1 ? crlf : crlf === -1 ? lf : Math.min(lf, crlf);
    if (end === -1) break;
    const block = text.slice(start, end);
    start = end + (end === crlf ? 4 : 2);
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length) events.push({ event, data: data.join('\n') });
  }
  return { events, next: start };
}
