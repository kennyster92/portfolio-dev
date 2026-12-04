import { email, weighted } from "../../lib/random.ts";
import type { SeedContext } from "../types.ts";

// Base salary per department; seniority and noise are added on top.
const DEPARTMENTS: Record<string, number> = {
  Engineering: 105_000,
  Product: 98_000,
  Design: 88_000,
  Data: 100_000,
  Marketing: 76_000,
  Sales: 72_000,
  "Customer Success": 64_000,
  Finance: 84_000,
  "People & Culture": 70_000,
  Legal: 110_000,
  Operations: 68_000,
};

export async function seed({ faker, insert, rows, now }: SeedContext) {
  const departments = Object.keys(DEPARTMENTS);
  // A limited pool, so the country and city filters have several people per option.
  const places = faker.helpers
    .uniqueArray(faker.location.country, 40)
    .map((country) => ({ country, cities: faker.helpers.uniqueArray(faker.location.city, 6) }));

  const employees = Array.from({ length: rows(5_000) }, (_, i) => {
    const first = faker.person.firstName();
    const last = faker.person.lastName();
    const department = faker.helpers.arrayElement(departments);
    const place = faker.helpers.arrayElement(places);
    const start = faker.date.past({ years: 12, refDate: now });
    const years = (now.getTime() - start.getTime()) / (365 * 86_400_000);
    return {
      id: i + 1,
      first_name: first,
      last_name: last,
      email: email(first, last, i + 1),
      department,
      job_title: faker.person.jobTitle(),
      country: place.country,
      city: faker.helpers.arrayElement(place.cities),
      salary: Math.round((DEPARTMENTS[department] * (0.7 + years * 0.04 + faker.number.float({ max: 0.5 }))) / 500) * 500,
      start_date: start.toISOString().slice(0, 10),
      status: weighted(faker, { active: 86, on_leave: 6, terminated: 8 }),
      remote: faker.datatype.boolean(0.35),
      performance: Number(weighted(faker, { "1": 4, "2": 12, "3": 44, "4": 30, "5": 10 })),
    };
  });
  await insert("employees", employees);
}
