import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { googleServerKey } from '../common/google-server-key.js';
import { GooglePlacesProvider } from './google-places.provider.js';
import { NominatimPlacesProvider } from './nominatim-places.provider.js';
import { PLACES_PROVIDER, type PlacesProvider } from './places.provider.js';
import { PlacesController } from './places.controller.js';
import { PlacesService } from './places.service.js';

@Module({
  controllers: [PlacesController],
  providers: [
    PlacesService,
    GooglePlacesProvider,
    NominatimPlacesProvider,
    {
      provide: PLACES_PROVIDER,
      useFactory: (
        config: ConfigService,
        google: GooglePlacesProvider,
        nominatim: NominatimPlacesProvider,
      ): PlacesProvider =>
        googleServerKey(config, 'GOOGLE_PLACES_API_KEY') ? google : nominatim,
      inject: [ConfigService, GooglePlacesProvider, NominatimPlacesProvider],
    },
  ],
})
export class PlacesModule {}
