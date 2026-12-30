/** Puts a text on the clipboard. A page without https has no clipboard to write to, but can still copy what is selected. */
export async function copyText(text: string, at: ShadowRoot): Promise<boolean> {
  if (typeof navigator.clipboard?.writeText === 'function') return navigator.clipboard.writeText(text).then(() => true, () => false);
  const active = at.activeElement;
  const field = document.createElement('textarea');
  field.className = 'unseen';
  field.readOnly = true;
  field.value = text;
  at.append(field);
  field.select();
  let isCopied = false;
  try { isCopied = document.execCommand('copy'); } catch { /* this browser cannot */ }
  field.remove();
  if (active instanceof HTMLElement) active.focus({ preventScroll: true });
  return isCopied;
}
