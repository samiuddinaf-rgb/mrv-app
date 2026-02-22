// Core MRV calculations for EV vs baseline petrol.
// Includes ride distance utilities and Google Maps route distance lookup.

export type BaselineInput = {
  distanceKm: number;
  fuelConsumptionLPerKm: number; // liters burned per km for baseline vehicle
  fuelEmissionKgPerL?: number; // kg CO2e per liter; default mid-range of 2.31-2.68
};

export type ProjectInput = {
  distanceKm: number;
  electricityConsumptionKwhPerKm: number; // EV consumption
  gridEmissionKgPerKwh?: number; // Pakistan grid factor kg CO2e/kWh
  gridShare?: number; // 0..1 share of charging done from the grid (solar = 0)
};

export type EmissionBreakdown = {
  baselineKg: number;
  projectKg: number;
  netReductionKg: number;
  carbonCreditTons: number;
};

export type LatLng = {
  lat: number;
  lng: number;
};

const DEFAULT_FUEL_EMISSION_KG_PER_L = 2.495; // midpoint of 2.31-2.68 kg CO2e/L
const DEFAULT_GRID_EMISSION_KG_PER_KWH = 0.473378547; // Pakistan grid factor
const EARTH_RADIUS_KM = 6371;
const GOOGLE_MAX_WAYPOINTS = 23;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

export function calcBaselineEmissions({
  distanceKm,
  fuelConsumptionLPerKm,
  fuelEmissionKgPerL = DEFAULT_FUEL_EMISSION_KG_PER_L,
}: BaselineInput): number {
  if (fuelConsumptionLPerKm <= 0) return 0;
  return (distanceKm / fuelConsumptionLPerKm) * fuelEmissionKgPerL;
}

export function calcProjectEmissions({
  distanceKm,
  electricityConsumptionKwhPerKm,
  gridEmissionKgPerKwh = DEFAULT_GRID_EMISSION_KG_PER_KWH,
  gridShare = 1,
}: ProjectInput): number {
  const effectiveGridFactor = gridEmissionKgPerKwh * clamp01(gridShare);
  return distanceKm * electricityConsumptionKwhPerKm * effectiveGridFactor;
}

export function calcEmissionReduction(
  baseline: BaselineInput,
  project: ProjectInput,
): EmissionBreakdown {
  const baselineKg = calcBaselineEmissions(baseline);
  const projectKg = calcProjectEmissions(project);
  const netReductionKg = Math.max(baselineKg - projectKg, 0);
  const carbonCreditTons = netReductionKg / 1000;

  return { baselineKg, projectKg, netReductionKg, carbonCreditTons };
}

export function calcProjectEmissionsHybrid(
  project: ProjectInput,
  gridShare: number,
): number {
  return calcProjectEmissions({ ...project, gridShare });
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

export function calcPointDistanceKm(from: LatLng, to: LatLng): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);

  const hav =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(hav));
}

export function calcPolylineDistanceKm(points: LatLng[]): number {
  if (points.length < 2) return 0;
  let distance = 0;
  for (let idx = 1; idx < points.length; idx += 1) {
    distance += calcPointDistanceKm(points[idx - 1], points[idx]);
  }
  return distance;
}

const sampleWaypoints = (points: LatLng[], maxWaypoints: number): LatLng[] => {
  if (points.length <= maxWaypoints + 2) {
    return points.slice(1, -1);
  }

  const interior = points.slice(1, -1);
  const step = Math.ceil(interior.length / maxWaypoints);
  const sampled: LatLng[] = [];

  for (let idx = 0; idx < interior.length; idx += step) {
    sampled.push(interior[idx]);
  }

  return sampled.slice(0, maxWaypoints);
};

type DirectionsResponse = {
  status: string;
  error_message?: string;
  routes?: {
    legs?: {
      distance?: { value?: number };
    }[];
  }[];
};

export async function getGoogleMapsRouteDistanceKm(
  points: LatLng[],
  apiKey: string,
): Promise<number | null> {
  if (!apiKey || points.length < 2) {
    return null;
  }

  const origin = points[0];
  const destination = points[points.length - 1];
  const waypoints = sampleWaypoints(points, GOOGLE_MAX_WAYPOINTS);

  const params = new URLSearchParams({
    origin: `${origin.lat},${origin.lng}`,
    destination: `${destination.lat},${destination.lng}`,
    key: apiKey,
  });

  if (waypoints.length > 0) {
    params.set(
      "waypoints",
      waypoints.map((point) => `${point.lat},${point.lng}`).join("|"),
    );
  }

  try {
    const response = await fetch(
      `https://maps.googleapis.com/maps/api/directions/json?${params.toString()}`,
    );
    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as DirectionsResponse;
    if (data.status !== "OK" || !data.routes?.[0]?.legs) {
      return null;
    }

    const meters = data.routes[0].legs.reduce((sum, leg) => {
      return sum + (leg.distance?.value ?? 0);
    }, 0);

    return meters / 1000;
  } catch {
    return null;
  }
}
