import { beforeEach, describe, expect, it, vi } from 'vitest';

const html2canvasMock = vi.fn();
const addImage = vi.fn();
const save = vi.fn();
const jsPdfCtor = vi.fn();

vi.mock('html2canvas-pro', () => ({ default: (...args: unknown[]) => html2canvasMock(...args) }));
vi.mock('jspdf', () => ({
  jsPDF: class {
    constructor(options: unknown) {
      jsPdfCtor(options);
    }
    addImage = addImage;
    save = save;
  },
}));

import { certificatePdfFileName, downloadElementAsPdf } from './certificate-pdf';

describe('certificatePdfFileName', () => {
  it('uses the certificate code', () => {
    expect(certificatePdfFileName('DT-2026-DEMOA2F1')).toBe('chung-nhan-DT-2026-DEMOA2F1.pdf');
  });

  it('replaces characters that are unsafe in a file name', () => {
    expect(certificatePdfFileName('DT/2026\\A:B C?*"<>|')).toBe('chung-nhan-DT-2026-A-B-C.pdf');
  });

  it('falls back to a plain name without a code', () => {
    expect(certificatePdfFileName(undefined)).toBe('chung-nhan.pdf');
    expect(certificatePdfFileName('  ')).toBe('chung-nhan.pdf');
    expect(certificatePdfFileName('///')).toBe('chung-nhan.pdf');
  });
});

describe('downloadElementAsPdf', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    html2canvasMock.mockResolvedValue({ toDataURL: vi.fn(() => 'data:image/jpeg;base64,AAA') });
  });

  it('renders the element at desktop width and saves one A4 landscape page', async () => {
    const element = document.createElement('div');

    await downloadElementAsPdf(element, 'chung-nhan-X.pdf');

    expect(html2canvasMock).toHaveBeenCalledTimes(1);
    const [target, options] = html2canvasMock.mock.calls[0] as [HTMLElement, Record<string, unknown>];
    expect(target).toBe(element);
    expect(options.windowWidth).toBeGreaterThanOrEqual(1024);
    expect(options.scale).toBeGreaterThanOrEqual(2);
    expect(jsPdfCtor).toHaveBeenCalledWith(expect.objectContaining({ orientation: 'landscape', unit: 'mm', format: 'a4' }));
    expect(addImage).toHaveBeenCalledTimes(1);
    expect(addImage).toHaveBeenCalledWith('data:image/jpeg;base64,AAA', 'JPEG', 0, 0, 297, 210);
    expect(save).toHaveBeenCalledWith('chung-nhan-X.pdf');
  });

  it('forces a fixed sheet size in the cloned document only', async () => {
    const element = document.createElement('div');
    await downloadElementAsPdf(element, 'a.pdf');
    const options = html2canvasMock.mock.calls[0][1] as { onclone: (doc: Document, el: HTMLElement) => void };

    const clone = document.createElement('div');
    clone.style.maxWidth = '880px';
    options.onclone(document, clone);

    expect(clone.style.width).toBe('1056px');
    expect(clone.style.maxWidth).toBe('none');
    expect(clone.style.borderRadius).toBe('0px');
    expect(element.style.width).toBe('');
  });

  it('does not create a file when rendering fails', async () => {
    html2canvasMock.mockRejectedValue(new Error('canvas failed'));

    await expect(downloadElementAsPdf(document.createElement('div'), 'a.pdf')).rejects.toThrow('canvas failed');
    expect(save).not.toHaveBeenCalled();
  });
});
