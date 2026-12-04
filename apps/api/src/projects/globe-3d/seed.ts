import type { SeedContext } from "../types.ts";

/** Hotspots: centre in decimal degrees and scatter (standard deviation in degrees of latitude). */
const REGIONS = {
  alps: { name: "Swiss Alps", lat: 46.6, lng: 8.4, spread: 0.9 },
  centralEurope: { name: "Central Europe", lat: 49.5, lng: 11.5, spread: 3.5 },
  britain: { name: "British Isles", lat: 53.5, lng: -2.5, spread: 2.2 },
  iberia: { name: "Iberian Peninsula", lat: 40.0, lng: -4.0, spread: 2.5 },
  scandinavia: { name: "Scandinavia", lat: 62.0, lng: 15.0, spread: 3.5 },
  easternUs: { name: "Eastern United States", lat: 38.5, lng: -80.0, spread: 4.5 },
  california: { name: "California", lat: 36.8, lng: -120.0, spread: 2.2 },
  rockies: { name: "Rocky Mountains", lat: 44.5, lng: -110.5, spread: 3.0 },
  alaska: { name: "Alaska", lat: 63.5, lng: -150.0, spread: 3.0 },
  centralAmerica: { name: "Central America", lat: 10.0, lng: -84.0, spread: 1.5 },
  amazon: { name: "Amazon Basin", lat: -4.0, lng: -62.0, spread: 4.5 },
  andes: { name: "Andes", lat: -13.5, lng: -72.0, spread: 2.5 },
  patagonia: { name: "Patagonia", lat: -46.0, lng: -71.0, spread: 3.0 },
  westAfrica: { name: "West Africa", lat: 8.0, lng: -2.0, spread: 3.5 },
  eastAfrica: { name: "East African Savanna", lat: -2.5, lng: 35.5, spread: 2.5 },
  southernAfrica: { name: "Southern Africa", lat: -24.0, lng: 28.0, spread: 4.0 },
  madagascar: { name: "Madagascar", lat: -19.0, lng: 46.8, spread: 1.8 },
  india: { name: "Indian Subcontinent", lat: 20.0, lng: 78.5, spread: 4.5 },
  himalaya: { name: "Himalaya", lat: 28.5, lng: 85.0, spread: 1.6 },
  siberia: { name: "Siberian Taiga", lat: 58.0, lng: 100.0, spread: 6.0 },
  china: { name: "Central China", lat: 31.0, lng: 106.0, spread: 3.5 },
  japan: { name: "Japan", lat: 36.5, lng: 138.5, spread: 1.8 },
  borneo: { name: "Borneo", lat: 1.0, lng: 114.0, spread: 2.0 },
  easternAustralia: { name: "Eastern Australia", lat: -29.0, lng: 150.5, spread: 3.5 },
  outback: { name: "Australian Outback", lat: -24.5, lng: 133.0, spread: 4.5 },
  newZealand: { name: "New Zealand", lat: -42.5, lng: 172.5, spread: 2.0 },
  // Marine and coastal.
  galapagos: { name: "Galápagos Islands", lat: -0.6, lng: -90.6, spread: 0.6 },
  caribbean: { name: "Caribbean Sea", lat: 18.0, lng: -76.0, spread: 3.5 },
  redSea: { name: "Red Sea", lat: 22.0, lng: 37.5, spread: 2.2 },
  barrierReef: { name: "Great Barrier Reef", lat: -17.5, lng: 147.0, spread: 1.8 },
  northAtlantic: { name: "North Atlantic", lat: 62.0, lng: -22.0, spread: 4.0 },
  northPacific: { name: "North Pacific", lat: 48.0, lng: -128.0, spread: 3.0 },
  antarctic: { name: "Antarctic Peninsula", lat: -64.5, lng: -61.0, spread: 2.0 },
} satisfies Record<string, { name: string; lat: number; lng: number; spread: number }>;

type RegionKey = keyof typeof REGIONS;
type Species = [commonName: string, scientificName: string, ...regions: RegionKey[]];

