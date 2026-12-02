// Easing curves by name. Config can also pass a function t -> t (0..1).
export const EASINGS = {
  linear: (t) => t,
  easeInOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  easeOutQuint: (t) => 1 - Math.pow(1 - t, 5)
};

export function resolveEasing(easing) {
  if (typeof easing === 'function') return easing;
  if (EASINGS[easing]) return EASINGS[easing];
  console.warn(`[globe] Unknown easing "${easing}", using easeInOutCubic.`);
  return EASINGS.easeInOutCubic;
}
