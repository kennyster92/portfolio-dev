import { base, en, Faker } from "@faker-js/faker";

/** A faker with its own fixed seed, so each project's data is reproducible. */
export function seededFaker(name: string) {
  const faker = new Faker({ locale: [en, base] });
  let seed = 2166136261;
  for (const ch of name) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  faker.seed(seed);
  return faker;
}

/** Picks a value by weight: `weighted(f, { low: 3, high: 1 })`. */
export function weighted<T extends string>(faker: Faker, weights: Record<T, number>): T {
  return faker.helpers.weightedArrayElement(
    (Object.entries(weights) as [T, number][]).map(([value, weight]) => ({ value, weight })),
  );
}

/** Unique address on the reserved example.com domain. */
export function email(first: string, last: string, n: number) {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  return `${clean(first)}.${clean(last)}${n}@example.com`;
}

/** Address from the ranges reserved for documentation (RFC 5737). */
export function ip(faker: Faker) {
  const net = faker.helpers.arrayElement(["192.0.2", "198.51.100", "203.0.113"]);
  return `${net}.${faker.number.int({ min: 1, max: 254 })}`;
}

export function round(value: number, digits = 2) {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
