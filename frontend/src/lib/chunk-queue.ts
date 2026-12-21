import { isAxiosError } from 'axios';

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Lỗi không nên thử lại (phiên đã đóng, đoạn không tồn tại, mẩu sai thứ tự…). 409 thì thử lại: lần gửi lại một mẩu chạy song
 * song với lần gửi đầu chưa trả lời có thể đụng khóa đồng thời; lần thử sau máy chủ nhận ra mẩu trùng và trả thành công.
 */
export function isFatal(error: unknown): boolean {
  if (!isAxiosError(error) || !error.response) return false;
  const status = error.response.status;
  return status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429;
}

/** Hàng đợi tải mẩu ghi hình của một đoạn: lần lượt, giữ thứ tự, thử lại với độ trễ tăng dần. */
export class ChunkQueue {
  private readonly items: { seq: number; blob: Blob }[] = [];
  private nextSeq = 0;
  private running = false;
  fatal: unknown = null;
  lastError: unknown = null;

  private readonly send: (seq: number, blob: Blob) => Promise<unknown>;
  private readonly onChange: () => void;

  constructor(send: (seq: number, blob: Blob) => Promise<unknown>, onChange: () => void) {
    this.send = send;
    this.onChange = onChange;
  }

  get pending() {
    return this.items.length;
  }

  /** Số mẩu đã nhận từ máy ghi. */
  get count() {
    return this.nextSeq;
  }

  push(blob: Blob) {
    if (blob.size === 0 || this.fatal) return;
    this.items.push({ seq: this.nextSeq++, blob });
    this.onChange();
    void this.pump();
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    let delay = 1000;
    while (this.items.length && !this.fatal) {
      const item = this.items[0]!;
      try {
        await this.send(item.seq, item.blob);
        this.items.shift();
        this.lastError = null;
        delay = 1000;
      } catch (error) {
        this.lastError = error;
        if (isFatal(error)) this.fatal = error;
        else {
          this.onChange();
          await sleep(delay);
          delay = Math.min(delay * 2, 10_000);
        }
      }
      this.onChange();
    }
    this.running = false;
  }

  /** Chờ tải hết (hoặc tới khi hết giờ / gặp lỗi không thử lại được). */
  async drain(timeoutMs: number): Promise<boolean> {
    const until = Date.now() + timeoutMs;
    while (this.items.length && !this.fatal && Date.now() < until) {
      void this.pump();
      await sleep(250);
    }
    return this.items.length === 0 && !this.fatal;
  }
}
