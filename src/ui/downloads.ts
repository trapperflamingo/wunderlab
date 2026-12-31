// Saving a file from the page.
// Hosted as an artifact, page-started downloads are blocked, so saves go
// through the host's downloads capability. Opened as a plain file, the
// ordinary browser download is used.
/** The host's file-saving feature, as this app uses it. */
export interface HostDownloads {
  save(file: { filename: string; data: BlobPart | Uint8Array }): Promise<unknown>;
}
export const hostDownloads: Promise<HostDownloads | null> | null =
  window.claude && window.claude.use
    ? window.claude.use('downloads').then(
        (d) => (d as HostDownloads) || null,
        () => null,
      )
    : null;
export const downloadJson = (fileName: string, json: BlobPart) => downloadText(fileName, json, 'application/json');
export async function downloadText(fileName: string, text: BlobPart, type: string) {
  if (hostDownloads) {
    const downloads = await hostDownloads;
    if (!downloads) throw new Error('saving files is not available in this view');
    await downloads.save({ filename: fileName, data: text });
    return;
  }
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
