import { DEFAULT_DEPOT_CAP } from '../domain/depot';
export { DEFAULT_DEPOT_CAP } from '../domain/depot';
export type DepotCap = number | Readonly<Record<string, number>>;
export type InflowPerMinute = Readonly<Record<string, number>>;

interface RateAccumulator {
  numerator: bigint;
  denominator: bigint;
  remainder: bigint;
}

export interface Inflow extends RateAccumulator {
  item: string;
}

export function depotCapacity(cap: DepotCap, item: string) {
  if (typeof cap === 'number') return cap;
  return Object.hasOwn(cap, item) ? cap[item]! : DEFAULT_DEPOT_CAP;
}

export function readDepotCap(cap: DepotCap = DEFAULT_DEPOT_CAP): DepotCap {
  const quantities = typeof cap === 'number' ? [cap] : Object.values(cap);
  if (quantities.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new RangeError('Depot capacity must be a nonnegative whole number.');
  }
  return typeof cap === 'number' ? cap : { ...cap };
}

export function createInflows(
  rates: InflowPerMinute,
  ticksPerMinute: number,
): Inflow[] {
  const inflows: Inflow[] = [];
  for (const item of Object.keys(rates).sort()) {
    const rate = rates[item]!;
    if (!Number.isFinite(rate) || rate < 0 || rate > Number.MAX_SAFE_INTEGER) {
      throw new RangeError('Inflow per minute is out of range.');
    }
    if (!rate) continue;
    inflows.push({ item, ...createRateAccumulator(rate, ticksPerMinute) });
  }
  return inflows;
}

export function createRateAccumulator(
  rate: number,
  ticksPerMinute: number,
): RateAccumulator {
  // Use the exact decimal spelling of the supplied number, including scientific notation.
  const [decimal, exponent = '0'] = String(rate).split('e');
  const [integer, fraction = ''] = decimal!.split('.');
  const places = fraction.length - Number(exponent);
  const units = BigInt(integer! + fraction);
  return {
    numerator: places < 0 ? units * 10n ** BigInt(-places) : units,
    denominator: BigInt(ticksPerMinute) * 10n ** BigInt(Math.max(places, 0)),
    remainder: 0n,
  };
}

export function accrueRate(rate: RateAccumulator) {
  rate.remainder += rate.numerator;
  if (rate.remainder < rate.denominator) return 0;
  const quantity = Number(rate.remainder / rate.denominator);
  rate.remainder %= rate.denominator;
  return quantity;
}
