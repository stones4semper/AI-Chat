/** Code blocks are copied verbatim, including comments, indentation and blank lines. */
export function codeBlockText(children: unknown) {
  // Markdown renderer adds exactly one terminal newline to fenced and indented code.
  return String(children).replace(/\n$/, '');
}
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* fallback for non-secure deployments */ }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  Object.assign(textarea.style, { position:'fixed', left:'-10000px', top:'0' });
  document.body.appendChild(textarea);
  textarea.select();
  try { if (!document.execCommand('copy')) throw new Error('Clipboard access unavailable'); }
  finally { textarea.remove(); }
}
