import { email, round, weighted } from "../../lib/random.ts";
import type { Row } from "../../db.ts";
import type { SeedContext } from "../types.ts";

export async function seed({ faker, insert, rows, now }: SeedContext) {
  const customers = Array.from({ length: rows(1_000) }, (_, i) => {
    const first = faker.person.firstName();
    const last = faker.person.lastName();
    return {
      id: i + 1,
      name: `${first} ${last}`,
      email: email(first, last, i + 1),
      company: faker.company.name(),
      country: faker.location.country(),
      tier: weighted(faker, { free: 60, pro: 30, enterprise: 10 }),
      created_at: faker.date.past({ years: 4, refDate: now }),
    };
  });
  await insert("customers", customers);

  const products = Array.from({ length: rows(500) }, (_, i) => ({
    id: i + 1,
    name: faker.commerce.productName(),
    category: faker.commerce.department(),
    price: round(faker.number.float({ min: 4, max: 480 })),
  }));
  await insert("products", products);

  const orders: Row[] = [];
  const items: Row[] = [];
  for (let id = 1; id <= rows(10_000); id++) {
    const customer = faker.helpers.arrayElement(customers);
    let total = 0;
    for (const product of faker.helpers.arrayElements(products, { min: 1, max: 5 })) {
      const quantity = faker.number.int({ min: 1, max: 4 });
      total += quantity * product.price;
      items.push({ id: items.length + 1, order_id: id, product_id: product.id, quantity, unit_price: product.price });
    }
    orders.push({
      id,
      customer_id: customer.id,
      status: weighted(faker, { pending: 8, paid: 14, shipped: 12, delivered: 58, cancelled: 8 }),
      total: round(total),
      placed_at: faker.date.between({ from: customer.created_at, to: now }),
    });
  }
  await insert("orders", orders);
  await insert("order_items", items);
}
