-- Animal groups ("iconic taxa"): the classes the observations are separated by.
CREATE TABLE globe_3d.groups (
  id    smallint PRIMARY KEY,
  name  text NOT NULL,
  -- Scientific name of the class, e.g. Aves.
  taxon text NOT NULL,
  color text NOT NULL
);

-- Hotspots the observations are scattered around.
CREATE TABLE globe_3d.regions (
  id     smallint PRIMARY KEY,
  name   text NOT NULL,
  lat    real NOT NULL,
  lng    real NOT NULL,
  -- Standard deviation of the scatter, in degrees of latitude.
  spread real NOT NULL
);

CREATE TABLE globe_3d.species (
  id              smallint PRIMARY KEY,
  group_id        smallint NOT NULL REFERENCES globe_3d.groups,
  common_name     text NOT NULL,
  scientific_name text NOT NULL
);

-- Where each species occurs. A pair listed several times is observed that much more often.
CREATE TABLE globe_3d.ranges (
  id         smallint PRIMARY KEY,
  species_id smallint NOT NULL REFERENCES globe_3d.species,
  region_id  smallint NOT NULL REFERENCES globe_3d.regions
);

CREATE TABLE globe_3d.observations (
  id          integer PRIMARY KEY,
  -- GPS position in decimal degrees (WGS 84).
  lat         real NOT NULL,
  lng         real NOT NULL,
  species_id  smallint NOT NULL REFERENCES globe_3d.species,
  -- Copied from the species, so filtering by group needs no join.
  group_id    smallint NOT NULL REFERENCES globe_3d.groups,
  region_id   smallint NOT NULL REFERENCES globe_3d.regions,
  -- Number of animals seen in this observation.
  individuals smallint NOT NULL,
  observed_on date NOT NULL
);
