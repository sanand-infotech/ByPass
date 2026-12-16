export type LatLon = {
  lat: number
  lon: number
}

export type OlaAddressComponent = {
  longName: string
  shortName: string
  types: string[]
}

export type OlaGeocodeResult = {
  placeId: string
  formattedAddress: string
  name: string
  lat: number
  lon: number
  street: string
  city: string
  county: string
  state: string
  zipcode: string
  country: string
  /** The street wasn't found: the point is its town, and `street` is what was typed. */
  approximate?: boolean
}

export type OlaAutocompletePrediction = {
  placeId: string
  description: string
  mainText: string
  secondaryText: string
  lat: number | null
  lon: number | null
}

export type OlaDirectionsLeg = {
  distanceMeters: number
  durationSeconds: number
  startLocation: LatLon
  endLocation: LatLon
  startAddress?: string
  endAddress?: string
}

export type OlaDirectionsResult = {
  summary: string
  distanceMeters: number
  distanceMiles: number
  durationSeconds: number
  durationMinutes: number
  encodedPolyline: string
  points: LatLon[]
  legs: OlaDirectionsLeg[]
  bounds: {
    northeast: LatLon
    southwest: LatLon
  } | null
}

export type OlaDistanceMatrixCell = {
  originIndex: number
  destinationIndex: number
  distanceMeters: number
  distanceMiles: number
  durationSeconds: number
  status: string
}

export type OlaDistanceMatrixResult = {
  rows: OlaDistanceMatrixCell[][]
}
