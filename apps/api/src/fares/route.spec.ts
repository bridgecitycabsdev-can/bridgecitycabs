import { describe, expect, it } from 'vitest';
import { readDrivingRoute } from './fares.service.js';

const line = {
  distance: 2317.8,
  duration: 297,
  geometry: {
    coordinates: [
      [-112.8401, 49.6995],
      [-112.83, 49.696],
      [-112.8186, 49.6935],
    ],
  },
};

describe('readDrivingRoute', () => {
  it('turns an OSRM line into map coordinates', () => {
    expect(
      readDrivingRoute({
        code: 'Ok',
        routes: [line],
        waypoints: [{ distance: 3.2 }, { distance: 18.5 }],
      }),
    ).toEqual({
      coordinates: [
        { lat: 49.6995, lng: -112.8401 },
        { lat: 49.696, lng: -112.83 },
        { lat: 49.6935, lng: -112.8186 },
      ],
      distanceM: 2318,
      durationS: 297,
    });
  });

  it('rejects stops that OSRM had to snap to a far-away road', () => {
    expect(
      readDrivingRoute({
        code: 'Ok',
        routes: [line],
        waypoints: [{ distance: 3.2 }, { distance: 2_150_000 }],
      }),
    ).toBeNull();
  });
});
