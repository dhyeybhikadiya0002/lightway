/**
 * The example network: real cities, approximate fibre route lengths.
 * Lengths are rough road distances, for illustration. They are not any operator's real routes.
 */

export interface City {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Relative traffic weight, roughly metro population in millions. */
  weight: number;
}

export interface Fibre {
  id: string;
  a: string;
  b: string;
  km: number;
}

export interface Network {
  cities: City[];
  fibres: Fibre[];
}

export const CITIES: City[] = [
  { id: "OTT", name: "Ottawa", lat: 45.42, lon: -75.7, weight: 1.5 },
  { id: "MTL", name: "Montréal", lat: 45.5, lon: -73.57, weight: 4.3 },
  { id: "QUE", name: "Québec City", lat: 46.81, lon: -71.21, weight: 0.8 },
  { id: "SHE", name: "Sherbrooke", lat: 45.4, lon: -71.89, weight: 0.2 },
  { id: "KGN", name: "Kingston", lat: 44.23, lon: -76.49, weight: 0.2 },
  { id: "TOR", name: "Toronto", lat: 43.65, lon: -79.38, weight: 6.2 },
  { id: "HAM", name: "Hamilton", lat: 43.26, lon: -79.87, weight: 0.8 },
  { id: "LON", name: "London", lat: 42.98, lon: -81.25, weight: 0.5 },
  { id: "WSR", name: "Windsor", lat: 42.31, lon: -83.04, weight: 0.4 },
  { id: "NBY", name: "North Bay", lat: 46.31, lon: -79.46, weight: 0.1 },
  { id: "SUD", name: "Sudbury", lat: 46.49, lon: -80.99, weight: 0.2 },
  { id: "BUF", name: "Buffalo", lat: 42.89, lon: -78.88, weight: 1.1 },
  { id: "SYR", name: "Syracuse", lat: 43.05, lon: -76.15, weight: 0.6 },
  { id: "ALB", name: "Albany", lat: 42.65, lon: -73.75, weight: 0.9 },
  { id: "BTV", name: "Burlington", lat: 44.48, lon: -73.21, weight: 0.2 },
  { id: "BOS", name: "Boston", lat: 42.36, lon: -71.06, weight: 4.9 },
  { id: "NYC", name: "New York", lat: 40.71, lon: -74.01, weight: 6 },
];

const F = (a: string, b: string, km: number): Fibre => ({ id: `${a}-${b}`, a, b, km });

export const FIBRES: Fibre[] = [
  F("OTT", "MTL", 200),
  F("OTT", "KGN", 175),
  F("OTT", "NBY", 360),
  F("MTL", "QUE", 255),
  F("MTL", "SHE", 150),
  F("QUE", "SHE", 240),
  F("MTL", "BTV", 160),
  F("MTL", "ALB", 360),
  F("KGN", "TOR", 265),
  F("KGN", "SYR", 150),
  F("TOR", "HAM", 70),
  F("HAM", "LON", 125),
  F("LON", "WSR", 190),
  F("TOR", "NBY", 345),
  F("NBY", "SUD", 130),
  F("SUD", "TOR", 390),
  F("HAM", "BUF", 100),
  F("BUF", "SYR", 240),
  F("SYR", "ALB", 235),
  F("ALB", "BTV", 250),
  F("ALB", "BOS", 275),
  F("ALB", "NYC", 245),
  F("BOS", "NYC", 350),
  F("SHE", "BOS", 380),
  F("LON", "BUF", 210),
  F("SYR", "NYC", 400),
];

export const NETWORK: Network = { cities: CITIES, fibres: FIBRES };

/** Light in fibre: about 4.9 µs per km. */
export const US_PER_KM = 4.9;
