import { round } from "../../lib/random.ts";
import type { SeedContext } from "../types.ts";

// Category -> product types, with a typical price for each type.
const CATALOGUE: Record<string, Record<string, number>> = {
  Electronics: { Headphones: 120, Laptop: 1100, Monitor: 320, Keyboard: 90, Mouse: 45, Smartwatch: 240, Speaker: 150, Tablet: 480, Webcam: 70, Router: 110 },
  "Home & Kitchen": { Blender: 80, Kettle: 45, "Coffee Maker": 130, Toaster: 50, "Frying Pan": 40, "Knife Set": 95, "Air Fryer": 140, "Vacuum Cleaner": 260, Lamp: 60, "Storage Box": 20 },
  "Sports & Outdoors": { "Running Shoes": 110, "Yoga Mat": 35, Tent: 280, Backpack: 85, "Water Bottle": 22, Dumbbells: 70, "Bike Helmet": 65, "Sleeping Bag": 120, "Trekking Poles": 55, "Fitness Tracker": 99 },
  Clothing: { Jacket: 140, "T-Shirt": 25, Jeans: 70, Sweater: 65, Sneakers: 95, Scarf: 30, Dress: 85, Shorts: 35, Socks: 12, Beanie: 20 },
  Furniture: { "Office Chair": 290, Desk: 340, Bookshelf: 160, Sofa: 890, "Coffee Table": 180, "Bed Frame": 420, Wardrobe: 520, "Bar Stool": 90, Nightstand: 110, "Dining Table": 610 },
  "Toys & Games": { "Board Game": 40, Puzzle: 22, "Building Blocks": 55, "Remote Control Car": 60, "Plush Toy": 18, "Card Game": 15, Kite: 25, "Model Kit": 45, "Play Tent": 50, Scooter: 80 },
  "Garden & DIY": { "Cordless Drill": 130, "Garden Hose": 40, Lawnmower: 380, "Tool Set": 110, Wheelbarrow: 95, "Pruning Shears": 28, "Plant Pot": 16, "Work Gloves": 14, Ladder: 120, "Paint Roller": 12 },
  "Office Supplies": { Notebook: 9, "Fountain Pen": 48, "Desk Organiser": 26, Stapler: 15, Whiteboard: 75, "Paper Shredder": 105, Planner: 19, "Label Maker": 58, "Monitor Stand": 42, "Desk Mat": 24 },
};

const BRANDS = [
  "Alpenglow", "Kestrel", "Tessera", "Halcyon", "Quillon", "Verdant", "Ironbark", "Pixelforge", "Aerie", "Driftwood",
  "Emberly", "Fjordline", "Glintworks", "Juniper & Oak", "Larkspur", "Nimbus Nine", "Orchard Lane", "Riverstone",
  "Saffron Row", "Thistle & Pine", "Umbra Labs", "Volta Home", "Wren & Co", "Yarrow", "Zephyr Goods", "Basalt",
  "Cinder Peak", "Mosswood", "Northfold", "Peregrine",
];

const ADJECTIVES = ["Compact", "Premium", "Lightweight", "Ergonomic", "Classic", "Wireless", "Foldable", "Heavy-Duty", "Eco", "Smart", "Portable", "Essential", "Pro", "Slim", "Rugged", "Deluxe"];
const MATERIALS = ["Bamboo", "Steel", "Aluminium", "Leather", "Cotton", "Oak", "Carbon", "Ceramic", "Recycled", "Glass", "Wool", "Canvas"];
const COLORS = ["Black", "White", "Grey", "Navy", "Forest Green", "Burgundy", "Sand", "Teal", "Mustard", "Coral", "Charcoal", "Sky Blue"];
const OPENERS = ["A", "Our best-selling", "The redesigned", "A carefully made", "An everyday", "A long-lasting"];
const BENEFITS = [
  "Built to last, with a two-year warranty.",
  "Easy to clean and simple to store.",
  "Designed for small spaces and daily use.",
  "Ships in plastic-free packaging.",
  "Tested by independent reviewers for durability.",
  "Sets up in minutes, no tools required.",
  "A favourite among returning customers.",
  "Comfortable to use for hours at a time.",
  "Works straight out of the box.",
  "Replacement parts are available for ten years.",
];
const TAGS = ["bestseller", "new", "sale", "eco-friendly", "handmade", "limited-edition", "gift-idea", "free-shipping", "refurbished", "award-winning"];

export async function seed({ db, faker, insert, rows, now }: SeedContext) {
  const categories = Object.keys(CATALOGUE);
  // Each brand sells in two or three categories, so the facets depend on each other.
  const brands = BRANDS.map((name) => ({ name, categories: faker.helpers.arrayElements(categories, { min: 2, max: 3 }) }));

  const products = Array.from({ length: rows(20_000) }, (_, i) => {
    const brand = faker.helpers.arrayElement(brands);
    const category = faker.helpers.arrayElement(brand.categories);
    const [type, typicalPrice] = faker.helpers.arrayElement(Object.entries(CATALOGUE[category]));
    const adjective = faker.helpers.arrayElement(ADJECTIVES);
    const material = faker.helpers.maybe(() => faker.helpers.arrayElement(MATERIALS), { probability: 0.6 });
    const color = faker.helpers.arrayElement(COLORS);
    const model = `${faker.string.alpha({ length: 1, casing: "upper" })}${faker.number.int({ min: 10, max: 990 })}`;
    const reviews = Math.round(faker.number.float({ max: 1 }) ** 3 * 4_000);
    return {
      id: i + 1,
      sku: `${type.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-${String(i + 1).padStart(6, "0")}`,
      title: [brand.name, adjective, material, type, model].filter(Boolean).join(" "),
      description: [
        `${faker.helpers.arrayElement(OPENERS)} ${adjective.toLowerCase()} ${type.toLowerCase()} by ${brand.name} in ${color.toLowerCase()}${material ? `, made with ${material.toLowerCase()}` : ""}.`,
        ...faker.helpers.arrayElements(BENEFITS, 2),
      ].join(" "),
      brand: brand.name,
      category,
      product_type: type,
      color,
      tags: faker.helpers.arrayElements(TAGS, { min: 0, max: 3 }),
      price: round(typicalPrice * faker.number.float({ min: 0.6, max: 1.7 })) - 0.01,
      rating: reviews === 0 ? 0 : round(Math.min(5, Math.max(1, faker.number.float({ min: 2.6, max: 5.4 }))), 1),
      review_count: reviews,
      stock: faker.datatype.boolean(0.12) ? 0 : faker.number.int({ min: 1, max: 400 }),
      created_at: faker.date.past({ years: 3, refDate: now }),
    };
  });
  await insert("products", products);

  await db.query(`
    CREATE INDEX products_search ON search_catalogue.products USING gin (search);
    CREATE INDEX products_title_trgm ON search_catalogue.products USING gin (title gin_trgm_ops);
    CREATE INDEX products_category ON search_catalogue.products (category);
    CREATE INDEX products_brand ON search_catalogue.products (brand);
    CREATE INDEX products_price ON search_catalogue.products (price)`);
}
