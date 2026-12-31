/* Client-Side Canvas Image Compression (Max 1400px + 360px Thumbnail) */
export function compressImageFile(file: Blob): Promise<{ data_url: string; thumbnail_url: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format'));
      img.onload = () => {
        const resize = (maxDim: number, quality: number | undefined) => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const g = c.getContext('2d');
          if (g) {
            // JPEG has no transparency: without this, see-through parts turn black.
            g.fillStyle = '#fff';
            g.fillRect(0, 0, w, h);
            g.drawImage(img, 0, 0, w, h);
          }
          return c.toDataURL('image/jpeg', quality);
        };
        resolve({
          data_url: resize(1400, 0.84),
          thumbnail_url: resize(360, 0.76),
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
