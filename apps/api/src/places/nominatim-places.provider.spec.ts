import { describe, expect, it } from 'vitest';
import { toDetails, toSuggestion } from './nominatim-places.provider.js';

describe('nominatim place rows', () => {
  const row = {
    osm_type: 'way',
    osm_id: 44021,
    lat: '49.7008',
    lon: '-112.8186',
    name: 'Park Place Mall',
    display_name: 'Park Place Mall, Lethbridge, Alberta, Canada',
  };

  it('turns a search row into a list item', () => {
    expect(toSuggestion(row)).toEqual({
      placeId: 'osm_W_44021',
      primaryText: 'Park Place Mall',
      secondaryText: 'Lethbridge, Alberta, Canada',
    });
  });

  it('keeps the coordinates for the map pin', () => {
    expect(toDetails(row)).toEqual({
      placeId: 'osm_W_44021',
      address: 'Park Place Mall, Lethbridge, Alberta, Canada',
      lat: 49.7008,
      lng: -112.8186,
    });
  });
});
