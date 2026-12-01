import { setOptions, importLibrary } from '@googlemaps/js-api-loader';

export const MAPS_ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

let optionsConfigured = false;
let libsPromise = null;

export function reportQuotaErrorIfApplicable(err) {
  const status = err?.status || err?.code || '';
  const text = `${status} ${err?.message || ''} ${String(err || '')}`;
  if (
    /429|RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|OverQuotaMapError|QuotaExceededError/i.test(text)
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

async function resolveGoogleMapsKey() {
  const envKey = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  if (typeof envKey === 'string' && envKey.trim() && envKey !== 'MY_GOOGLE_MAPS_API_KEY') {
    return envKey.trim();
  }
  try {
    const res = await fetch('/api/config/maps', { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.apiKey === 'string' && data.apiKey.trim()) {
        return data.apiKey.trim();
      }
    }
  } catch {
    // Fallback handled below
  }
  return '';
}

/**
 * Loads Google Maps JS API libraries using @googlemaps/js-api-loader functional API
 * (setOptions + importLibrary) with zero legacy APIs.
 */
export async function loadGoogleMapsLibraries() {
  if (libsPromise) return libsPromise;

  libsPromise = (async () => {
    const key = await resolveGoogleMapsKey();
    if (!key) {
      throw new Error('Google Maps API key is not available yet.');
    }

    if (!optionsConfigured) {
      setOptions({
        key,
        v: 'weekly',
        language: 'en',
        region: 'IN',
      });
      optionsConfigured = true;
    }

    try {
      const [mapsLib, markerLib, routesLib, coreLib] = await Promise.all([
        importLibrary('maps'),
        importLibrary('marker'),
        importLibrary('routes'),
        importLibrary('core'),
      ]);

      return {
        Map: mapsLib.Map,
        TrafficLayer: mapsLib.TrafficLayer,
        Polyline: mapsLib.Polyline,
        AdvancedMarkerElement: markerLib.AdvancedMarkerElement,
        Route: routesLib.Route,
        LatLngBounds: coreLib.LatLngBounds,
      };
    } catch (err) {
      libsPromise = null;
      reportQuotaErrorIfApplicable(err);
      throw err;
    }
  })();

  return libsPromise;
}
