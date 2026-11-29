/**
 * Israeli Transverse Mercator (ITM, EPSG:2039) <-> WGS84 conversion.
 *
 * ITM is a Transverse Mercator projection on the GRS80 ellipsoid over the
 * Israel 1993 datum. Going to WGS84 needs two steps:
 *   1. the TM projection itself (grid <-> Israel 1993 geographic), and
 *   2. a datum shift Israel 1993 -> WGS84.
 *
 * Projection parameters and the 7-parameter Helmert shift are taken from the
 * EPSG:2039 definition (epsg.io/2039.proj4):
 *   +proj=tmerc +lat_0=31.7343936111111 +lon_0=35.2045169444444 +k=1.0000067
 *   +x_0=219529.584 +y_0=626907.39 +ellps=GRS80
 *   +towgs84=23.772,17.49,17.859,-0.3132,-1.85274,1.67299,-5.4262
 * (towgs84 uses the position-vector convention, rotations in arc-seconds,
 * scale in ppm.) Checked against PROJ (pyproj) to well under 1 m.
 */

const DEG = Math.PI / 180;
const ARCSEC = DEG / 3600;

// GRS80 (used by Israel 1993) and WGS84 ellipsoids
const GRS80 = { a: 6378137.0, f: 1 / 298.257222101 };
const WGS84 = { a: 6378137.0, f: 1 / 298.257223563 };

// ITM projection parameters (EPSG:2039)
const LAT0 = 31.7343936111111 * DEG;
const LON0 = 35.2045169444444 * DEG;
const K0 = 1.0000067;
const FE = 219529.584;
const FN = 626907.39;

// Israel 1993 -> WGS84, position-vector convention (EPSG:2039 towgs84)
const TX = 23.772;
const TY = 17.49;
const TZ = 17.859;
const RX = -0.3132 * ARCSEC;
const RY = -1.85274 * ARCSEC;
const RZ = 1.67299 * ARCSEC;
const S = -5.4262e-6;

const e2 = 2 * GRS80.f - GRS80.f * GRS80.f;
const ep2 = e2 / (1 - e2);

/** Meridian arc length from the equator to latitude phi (GRS80). */
function meridianArc(phi: number): number {
  const a = GRS80.a;
  return (
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) *
        Math.sin(2 * phi) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * phi))
  );
}

const M0 = meridianArc(LAT0);

/** Inverse TM: ITM grid -> Israel 1993 geographic (radians). */
function itmGridToGeo(easting: number, northing: number): { phi: number; lam: number } {
  const a = GRS80.a;
  const x = easting - FE;
  // The meridian arc at the origin latitude must be added back: northing is
  // measured from lat_0 (offset by FN), not from the equator.
  const M = M0 + (northing - FN) / K0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sin1 = Math.sin(phi1);
  const cos1 = Math.cos(phi1);
  const tan1 = Math.tan(phi1);
  const N1 = a / Math.sqrt(1 - e2 * sin1 * sin1);
  const T1 = tan1 * tan1;
  const C1 = ep2 * cos1 * cos1;
  const R1 = (a * (1 - e2)) / Math.pow(1 - e2 * sin1 * sin1, 1.5);
  const D = x / (N1 * K0);

  const phi =
    phi1 -
    ((N1 * tan1) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);

  const lam =
    LON0 +
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) /
      cos1;

  return { phi, lam };
}

/** Forward TM: Israel 1993 geographic (radians) -> ITM grid. */
function geoToItmGrid(phi: number, lam: number): { easting: number; northing: number } {
  const a = GRS80.a;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const tan = Math.tan(phi);
  const N = a / Math.sqrt(1 - e2 * sin * sin);
  const T = tan * tan;
  const C = ep2 * cos * cos;
  const A = cos * (lam - LON0);
  const M = meridianArc(phi);

  const easting =
    FE +
    K0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);

  const northing =
    FN +
    K0 *
      (M -
        M0 +
        N *
          tan *
          ((A * A) / 2 +
            ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
            ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));

  return { easting, northing };
}

type Ellipsoid = { a: number; f: number };

function geoToCartesian(phi: number, lam: number, h: number, ell: Ellipsoid): [number, number, number] {
  const es = 2 * ell.f - ell.f * ell.f;
  const N = ell.a / Math.sqrt(1 - es * Math.sin(phi) ** 2);
  return [
    (N + h) * Math.cos(phi) * Math.cos(lam),
    (N + h) * Math.cos(phi) * Math.sin(lam),
    (N * (1 - es) + h) * Math.sin(phi),
  ];
}

function cartesianToGeo(X: number, Y: number, Z: number, ell: Ellipsoid): { phi: number; lam: number } {
  const es = 2 * ell.f - ell.f * ell.f;
  const p = Math.sqrt(X * X + Y * Y);
  const lam = Math.atan2(Y, X);
  let phi = Math.atan2(Z, p * (1 - es));
  for (let i = 0; i < 10; i++) {
    const N = ell.a / Math.sqrt(1 - es * Math.sin(phi) ** 2);
    const h = p / Math.cos(phi) - N;
    const next = Math.atan2(Z, p * (1 - (es * N) / (N + h)));
    if (Math.abs(next - phi) < 1e-14) {
      phi = next;
      break;
    }
    phi = next;
  }
  return { phi, lam };
}

/** Position-vector Helmert; sign = +1 for Israel 1993 -> WGS84, -1 for the inverse (small-angle). */
function helmert(X: number, Y: number, Z: number, sign: 1 | -1): [number, number, number] {
  const s = 1 + sign * S;
  const rx = sign * RX;
  const ry = sign * RY;
  const rz = sign * RZ;
  return [
    sign * TX + s * (X - rz * Y + ry * Z),
    sign * TY + s * (rz * X + Y - rx * Z),
    sign * TZ + s * (-ry * X + rx * Y + Z),
  ];
}

/** Convert ITM (EPSG:2039) easting/northing to WGS84 latitude/longitude in degrees. */
export function itmToWgs84(easting: number, northing: number): { lat: number; lng: number } {
  const g = itmGridToGeo(easting, northing);
  const [X, Y, Z] = geoToCartesian(g.phi, g.lam, 0, GRS80);
  const [X2, Y2, Z2] = helmert(X, Y, Z, 1);
  const w = cartesianToGeo(X2, Y2, Z2, WGS84);
  return { lat: w.phi / DEG, lng: w.lam / DEG };
}

/** Convert WGS84 latitude/longitude in degrees to ITM (EPSG:2039) easting/northing. */
export function wgs84ToItm(lat: number, lng: number): { easting: number; northing: number } {
  const [X, Y, Z] = geoToCartesian(lat * DEG, lng * DEG, 0, WGS84);
  const [X2, Y2, Z2] = helmert(X, Y, Z, -1);
  const g = cartesianToGeo(X2, Y2, Z2, GRS80);
  return geoToItmGrid(g.phi, g.lam);
}
