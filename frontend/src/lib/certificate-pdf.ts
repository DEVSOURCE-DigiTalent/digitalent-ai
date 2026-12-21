/**
 * Saves a certificate sheet as a one-page A4 landscape PDF file (a real download, not the browser's print dialog).
 * The two libraries are loaded on the first click so the certificate pages stay light.
 */

const A4_LANDSCAPE_MM = { width: 297, height: 210 } as const;
/** 96 dpi width of A4 landscape: the sheet is laid out at this size whatever the screen, so phones get the same file. */
const SHEET_WIDTH_PX = 1056;
const RENDER_SCALE = 2;
const JPEG_QUALITY = 0.95;

/** `chung-nhan-<code>.pdf`, keeping only characters that are safe in a file name. */
export function certificatePdfFileName(code: string | undefined): string {
  const safe = (code ?? '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return safe ? `chung-nhan-${safe}.pdf` : 'chung-nhan.pdf';
}

/** Draws `element` and saves it as `fileName`. Rejects when the drawing fails; no file is created then. */
export async function downloadElementAsPdf(element: HTMLElement, fileName: string): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);

  const canvas = await html2canvas(element, {
    scale: RENDER_SCALE,
    useCORS: true,
    backgroundColor: '#ffffff',
    windowWidth: 1280,
    // Only the copy html2canvas draws is changed: the page keeps its responsive size.
    onclone: (_doc: Document, cloned: HTMLElement) => {
      cloned.style.width = `${SHEET_WIDTH_PX}px`;
      cloned.style.maxWidth = 'none';
      cloned.style.borderRadius = '0px';
      cloned.style.boxShadow = 'none';
    },
  });

  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  pdf.addImage(canvas.toDataURL('image/jpeg', JPEG_QUALITY), 'JPEG', 0, 0, A4_LANDSCAPE_MM.width, A4_LANDSCAPE_MM.height);
  pdf.save(fileName);
}
