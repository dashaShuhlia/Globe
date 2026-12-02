// Geographic helpers shared by globe, controls and (later) the morph.
const DEG = Math.PI / 180;

// Unit vector for lat/lng, matching three.js SphereGeometry UVs and an equirectangular texture.
export function latLngToVector(lat, lng, out) {
  const la = lat * DEG, lo = lng * DEG;
  return out.set(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
}

// North-up orientation that puts (lat, lng) at the centre of the view (facing +z).
export function viewQuaternion(lat, lng, out, tmpA, tmpB, axisX, axisY) {
  tmpA.setFromAxisAngle(axisY, -(lng + 90) * DEG);
  tmpB.setFromAxisAngle(axisX, lat * DEG);
  return out.multiplyQuaternions(tmpB, tmpA);
}
