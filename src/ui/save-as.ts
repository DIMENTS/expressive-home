/** The browser needs the address of a download until that has begun. */
const FREE_MS = 60_000;

/** Puts something in the downloads: a link to it that is clicked and taken away again. */
export function saveAs(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), FREE_MS);
}
