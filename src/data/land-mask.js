// Loads the equirectangular 2:1 land mask (CORS) and reduces it to one byte per pixel.
// The bitmap is kept so the dot grid can be rebuilt when the config changes.
export function loadLandMask(url, width) {
  return new Promise((resolve, reject) => {
    if (!url) { reject(new Error('landMask URL is not set')); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try { resolve(readMask(img, width)); } catch (error) { reject(error); }
    };
    img.onerror = () => reject(new Error('land mask failed to load (check URL and CORS): ' + url));
    img.src = url;
  });
}

function readMask(img, width) {
  const t0 = performance.now();
  const w = Math.max(64, Math.round(width));
  const h = w >> 1;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data; // throws on a tainted (non-CORS) image
  const land = new Uint8Array(w * h);
  for (let i = 0; i < land.length; i++) land[i] = rgba[i * 4] > 127 ? 1 : 0;
  return { width: w, height: h, land, readMs: performance.now() - t0 };
}

// 1 if (lat, lng) in degrees is land.
export function isLand(mask, lat, lng) {
  const x = Math.min(mask.width - 1, Math.floor(((lng + 180) / 360) * mask.width));
  const y = Math.min(mask.height - 1, Math.floor(((90 - lat) / 180) * mask.height));
  return mask.land[y * mask.width + x];
}
