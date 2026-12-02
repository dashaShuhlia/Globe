// Reads points from JSON: an array, or { points: [...] }, or a <script type="application/json">.
// Keys: id, lat, lng, country, highlight, order. Text is not taken from JSON:
// a DOM element with data-globe-label-for="<id>" (and data-globe-card-for) is linked by id.

export function readPointsFromJson(source) {
  let data = source;
  if (typeof source === 'string') {
    const script = document.querySelector(source);
    data = script ? JSON.parse(script.textContent) : null;
  } else if (source && source.nodeType === 1) {
    data = JSON.parse(source.textContent);
  }
  const list = Array.isArray(data) ? data : (data && data.points) || [];
  const raw = list.map((p) => {
    const id = p && p.id != null ? String(p.id) : '';
    const find = (attr) => (id ? document.querySelector(`[${attr}="${CSS.escape(id)}"]`) : null);
    return { ...p, el: null, label: find('data-globe-label-for'), card: find('data-globe-card-for'), link: null };
  });
  return { raw, found: !!data };
}
