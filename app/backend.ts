// Core MRV calculations for EV vs baseline petrol
// Formulas follow the provided guidance and IPCC 2006 factors.

export type BaselineInput = {
  distanceKm: number;
  fuelConsumptionLPerKm: number; // liters burned per km for baseline vehicle
  fuelEmissionKgPerL?: number; // kg CO2e per liter; default mid-range of 2.31–2.68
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

const DEFAULT_FUEL_EMISSION_KG_PER_L = 2.495; // midpoint of 2.31–2.68 kg CO2e/L
const DEFAULT_GRID_EMISSION_KG_PER_KWH = 0.473378547; // Pakistan grid factor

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

// Convenience helper for hybrid charging share (e.g., 50% grid, 50% solar)
export function calcProjectEmissionsHybrid(
  project: ProjectInput,
  gridShare: number,
): number {
  return calcProjectEmissions({ ...project, gridShare });
}
