// Country index map: an equirectangular 2:1 greyscale PNG where each pixel's value is
// a country number (0 = none), plus the list of ISO 3166-1 alpha-2 codes (number - 1 -> code).
// Built from Natural Earth 1:50m admin-0 (public domain) by tools/country-map.py.
// Loaded only when config.countries is set, after the land mask, so it never delays the first frame.

// codes: array of ISO codes, or the URL of a JSON array.
export async function loadCountryMap(mapUrl, codes) {
  const [pixels, list] = await Promise.all([
    readIndexImage(mapUrl),
    Array.isArray(codes) ? codes : fetchJson(codes)
  ]);
  return { ...pixels, codes: list };
}

// Country number at (lat, lng), 0 = none.
export function countryAt(map, lat, lng) {
  const x = Math.min(map.width - 1, Math.floor(((lng + 180) / 360) * map.width));
  const y = Math.min(map.height - 1, Math.floor(((90 - lat) / 180) * map.height));
  return map.index[y * map.width + x];
}

function fetchJson(url) {
  return fetch(url, { mode: 'cors' }).then((r) => {
    if (!r.ok) throw new Error('country codes failed to load: ' + url);
    return r.json();
  });
}

function readIndexImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        // Values are ids, not colours: ask the browser not to colour-manage them.
        const src = window.createImageBitmap
          ? await createImageBitmap(img, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
          : img;
        const canvas = document.createElement('canvas');
        canvas.width = src.width;
        canvas.height = src.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(src, 0, 0);
        const rgba = ctx.getImageData(0, 0, src.width, src.height).data;
        const index = new Uint8Array(src.width * src.height);
        for (let i = 0; i < index.length; i++) index[i] = rgba[i * 4];
        if (src.close) src.close();
        resolve({ width: canvas.width, height: canvas.height, index });
      } catch (error) { reject(error); }
    };
    img.onerror = () => reject(new Error('country map failed to load (check URL and CORS): ' + url));
    img.src = url;
  });
}
