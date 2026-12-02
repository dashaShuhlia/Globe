# Globe

A reusable three.js globe module: a dot-grid globe that unrolls into a flat map, with points, markers and a side panel driven by data (Webflow CMS markup or JSON). Built for Webflow, works on any site.

- Version: **0.5.1** (three.js 0.187.0 bundled, WebGL2, poster fallback without it)
- Size: `dist/globe.iife.min.js` ≈ 152 KB gzip

## Files

| Path | What |
| --- | --- |
| `dist/globe.iife.min.js` | Browser build with three.js inside, exposes `window.Globe` |
| `dist/globe.esm.js` | ES module, `three` stays external |
| `assets/land-mask-1024.png` | Land mask, equirectangular 2:1 |
| `assets/countries-1024.png`, `assets/country-codes.json` | Country index map + ISO codes for country highlight |
| `src/` | Source |
| `examples/stand/` | Demo page with controls |

Data files in `assets/` are source copies. On a site, host them next to the page's own assets (for Webflow: Webflow Assets) and pass their URLs in the config. They are loaded with `crossOrigin = 'anonymous'`, so the host must send CORS headers.

## Include

```html
<script src="https://cdn.jsdelivr.net/gh/dashaShuhlia/Globe@v0.5.1/dist/globe.iife.min.js"
        integrity="sha384-9tFf5hgWL4oPMTNMhmkP74Eo9mavEfR/S4Ti364sjzFDW9WA7WwmczFMrgFSAJjL"
        crossorigin="anonymous" defer></script>
```

jsDelivr is not reliable in mainland China. For such sites, put the same file on a CDN that works there: the SRI hash stays the same.

```js
const globe = Globe.create(document.querySelector('[data-globe]'), {
  landMask: 'https://…/land-mask-1024.png',
  countries: { map: 'https://…/countries-1024.png', codes: 'https://…/country-codes.json' },
  data: { source: '[data-globe-points]' }
});
```

API: `flyTo`, `setData`, `select`, `next`, `prev`, `setView('globe' | 'map')`, `setConfig`, `openPanel`, `closePanel`, `pause`, `resume`, `destroy`. Events: `ready`, `data`, `select`, `viewchange`, `panelchange`, `fallback`.

Text is never drawn in the canvas or written by the script: labels, panel content and buttons are DOM elements from the page, so translation tools keep working.

## Build

```sh
npm install
npm run build   # dist/
npm run size    # raw / gzip / brotli sizes
```

Demo: serve the repo root over HTTP (for example `npx serve .`) and open `/examples/stand/`.

## Data

Land mask and country map: [Natural Earth](https://www.naturalearthdata.com/) 1:50m, public domain.