/** `weight`: how often the group is observed compared with the others. */
const GROUPS: { name: string; taxon: string; color: string; weight: number; species: Species[] }[] = [
  {
    name: "Birds",
    taxon: "Aves",
    color: "#38bdf8",
    weight: 4,
    species: [
      ["Common Blackbird", "Turdus merula", "alps", "centralEurope", "britain", "iberia", "newZealand"],
      ["European Robin", "Erithacus rubecula", "alps", "centralEurope", "britain", "scandinavia"],
      ["Golden Eagle", "Aquila chrysaetos", "alps", "rockies", "scandinavia", "himalaya"],
      ["Bald Eagle", "Haliaeetus leucocephalus", "alaska", "rockies", "easternUs", "northPacific"],
      ["Northern Cardinal", "Cardinalis cardinalis", "easternUs", "centralAmerica"],
      ["Scarlet Macaw", "Ara macao", "centralAmerica", "amazon"],
      ["Andean Condor", "Vultur gryphus", "andes", "patagonia"],
      ["Lilac-breasted Roller", "Coracias caudatus", "eastAfrica", "southernAfrica"],
      ["Indian Peafowl", "Pavo cristatus", "india"],
      ["Red-crowned Crane", "Grus japonensis", "japan", "china", "siberia"],
      ["Laughing Kookaburra", "Dacelo novaeguineae", "easternAustralia"],
      ["Emu", "Dromaius novaehollandiae", "outback", "easternAustralia"],
      ["Atlantic Puffin", "Fratercula arctica", "northAtlantic", "britain", "scandinavia"],
      ["Gentoo Penguin", "Pygoscelis papua", "antarctic", "patagonia"],
      ["Rhinoceros Hornbill", "Buceros rhinoceros", "borneo"],
    ],
  },
  {
    name: "Mammals",
    taxon: "Mammalia",
    color: "#f59e0b",
    weight: 2,
    species: [
      ["Red Fox", "Vulpes vulpes", "alps", "centralEurope", "britain", "scandinavia", "siberia", "japan"],
      ["Alpine Ibex", "Capra ibex", "alps"],
      ["Alpine Marmot", "Marmota marmota", "alps"],
      ["Moose", "Alces alces", "scandinavia", "siberia", "alaska", "rockies"],
      ["Brown Bear", "Ursus arctos", "alaska", "rockies", "siberia", "scandinavia"],
      ["White-tailed Deer", "Odocoileus virginianus", "easternUs", "centralAmerica"],
      ["Jaguar", "Panthera onca", "amazon", "centralAmerica"],
      ["Guanaco", "Lama guanicoe", "patagonia", "andes"],
      ["African Elephant", "Loxodonta africana", "eastAfrica", "southernAfrica", "westAfrica"],
      ["Lion", "Panthera leo", "eastAfrica", "southernAfrica"],
      ["Ring-tailed Lemur", "Lemur catta", "madagascar"],
      ["Bengal Tiger", "Panthera tigris tigris", "india", "himalaya"],
      ["Giant Panda", "Ailuropoda melanoleuca", "china"],
      ["Bornean Orangutan", "Pongo pygmaeus", "borneo"],
      ["Red Kangaroo", "Osphranter rufus", "outback"],
      ["Koala", "Phascolarctos cinereus", "easternAustralia"],
      ["Humpback Whale", "Megaptera novaeangliae", "northAtlantic", "northPacific", "antarctic", "barrierReef"],
    ],
  },
  {
    name: "Reptiles",
    taxon: "Reptilia",
    color: "#22c55e",
    weight: 1,
    species: [
      ["Common Wall Lizard", "Podarcis muralis", "alps", "centralEurope", "iberia"],
      ["American Alligator", "Alligator mississippiensis", "easternUs"],
      ["Green Iguana", "Iguana iguana", "centralAmerica", "amazon", "caribbean"],
      ["Galápagos Giant Tortoise", "Chelonoidis niger", "galapagos"],
      ["Nile Crocodile", "Crocodylus niloticus", "eastAfrica", "southernAfrica", "westAfrica"],
      ["Panther Chameleon", "Furcifer pardalis", "madagascar"],
      ["King Cobra", "Ophiophagus hannah", "india", "borneo"],
      ["Frilled Lizard", "Chlamydosaurus kingii", "outback"],
      ["Green Sea Turtle", "Chelonia mydas", "barrierReef", "caribbean", "redSea", "galapagos"],
    ],
  },
  {
    name: "Amphibians",
    taxon: "Amphibia",
    color: "#a3e635",
    weight: 1,
    species: [
      ["Common Frog", "Rana temporaria", "alps", "centralEurope", "britain", "scandinavia"],
      ["Fire Salamander", "Salamandra salamandra", "alps", "centralEurope", "iberia"],
      ["American Bullfrog", "Lithobates catesbeianus", "easternUs", "california"],
      ["Red-eyed Tree Frog", "Agalychnis callidryas", "centralAmerica"],
      ["Dyeing Poison Dart Frog", "Dendrobates tinctorius", "amazon"],
      ["Tomato Frog", "Dyscophus antongilii", "madagascar"],
      ["Japanese Giant Salamander", "Andrias japonicus", "japan"],
      ["Green Tree Frog", "Ranoidea caerulea", "easternAustralia"],
    ],
  },
  {
    name: "Fish",
    taxon: "Actinopterygii",
    color: "#818cf8",
    weight: 1,
    species: [
      ["Brown Trout", "Salmo trutta", "alps", "britain", "scandinavia", "newZealand"],
      ["Atlantic Salmon", "Salmo salar", "northAtlantic", "scandinavia", "britain"],
      ["Sockeye Salmon", "Oncorhynchus nerka", "alaska", "northPacific"],
      ["Red-bellied Piranha", "Pygocentrus nattereri", "amazon"],
      ["Ocellaris Clownfish", "Amphiprion ocellaris", "barrierReef", "borneo"],
      ["Queen Angelfish", "Holacanthus ciliaris", "caribbean"],
      ["Red Sea Bannerfish", "Heniochus intermedius", "redSea"],
      ["Garibaldi", "Hypsypops rubicundus", "california"],
      ["Koi Carp", "Cyprinus rubrofuscus", "japan", "china"],
    ],
  },
  {
    name: "Insects",
    taxon: "Insecta",
    color: "#f472b6",
    weight: 3,
    species: [
      ["Western Honey Bee", "Apis mellifera", "alps", "centralEurope", "iberia", "easternUs", "california"],
      ["Seven-spot Ladybird", "Coccinella septempunctata", "alps", "centralEurope", "britain", "india"],
      ["Old World Swallowtail", "Papilio machaon", "alps", "centralEurope", "scandinavia", "japan"],
      ["Monarch Butterfly", "Danaus plexippus", "easternUs", "california", "centralAmerica"],
      ["Blue Morpho", "Morpho menelaus", "amazon", "centralAmerica"],
      ["Hercules Beetle", "Dynastes hercules", "centralAmerica", "amazon"],
      ["African Monarch", "Danaus chrysippus", "westAfrica", "eastAfrica", "southernAfrica", "india"],
      ["Comet Moth", "Argema mittrei", "madagascar"],
      ["Atlas Moth", "Attacus atlas", "borneo", "india", "china"],
      ["Emperor Dragonfly", "Anax imperator", "centralEurope", "britain", "iberia", "southernAfrica"],
      ["Ulysses Butterfly", "Papilio ulysses", "easternAustralia"],
    ],
  },
  {
    name: "Arachnids",
    taxon: "Arachnida",
    color: "#f87171",
    weight: 1,
    species: [
      ["European Garden Spider", "Araneus diadematus", "alps", "centralEurope", "britain"],
      ["Wasp Spider", "Argiope bruennichi", "centralEurope", "iberia", "japan"],
      ["Black Widow", "Latrodectus mactans", "easternUs", "california"],
      ["Goliath Birdeater", "Theraphosa blondi", "amazon"],
      ["Emperor Scorpion", "Pandinus imperator", "westAfrica"],
      ["Golden Silk Orb-weaver", "Trichonephila clavipes", "centralAmerica", "caribbean", "easternUs"],
      ["Redback Spider", "Latrodectus hasselti", "easternAustralia", "outback"],
    ],
  },
  {
    name: "Molluscs",
    taxon: "Mollusca",
    color: "#c084fc",
    weight: 1,
    species: [
      ["Roman Snail", "Helix pomatia", "alps", "centralEurope"],
      ["Garden Snail", "Cornu aspersum", "britain", "iberia", "california", "newZealand"],
      ["Giant Pacific Octopus", "Enteroctopus dofleini", "northPacific", "alaska", "japan"],
      ["Queen Conch", "Aliger gigas", "caribbean"],
      ["Giant Clam", "Tridacna gigas", "barrierReef", "borneo"],
      ["Common Cuttlefish", "Sepia officinalis", "iberia", "britain", "redSea"],
      ["Giant African Snail", "Lissachatina fulica", "eastAfrica", "westAfrica", "india"],
    ],
  },
];

