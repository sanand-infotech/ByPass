import { createGeocodingHandler } from "../_shared/geocoding.ts";

Deno.serve(createGeocodingHandler());
