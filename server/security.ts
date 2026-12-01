import crypto from 'crypto';

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function generateOrderCode(): string {
  return `KX-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function generateTrackingToken(): string {
  return crypto.randomBytes(12).toString('hex');
}

export function generatePaymentReference(method: string): string {
  const prefix = method === 'upi' ? 'UPI' : method === 'card' ? 'CRD' : 'COD';
  const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `TXN-${prefix}-${suffix}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidIndianPhone(phone: string): boolean {
  const digits = phone.replace(/[\s\-+]/g, '');
  return /^(91)?[6-9]\d{9}$/.test(digits);
}

export function isValidPincode(pincode: string): boolean {
  return /^[1-9]\d{5}$/.test(pincode.trim());
}

export function isValidUpiId(upiId: string): boolean {
  return /^[a-zA-Z0-9.\-_]{2,64}@[a-zA-Z]{2,32}$/.test(upiId.trim());
}

export function isValidLuhnCard(cardNumber: string): boolean {
  const digits = cardNumber.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits[i], 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function isValidCardExpiry(expiry: string): boolean {
  const match = expiry.trim().match(/^(0[1-9]|1[0-2])\/(\d{2})$/);
  if (!match) return false;
  const month = parseInt(match[1], 10);
  const year = 2000 + parseInt(match[2], 10);
  const now = new Date();
  const expDate = new Date(year, month, 0, 23, 59, 59);
  return expDate >= now;
}

export function isValidCvv(cvv: string): boolean {
  return /^\d{3,4}$/.test(cvv.trim());
}

export interface RoutePoint {
  x: number;
  y: number;
}

/**
 * Computes a realistic orthogonal-plus-avenue delivery route on the 800x520
 * neighborhood vector map grid between kitchen and customer coordinates.
 */
export function buildStreetRoute(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): RoutePoint[] {
  const avenuesY = [110, 220, 330, 430];
  const streetsX = [120, 260, 410, 560, 690];

  const nearest = (val: number, list: number[]) =>
    list.reduce((prev, curr) =>
      Math.abs(curr - val) < Math.abs(prev - val) ? curr : prev
    );

  const midStreetX = nearest((startX + endX) / 2, streetsX);
  const startAveY = nearest(startY, avenuesY);
  const endAveY = nearest(endY, avenuesY);

  const raw: RoutePoint[] = [
    { x: startX, y: startY },
    { x: startX, y: startAveY },
    { x: midStreetX, y: startAveY },
    { x: midStreetX, y: endAveY },
    { x: endX, y: endAveY },
    { x: endX, y: endY },
  ];

  // Deduplicate consecutive identical points
  const deduped: RoutePoint[] = [];
  for (const pt of raw) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(prev.x - pt.x, prev.y - pt.y) > 4) {
      deduped.push({ x: Math.round(pt.x), y: Math.round(pt.y) });
    }
  }
  return deduped;
}

/**
 * Interpolates a coordinate and heading angle (degrees) along a polyline
 * given progress in [0, 1].
 */
export function interpolateRoute(
  points: RoutePoint[],
  progress: number
): { x: number; y: number; angle: number } {
  if (points.length === 0) return { x: 400, y: 260, angle: 0 };
  if (points.length === 1) return { x: points[0].x, y: points[0].y, angle: 0 };

  const clamped = Math.max(0, Math.min(1, progress));
  const segLengths: number[] = [];
  let totalLen = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLengths.push(len);
    totalLen += len;
  }

  if (totalLen === 0) return { x: points[0].x, y: points[0].y, angle: 0 };

  let targetDist = clamped * totalLen;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (targetDist <= len || i === segLengths.length - 1) {
      const ratio = len > 0 ? targetDist / len : 0;
      const p1 = points[i];
      const p2 = points[i + 1];
      const x = p1.x + (p2.x - p1.x) * ratio;
      const y = p1.y + (p2.y - p1.y) * ratio;
      const angle = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, angle: Math.round(angle) };
    }
    targetDist -= len;
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y, angle: 0 };
}

