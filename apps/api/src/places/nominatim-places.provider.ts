import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ApiCode } from '../common/api-code.js';
import { ApiException } from '../common/api-exception.js';
import { OSM_PLACE_ID_PATTERN } from './place-id.js';
import type {
  PlaceBias,
  PlaceDetails,
  PlaceSuggestion,
  PlacesProvider,
  ReverseGeocode,
} from './places.provider.js';

const SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const LOOKUP_URL = 'https://nominatim.openstreetmap.org/lookup';
const REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';
const USER_AGENT = 'BridgeCabs dispatch place search';
const TIMEOUT_MS = 8_000;
const MIN_GAP_MS = 1_100;

type NominatimRow = {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  display_name?: string;
  name?: string;
};

/**
 * OpenStreetMap place search. Nominatim asks for one request at a time and a
 * named User-Agent. Results are biased toward the branch when it has a centre.
 */
@Injectable()
export class NominatimPlacesProvider implements PlacesProvider {
  private readonly logger = new Logger(NominatimPlacesProvider.name);
  private lastRequestAt = 0;
  private tail: Promise<void> = Promise.resolve();

  async autocomplete(input: {
    q: string;
    session: string;
    bias?: PlaceBias;
  }): Promise<PlaceSuggestion[]> {
    const url = new URL(SEARCH_URL);
    url.searchParams.set('q', input.q);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '6');
    url.searchParams.set('countrycodes', 'ca');
    if (input.bias) {
      const box = viewBox(input.bias);
      url.searchParams.set('viewbox', box);
      url.searchParams.set('bounded', '1');
    }
    const payload = await this.send(url);
    if (!Array.isArray(payload)) return [];
    return payload.flatMap((row) => {
      const suggestion = toSuggestion(row as NominatimRow);
      return suggestion ? [suggestion] : [];
    });
  }

  async details(input: { placeId: string; session: string }): Promise<PlaceDetails> {
    const osmId = osmLookupId(input.placeId);
    if (!osmId) {
      throw new ApiException(
        HttpStatus.BAD_REQUEST,
        ApiCode.VALIDATION,
        'Validation failed',
        { placeId: 'placeId is invalid' },
      );
    }
    const url = new URL(LOOKUP_URL);
    url.searchParams.set('osm_ids', osmId);
    url.searchParams.set('format', 'jsonv2');
    const payload = await this.send(url);
    const row = Array.isArray(payload) ? (payload[0] as NominatimRow | undefined) : undefined;
    const details = row ? toDetails(row) : null;
    if (!details) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ApiCode.PLACE_NOT_FOUND,
        'Place not found',
      );
    }
    return details;
  }

  async reverse(input: { lat: number; lng: number }): Promise<ReverseGeocode> {
    const url = new URL(REVERSE_URL);
    url.searchParams.set('lat', String(input.lat));
    url.searchParams.set('lon', String(input.lng));
    url.searchParams.set('format', 'jsonv2');
    const payload = await this.send(url);
    const address =
      payload && typeof payload === 'object' && 'display_name' in payload
        ? String((payload as { display_name?: unknown }).display_name ?? '')
        : '';
    if (!address) {
      throw new ApiException(
        HttpStatus.NOT_FOUND,
        ApiCode.PLACE_NOT_FOUND,
        'Place not found',
      );
    }
    return { address };
  }

  private send(url: URL): Promise<unknown> {
    const run = this.tail.then(() => this.fetchPaced(url));
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async fetchPaced(url: URL): Promise<unknown> {
    const wait = Math.max(0, MIN_GAP_MS - (Date.now() - this.lastRequestAt));
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    this.lastRequestAt = Date.now();
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      this.logger.warn(`Nominatim request failed: ${name}`);
      throw new ApiException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ApiCode.PLACES_UNAVAILABLE,
        'Address search is unavailable',
      );
    }
    if (!response.ok) {
      this.logger.warn(`Nominatim request failed: HTTP ${response.status}`);
      throw new ApiException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ApiCode.PLACES_UNAVAILABLE,
        'Address search is unavailable',
      );
    }
    try {
      return await response.json();
    } catch {
      throw new ApiException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ApiCode.PLACES_UNAVAILABLE,
        'Address search is unavailable',
      );
    }
  }
}

export function toSuggestion(row: NominatimRow): PlaceSuggestion | null {
  const placeId = placeIdFrom(row);
  const display = row.display_name?.trim() ?? '';
  if (!placeId || !display) return null;
  const name = row.name?.trim();
  const comma = display.indexOf(',');
  const primary = name || (comma === -1 ? display : display.slice(0, comma));
  const secondary = name
    ? display.replace(name, '').replace(/^,\s*/, '')
    : comma === -1
      ? ''
      : display.slice(comma + 1).trim();
  return { placeId, primaryText: primary, secondaryText: secondary };
}

export function toDetails(row: NominatimRow): PlaceDetails | null {
  const placeId = placeIdFrom(row);
  const lat = Number(row.lat);
  const lng = Number(row.lon);
  const address = row.display_name?.trim() ?? '';
  if (!placeId || !address || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { placeId, address, lat, lng };
}

function placeIdFrom(row: NominatimRow): string | null {
  const kind = osmKind(row.osm_type);
  if (!kind || row.osm_id == null) return null;
  const placeId = `osm_${kind}_${row.osm_id}`;
  return OSM_PLACE_ID_PATTERN.test(placeId) ? placeId : null;
}

function osmKind(type: string | undefined): 'N' | 'W' | 'R' | null {
  if (type === 'node') return 'N';
  if (type === 'way') return 'W';
  if (type === 'relation') return 'R';
  return null;
}

function osmLookupId(placeId: string): string | null {
  if (!OSM_PLACE_ID_PATTERN.test(placeId)) return null;
  const [, kind, id] = placeId.split('_');
  return `${kind}${id}`;
}

function viewBox(bias: PlaceBias) {
  const latPad = 2;
  const lngPad = 2.5;
  const left = bias.lng - lngPad;
  const right = bias.lng + lngPad;
  const top = bias.lat + latPad;
  const bottom = bias.lat - latPad;
  return `${left},${top},${right},${bottom}`;
}
