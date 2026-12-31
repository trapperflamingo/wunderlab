// Where a photo's picture goes. In a shared lab, full-size images go to file
// storage. That storage is common to the whole page, so private photos (and
// uploads by people who may not add files) stay inside the record, scaled
// down to fit.
import type { DocBody, HostAssets } from './host';

const INLINE_MAX = 190000; // a database record holds 256 KiB
const uploaded = new Map<string, string>(); // photo data URL -> asset id
const shrunk = new Map<string, string>(); // photo data URL -> smaller copy that fits a record

/** Uploaded files belong to the lab they were added in. */
export const forgetUploads = () => uploaded.clear();

async function shrink(src: string): Promise<string> {
  const known = shrunk.get(src);
  if (known) return known;
  const img = new Image();
  await new Promise((ok, no) => {
    img.onload = ok;
    img.onerror = () => no(new Error('bad image'));
    img.src = src;
  });
  let size = Math.min(1200, Math.max(img.width, img.height)),
    quality = 0.8,
    out = src;
  while (out.length > INLINE_MAX && size > 200) {
    const k = size / Math.max(img.width, img.height),
      c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * k));
    c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL('image/jpeg', quality);
    size = Math.round(size * 0.85);
    quality = Math.max(0.6, quality - 0.05);
  }
  shrunk.set(src, out);
  return out;
}
/** Makes a photo record fit: its picture goes to `files` if given, else is scaled down. */
export async function offload(body: DocBody, files: HostAssets | null): Promise<void> {
  if (typeof body.data_url !== 'string') return;
  if (body.data_url.indexOf('/_blob/') === 0) {
    body.asset_id = body.data_url.slice(7);
    delete body.data_url;
    return;
  }
  if (body.data_url.indexOf('data:image/') !== 0) return;
  if (files) {
    let id = uploaded.get(body.data_url);
    if (!id) {
      const blob = await (await fetch(body.data_url)).blob();
      id = (await files.upload(blob)).id;
      uploaded.set(body.data_url, id);
    }
    body.asset_id = id;
    delete body.data_url;
  } else if (body.data_url.length > INLINE_MAX) {
    body.data_url = await shrink(body.data_url);
  }
}
