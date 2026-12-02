// Reads points from Webflow markup (a Collection List with custom attributes bound to CMS fields):
//
// <div data-globe-points>                         <- Collection List (or any wrapper)
//   <div data-globe-point                          <- Collection Item
//        data-id="{Slug}" data-lat="{Latitude}" data-lng="{Longitude}"
//        data-country="{Country code}" data-highlight="{Highlight country}"
//        data-order="{Sort order}">
//     <div data-globe-label>{Name}</div>           <- label text, DOM only
//     <div data-globe-card>{Card text} <a data-globe-link href="{Link}">…</a></div>
//   </div>
// </div>

const ITEM = '[data-globe-point]';

// root: an element or a CSS selector; defaults to the whole document.
export function readPointsFromDom(root) {
  const scope = typeof root === 'string' ? document.querySelector(root) : root || document;
  if (!scope) return { raw: [], found: false };
  const items = scope.matches && scope.matches(ITEM) ? [scope] : Array.from(scope.querySelectorAll(ITEM));
  const raw = items.map((el) => {
    const d = el.dataset;
    const link = el.querySelector('[data-globe-link]');
    return {
      id: d.id,
      lat: d.lat,
      lng: d.lng,
      country: d.country,
      highlight: d.highlight,
      order: d.order,
      el,
      label: el.querySelector('[data-globe-label]'),
      card: el.querySelector('[data-globe-card]'),
      link: link && link.getAttribute('href') ? link : null,
    };
  });
  return { raw, found: true };
}
