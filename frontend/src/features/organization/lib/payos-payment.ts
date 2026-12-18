/** Pure helpers of the payOS checkout step (no React). */

/** NAPAS BINs of the banks payOS most often collects into (VietQR). */
const BANK_BY_BIN: Record<string, string> = {
  '970422': 'MB Bank',
  '970436': 'Vietcombank',
  '970415': 'VietinBank',
  '970418': 'BIDV',
  '970407': 'Techcombank',
  '970405': 'Agribank',
  '970416': 'ACB',
  '970432': 'VPBank',
  '970423': 'TPBank',
  '970403': 'Sacombank',
  '970448': 'OCB',
  '970441': 'VIB',
  '970443': 'SHB',
  '970437': 'HDBank',
  '970426': 'MSB',
};

/** The bank of a VietQR BIN, the code itself for a bank not in the list, null without a BIN. */
export const bankName = (bin?: string | null) => (bin ? BANK_BY_BIN[bin] ?? `Ngân hàng (mã ${bin})` : null);

/** "mm:ss" (or "h:mm:ss") left until the link expires, or null once it has. */
export function timeLeft(expiresAt: string, now: number): string | null {
  const ms = new Date(expiresAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mmss = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${mmss}` : mmss;
}