/**
 * Deterministically maps an Indian pincode + address string to a realistic
 * delivery destination on the 800x520 city map that isn't right on top of the kitchen.
 */
export function deriveDestinationCoords(
  address: string,
  pincode: string,
  kitchenX: number,
  kitchenY: number
): RoutePoint {
  const hash = crypto
    .createHash('sha256')
    .update(`${pincode.trim()}:${address.trim().toLowerCase()}`)
    .digest();

  const candidateZones: RoutePoint[] = [
    { x: 165, y: 145 },
    { x: 640, y: 150 },
    { x: 660, y: 390 },
    { x: 210, y: 405 },
    { x: 485, y: 165 },
    { x: 340, y: 410 },
    { x: 605, y: 275 },
    { x: 150, y: 280 },
  ];

  // Pick a zone at least 220px away from kitchen so the animated route is visually rich
  const startIdx = hash[0] % candidateZones.length;
  for (let i = 0; i < candidateZones.length; i++) {
    const pt = candidateZones[(startIdx + i) % candidateZones.length];
    if (Math.hypot(pt.x - kitchenX, pt.y - kitchenY) >= 220) {
      return pt;
    }
  }
  return candidateZones[startIdx];
}

export interface LatLng {
  lat: number;
  lng: number;
}

const BENGALURU_KITCHEN_COORDS: Record<string, LatLng> = {
  'saffron-and-clay': { lat: 12.9784, lng: 77.6408 }, // Indiranagar 100ft Rd
  'dakshin-tiffin-house': { lat: 12.9299, lng: 77.5838 }, // Jayanagar 4th Block
  'nizams-dum-biryani': { lat: 12.9352, lng: 77.6245 }, // Koramangala 5th Block
  'bombay-chaat-atelier': { lat: 12.9718, lng: 77.5993 }, // Lavelle Road
  'malabar-coast-kitchen': { lat: 12.9121, lng: 77.6446 }, // HSR Layout Sector 2
};

const BENGALURU_DELIVERY_ZONES: LatLng[] = [
  { lat: 12.9611, lng: 77.6387 }, // Domlur
  { lat: 12.9817, lng: 77.6212 }, // Ulsoor
  { lat: 12.9756, lng: 77.6066 }, // MG Road / Church Street
  { lat: 12.9569, lng: 77.5921 }, // Richmond Town
  { lat: 12.9279, lng: 77.6271 }, // Koramangala 4th Block
  { lat: 12.9166, lng: 77.6101 }, // BTM Layout 2nd Stage
  { lat: 12.9416, lng: 77.5655 }, // Basavanagudi
  { lat: 12.9916, lng: 77.5712 }, // Malleshwaram
  { lat: 12.9698, lng: 77.6512 }, // HAL 2nd Stage
  { lat: 12.9225, lng: 77.6476 }, // Agara / HSR North
];

export function getKitchenLatLng(
  slug: string,
  cityArea: string,
  mapX: number,
  mapY: number
): LatLng {
  if (slug && BENGALURU_KITCHEN_COORDS[slug]) {
    return BENGALURU_KITCHEN_COORDS[slug];
  }
  const lower = (cityArea || '').toLowerCase();
  if (lower.includes('indiranagar')) return BENGALURU_KITCHEN_COORDS['saffron-and-clay'];
  if (lower.includes('jayanagar')) return BENGALURU_KITCHEN_COORDS['dakshin-tiffin-house'];
  if (lower.includes('koramangala')) return BENGALURU_KITCHEN_COORDS['nizams-dum-biryani'];
  if (lower.includes('lavelle') || lower.includes('mg road')) {
    return BENGALURU_KITCHEN_COORDS['bombay-chaat-atelier'];
  }
  if (lower.includes('hsr')) return BENGALURU_KITCHEN_COORDS['malabar-coast-kitchen'];

  // Deterministic projection inside central Bengaluru for custom partner kitchens
  const lat = 12.995 - (Math.max(0, Math.min(520, mapY)) / 520) * 0.085;
  const lng = 77.56 + (Math.max(0, Math.min(800, mapX)) / 800) * 0.1;
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  };
}

