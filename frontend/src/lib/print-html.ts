/**
 * Prints a whole HTML document through a hidden frame, so the page itself is not printed: the browser's print dialog
 * then saves it as PDF ("Lưu dưới dạng PDF" / "Microsoft Print to PDF"). Resolves once the dialog is closed.
 */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) {
      frame.remove();
      reject(new Error('Trình duyệt không mở được bản in.'));
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.setTimeout(() => frame.remove(), 500);
      resolve();
    };
    win.addEventListener('afterprint', finish, { once: true });
    // Let the frame lay the document out (fonts, tables) before the dialog opens.
    window.setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch (error) {
        frame.remove();
        reject(error);
        return;
      }
      // Some browsers never tell a frame the dialog closed: clean up anyway.
      window.setTimeout(finish, 60_000);
    }, 150);
  });
}
