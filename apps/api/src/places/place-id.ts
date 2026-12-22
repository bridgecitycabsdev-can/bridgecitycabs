/** Google place IDs are opaque. Reject anything that is not a path segment. */
export const PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{10,300}$/;

/** OpenStreetMap object chosen from a Nominatim search: osm_N_123, osm_W_123, osm_R_123. */
export const OSM_PLACE_ID_PATTERN = /^osm_[NWR]_\d{1,20}$/;

/**
 * Places API (New) session tokens are URL-safe strings of at most 36 characters.
 * A version 4 UUID is the recommended shape.
 */
export const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,36}$/;

export function isPlaceId(value: string): boolean {
  return PLACE_ID_PATTERN.test(value) || OSM_PLACE_ID_PATTERN.test(value);
}