/** Observations cover this many days up to the day of seeding. */
const DAYS = 730;

export async function seed({ db, faker, now, insert, rows }: SeedContext) {
  const regionKeys = Object.keys(REGIONS) as RegionKey[];
  await insert(
    "groups",
    GROUPS.map(({ name, taxon, color }, id) => ({ id, name, taxon, color })),
  );
  await insert(
    "regions",
    regionKeys.map((key, id) => ({ id, ...REGIONS[key] })),
  );

  const species = GROUPS.flatMap((group, group_id) =>
    group.species.map(([common_name, scientific_name, ...regions]) => ({
      group_id,
      common_name,
      scientific_name,
      regions,
      weight: group.weight,
    })),
  );
  await insert(
    "species",
    species.map(({ group_id, common_name, scientific_name }, id) => ({ id, group_id, common_name, scientific_name })),
  );

  // One entry per species and region, repeated by the group's weight and shuffled, so
  // cycling through them spreads every species and group evenly over the ids.
  const ranges = faker.helpers.shuffle(
    species.flatMap((s, species_id) =>
      s.regions.flatMap((key) => Array.from({ length: s.weight }, () => ({ species_id, region_id: regionKeys.indexOf(key) }))),
    ),
  );
  await insert(
    "ranges",
    ranges.map((range, id) => ({ id, ...range })),
  );

  // Generated inside Postgres: far faster than sending this many rows over the wire.
  // Each observation is scattered around the centre of one of its species' regions; the
  // longitude scatter widens towards the poles, so the hotspots stay round on the globe.
  // "The first N ids" is a uniform sample of the whole dataset.
  await db.query("SELECT setseed(0.42)");
  await db.query(
    `INSERT INTO globe_3d.observations (id, lat, lng, species_id, group_id, region_id, individuals, observed_on)
     SELECT i, round(p.lat::numeric, 4), round((p.lng - 360 * floor((p.lng + 180) / 360))::numeric, 4),
            s.id, s.group_id, r.id,
            least(500, greatest(1, round(exp(random_normal(0.4, 1.0)))))::int,
            $3::date - floor(random() * $4)::int
     FROM generate_series(1, $1) AS i
     JOIN globe_3d.ranges g ON g.id = i % $2
     JOIN globe_3d.species s ON s.id = g.species_id
     JOIN globe_3d.regions r ON r.id = g.region_id
     CROSS JOIN LATERAL (
       SELECT least(85, greatest(-85, random_normal(r.lat, r.spread))) AS lat,
              random_normal(r.lng, r.spread / cos(radians(r.lat))) AS lng
       -- Referencing i makes Postgres draw a new position for every row.
       WHERE i IS NOT NULL
     ) p`,
    [rows(250_000), ranges.length, now.toISOString().slice(0, 10), DAYS],
  );
  // After the load: building the indexes once is quicker than maintaining them per row.
  await db.query(`
    CREATE INDEX observations_lat_lng ON globe_3d.observations (lat, lng);
    CREATE INDEX observations_group ON globe_3d.observations (group_id);
    CREATE INDEX observations_species ON globe_3d.observations (species_id);
    CREATE INDEX observations_observed_on ON globe_3d.observations (observed_on)`);
}
