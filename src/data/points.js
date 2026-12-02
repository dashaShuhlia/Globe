// Point model shared by the DOM and JSON readers.
// A point: { id, lat, lng, country, highlight, order, el, label, card, link }.
// Text (label, card) is never stored as a string: only references to DOM elements,
// so translation tools keep working.

const ISO2 = /^[A-Z]{2}$/;

// Accepts '52.52', '52,52', ' -13.4 ' and numbers. Returns NaN when empty or invalid.
export function toNumber(value) {
  if (typeof value === 'number') return value;
  if (value == null) return NaN;
  const text = String(value).trim().replace(',', '.');
  return text === '' ? NaN : Number(text);
}

// Webflow binds a Switch as 'true' / 'false'; accept the usual spellings.
export function toBool(value) {
  if (typeof value === 'boolean') return value;
  if (value == null) return false;
  return /^(true|1|yes|on)$/i.test(String(value).trim());
}

const wrapLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;

// Validates one raw point. Returns { point } or { error }.
export function normalizePoint(raw, index) {
  const lat = toNumber(raw.lat);
  const lng = toNumber(raw.lng);
  const id = String(raw.id || '').trim() || `point-${index + 1}`;
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { error: `${id}: latitude "${raw.lat}" is not a number in -90..90` };
  if (!Number.isFinite(lng)) return { error: `${id}: longitude "${raw.lng}" is not a number` };

  const country = String(raw.country || '').trim().toUpperCase();
  if (country && !ISO2.test(country)) return { error: `${id}: country code "${raw.country}" must be two letters (ISO alpha-2)` };

  const order = toNumber(raw.order);

  return {
    point: {
      id,
      lat,
      lng: wrapLng(lng),
      country: country || null,
      highlight: toBool(raw.highlight) && !!country,
      order: Number.isFinite(order) ? order : null,
      el: raw.el || null,
      label: raw.label || null,
      card: raw.card || null,
      link: raw.link || null,
    },
  };
}

// Normalizes a list, drops invalid entries and duplicate ids. Returns { points, errors }.
export function normalizePoints(list) {
  const points = [];
  const errors = [];
  const seen = new Set();
  (list || []).forEach((raw, i) => {
    const { point, error } = normalizePoint(raw || {}, i);
    if (error) { errors.push(error); return; }
    if (seen.has(point.id)) { errors.push(`${point.id}: duplicate id, skipped`); return; }
    seen.add(point.id);
    points.push(point);
  });
  return { points, errors };
}

// Points of the fly-through: those with an order, ascending; ties keep list order.
export function tourOrder(points) {
  return points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.order !== null)
    .sort((a, b) => a.p.order - b.p.order || a.i - b.i)
    .map(({ p }) => p);
}