function approxKm(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * 111;
  const dLng = (b.lng - a.lng) * 108;
  return Math.hypot(dLat, dLng);
}

/**
 * Deterministically maps an Indian pincode + address string to a real Bengaluru
 * delivery LatLng roughly 1.8km - 5km from the kitchen so Routes API renders a vivid route.
 */
export function deriveDestinationLatLng(
  address: string,
  pincode: string,
  kitchen: LatLng
): LatLng {
  const hash = crypto
    .createHash('sha256')
    .update(`geo:${pincode.trim()}:${address.trim().toLowerCase()}`)
    .digest();

  const startIdx = hash[0] % BENGALURU_DELIVERY_ZONES.length;
  for (let i = 0; i < BENGALURU_DELIVERY_ZONES.length; i++) {
    const candidate = BENGALURU_DELIVERY_ZONES[(startIdx + i) % BENGALURU_DELIVERY_ZONES.length];
    const dist = approxKm(kitchen, candidate);
    if (dist >= 1.6 && dist <= 5.5) {
      // Tiny deterministic street-level offset (+/- 0.002 deg)
      const jitterLat = ((hash[1] / 255) - 0.5) * 0.004;
      const jitterLng = ((hash[2] / 255) - 0.5) * 0.004;
      return {
        lat: Number((candidate.lat + jitterLat).toFixed(6)),
        lng: Number((candidate.lng + jitterLng).toFixed(6)),
      };
    }
  }
  const fallback = BENGALURU_DELIVERY_ZONES[startIdx];
  return { lat: fallback.lat, lng: fallback.lng };
}

export function buildGeoRoute(origin: LatLng, destination: LatLng): LatLng[] {
  const mid1: LatLng = {
    lat: Number((origin.lat + (destination.lat - origin.lat) * 0.35).toFixed(6)),
    lng: Number((origin.lng + (destination.lng - origin.lng) * 0.2).toFixed(6)),
  };
  const mid2: LatLng = {
    lat: Number((origin.lat + (destination.lat - origin.lat) * 0.7).toFixed(6)),
    lng: Number((origin.lng + (destination.lng - origin.lng) * 0.78).toFixed(6)),
  };
  return [origin, mid1, mid2, destination];
}

export function interpolateGeoRoute(
  points: LatLng[],
  progress: number
): { lat: number; lng: number; heading: number } {
  if (points.length === 0) return { lat: 12.9716, lng: 77.5946, heading: 0 };
  if (points.length === 1) return { lat: points[0].lat, lng: points[0].lng, heading: 0 };

  const clamped = Math.max(0, Math.min(1, progress));
  const segLengths: number[] = [];
  let totalLen = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].lat - points[i].lat, points[i + 1].lng - points[i].lng);
    segLengths.push(len);
    totalLen += len;
  }

  if (totalLen === 0) return { lat: points[0].lat, lng: points[0].lng, heading: 0 };

  let targetDist = clamped * totalLen;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (targetDist <= len || i === segLengths.length - 1) {
      const ratio = len > 0 ? targetDist / len : 0;
      const p1 = points[i];
      const p2 = points[i + 1];
      const lat = p1.lat + (p2.lat - p1.lat) * ratio;
      const lng = p1.lng + (p2.lng - p1.lng) * ratio;
      const heading =
        (Math.atan2(p2.lng - p1.lng, p2.lat - p1.lat) * 180) / Math.PI;
      return {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        heading: Math.round((heading + 360) % 360),
      };
    }
    targetDist -= len;
  }

  const last = points[points.length - 1];
  return { lat: last.lat, lng: last.lng, heading: 0 };
}
