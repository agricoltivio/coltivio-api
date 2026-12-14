-- =============================================================================
-- Fields: crops, field work, presets
-- =============================================================================

INSERT INTO crop_families (id, farm_id, name, waiting_time_in_years)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa55', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Gräser', 0);

INSERT INTO crops (id, farm_id, name, category, family_id, variety, usage) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Wiesenfuchsschwanz', 'grass', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa55', NULL, 611),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Knaulgras', 'grass', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa55', 'Dactylis glomerata', 611);

-- =============================================================================
-- 6. Crop rotation, tillage, harvest, fertilizer, crop protection
--    (reference plots by local_id subquery)
-- =============================================================================

-- Crop rotation on plot 377
INSERT INTO crop_rotations (id, farm_id, plot_id, crop_id, sowing_date, from_date, to_date, usage)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa60', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '377' ORDER BY id LIMIT 1),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50',
  '2025-03-15', '2025-03-15', '2025-10-31', 611);
-- Fertilizer
INSERT INTO fertilizers (id, farm_id, name, description, type, unit)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  'Gülle (verdünnt)', 'Rindergülle 1:1 mit Wasser', 'organic', 'l');

-- Fertilizer application on plot 377
INSERT INTO fertilizer_applications (id, farm_id, created_by, plot_id, date, method,
  unit, amount_per_unit, number_of_units, fertilizer_id, geometry, size)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa81'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  p.id, '2025-04-20'::date, 'spray'::fertilization_method,
  'load'::fertilizer_application_unit, 3000.0, 2.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'::uuid,
  p.geometry, p.size
FROM plots p
WHERE p.farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND p.local_id = '377'
ORDER BY id LIMIT 1;

-- Crop protection product
INSERT INTO crop_protection_products (id, farm_id, name, unit, description)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa90', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  'Herbizid Simplex', 'l', 'Gegen Blacken und Disteln');

-- Crop protection application on plot 534
INSERT INTO crop_protection_applications (id, farm_id, created_by, plot_id, date_time,
  product_id, geometry, size, method, unit, amount_per_unit, number_of_units)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa91'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  p.id, '2025-05-15 08:00:00'::timestamp,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa90'::uuid,
  p.geometry, p.size, 'spraying'::crop_protection_application_method,
  'load'::crop_protection_application_unit, 1.5, 1.0
FROM plots p
WHERE p.farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND p.local_id = '534'
ORDER BY id LIMIT 1;

-- Tillage on plot 377
INSERT INTO tillages (id, farm_id, created_by, plot_id, geometry, size,
  reason, action, date)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  p.id, p.geometry, p.size,
  'soil_loosening'::tillage_reason, 'harrowing'::tillage_action, '2025-03-10'::date
FROM plots p
WHERE p.farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND p.local_id = '377'
ORDER BY id LIMIT 1;

-- More tillages over three years and several plots, for the tillage charts (worked area
-- per month and action) and the action filter
INSERT INTO tillages (farm_id, created_by, plot_id, geometry, size, reason, action, custom_action, date)
SELECT DISTINCT ON (t.local_id, t.date, t.action)
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  p.id, p.geometry, p.size,
  t.reason::tillage_reason, t.action::tillage_action, t.custom_action, t.date::date
FROM (VALUES
  ('534',  'soil_loosening', 'plowing',        NULL,       '2024-04-02'),
  ('534',  'soil_loosening', 'harrowing',      NULL,       '2024-04-15'),
  ('534',  'weed_control',   'hoeing',         NULL,       '2024-06-10'),
  ('381',  'soil_loosening', 'plowing',        NULL,       '2024-10-20'),
  ('536',  'weed_control',   'weed_harrowing', NULL,       '2024-05-05'),
  ('534',  'soil_loosening', 'plowing',        NULL,       '2025-03-28'),
  ('381',  'soil_loosening', 'harrowing',      NULL,       '2025-04-08'),
  ('381',  'soil_loosening', 'rolling',        NULL,       '2025-04-10'),
  ('536',  'weed_control',   'weed_harrowing', NULL,       '2025-05-12'),
  ('536',  'weed_control',   'weed_harrowing', NULL,       '2025-05-26'),
  ('534',  'weed_control',   'hoeing',         NULL,       '2025-06-18'),
  ('7003', 'other',          'custom',         'Mulchen',  '2025-08-30'),
  ('377',  'soil_loosening', 'plowing',        NULL,       '2025-10-15'),
  ('7003', 'soil_loosening', 'plowing',        NULL,       '2026-03-25'),
  ('7003', 'soil_loosening', 'harrowing',      NULL,       '2026-04-06'),
  ('534',  'soil_loosening', 'rotavating',     NULL,       '2026-04-12'),
  ('536',  'weed_control',   'weed_harrowing', NULL,       '2026-05-08'),
  ('381',  'weed_control',   'hoeing',         NULL,       '2026-06-02'),
  ('534',  'weed_control',   'flame_weeding',  NULL,       '2026-06-20'),
  ('377',  'other',          'custom',         'Mulchen',  '2026-09-05')
) AS t(local_id, reason, action, custom_action, date)
JOIN plots p ON p.farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND p.local_id = t.local_id
ORDER BY t.local_id, t.date, t.action, p.id;

-- Harvest on plot 377 (1st cut)
INSERT INTO harvests (id, farm_id, created_by, date, plot_id, crop_id,
  conservation_method, unit, kilos_per_unit, number_of_units, harvest_count,
  geometry, size)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  '2025-07-15'::date, p.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50'::uuid,
  'dried'::conservation_method, 'square_bale'::harvest_unit, 25.0, 12.0, 1,
  p.geometry, p.size
FROM plots p
WHERE p.farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND p.local_id = '377'
ORDER BY id LIMIT 1;

-- More crops: cereals and potatoes for the rotation examples
INSERT INTO crop_families (id, farm_id, name, waiting_time_in_years) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Getreide', 1),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Nachtschattengewächse', 4);

INSERT INTO crops (id, farm_id, name, category, family_id, variety, usage) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Winterweizen', 'grain', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad001', 'Arina', 513),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Kartoffeln', 'vegetable', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad002', 'Agria', 522);

-- Seed stock
INSERT INTO seeds (id, farm_id, name, description, crop_id, quantity_kind, default_amount, default_unit) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad020', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Knaulgras UFA', 'Zur Übersaat', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'weight', 25, 'kg_per_ha'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad021', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Winterweizen Arina Z1', NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', 'weight', 180, 'kg_per_ha'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad022', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Saatkartoffeln Agria', 'Kaliber 35/55', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad011', 'count', 40000, 'plants_per_ha');

-- Sowings; base amounts as computed by computeBaseAmounts (src/sowings/sowing-units.ts):
-- kg_per_ha → grams per hectare = amount * 1000, total = per hectare * size / 10000
INSERT INTO sowings (farm_id, created_by, date, plot_id, crop_id, seed_id, unit, amount,
  total_base_amount, base_amount_per_hectare, geometry, size, additional_notes)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  sowing.date, p.id, sowing.crop_id, sowing.seed_id, 'kg_per_ha'::sowing_unit, sowing.amount,
  sowing.amount * 1000 * p.size / 10000.0, sowing.amount * 1000, p.geometry, p.size, sowing.notes
FROM (VALUES
  ('2064', '2026-04-18'::date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad020'::uuid, 25.0, 'Übersaat nach Mäuseschaden'),
  ('2021', '2026-10-08'::date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad021'::uuid, 180.0, NULL)
) AS sowing(local_id, date, crop_id, seed_id, amount, notes)
JOIN LATERAL (
  SELECT id, geometry, size FROM plots
  WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = sowing.local_id ORDER BY id LIMIT 1
) p ON true;

-- More field calendar entries over three years, several plots and products, so the
-- measure pages have something to show in the chips, the chart carousel and the year
-- comparison. "amount_per_hectare" entries store the treated hectares as number of units.
INSERT INTO fertilizers (id, farm_id, name, description, type, unit) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Mist', 'Rindermist, gelagert', 'organic', 'kg'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Ammonsalpeter', '27.5 % N', 'mineral', 'kg');

INSERT INTO fertilizer_applications (farm_id, created_by, plot_id, date, method,
  unit, amount_per_unit, number_of_units, fertilizer_id, geometry, size)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, p.id, fa.date::date, fa.method::fertilization_method,
  fa.unit::fertilizer_application_unit, fa.amount_per_unit,
  CASE WHEN fa.unit = 'amount_per_hectare' THEN p.size / 10000.0 ELSE fa.number_of_units END,
  fa.fertilizer_id::uuid, p.geometry, p.size
FROM (VALUES
  ('377',  '2024-03-25', 'trailing_hose', 'load',               3000.0, 3.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('377',  '2024-06-20', 'trailing_hose', 'load',               3000.0, 2.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('2064', '2024-04-10', 'splash_plate',  'load',               3000.0, 2.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('534',  '2024-11-05', 'spread',        'load',               4000.0, 4.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf001'),
  ('381',  '2024-03-20', 'spread',        'amount_per_hectare', 150.0,  NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf002'),
  ('377',  '2025-07-25', 'trailing_hose', 'load',               3000.0, 3.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('2064', '2025-04-02', 'trailing_shoe', 'load',               3000.0, 3.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('534',  '2025-03-15', 'spread',        'load',               4000.0, 3.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf001'),
  ('381',  '2025-03-28', 'spread',        'amount_per_hectare', 120.0,  NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf002'),
  ('381',  '2025-05-05', 'spread',        'amount_per_hectare', 80.0,   NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf002'),
  ('377',  '2026-03-30', 'trailing_hose', 'load',               3000.0, 4.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('377',  '2026-06-12', 'trailing_hose', 'load',               3000.0, 3.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('2064', '2026-05-20', 'trailing_shoe', 'load',               3000.0, 2.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80'),
  ('7003', '2026-04-01', 'spread',        'load',               4000.0, 5.0, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf001'),
  ('381',  '2026-03-22', 'spread',        'amount_per_hectare', 140.0,  NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf002')
) AS fa(local_id, date, method, unit, amount_per_unit, number_of_units, fertilizer_id)
JOIN LATERAL (
  SELECT id, geometry, size FROM plots
  WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = fa.local_id ORDER BY id LIMIT 1
) p ON true;

INSERT INTO crop_protection_products (id, farm_id, name, unit, description) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Kupfer', 'kg', 'Gegen Krautfäule'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Schneckenkörner', 'kg', 'Eisen-III-Phosphat');

INSERT INTO crop_protection_applications (farm_id, created_by, plot_id, date_time,
  product_id, geometry, size, method, unit, amount_per_unit, number_of_units)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, p.id, cp.date_time::timestamp, cp.product_id::uuid, p.geometry, p.size,
  cp.method::crop_protection_application_method, cp.unit::crop_protection_application_unit,
  cp.amount_per_unit,
  CASE WHEN cp.unit = 'amount_per_hectare' THEN p.size / 10000.0 ELSE cp.number_of_units END
FROM (VALUES
  ('534',  '2024-05-20 07:30:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa90', 'spraying',     'load',               1.5, 1.0),
  ('7003', '2024-07-02 18:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf010', 'spraying',     'amount_per_hectare', 2.0, NULL),
  ('7003', '2024-07-16 18:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf010', 'spraying',     'amount_per_hectare', 2.0, NULL),
  ('536',  '2024-04-25 07:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf011', 'broadcasting', 'amount_per_hectare', 5.0, NULL),
  ('7003', '2025-06-28 18:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf010', 'spraying',     'amount_per_hectare', 2.5, NULL),
  ('536',  '2025-05-02 07:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf011', 'broadcasting', 'amount_per_hectare', 4.0, NULL),
  ('536',  '2025-09-10 07:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf011', 'broadcasting', 'amount_per_hectare', 4.0, NULL),
  ('534',  '2026-05-10 07:30:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa90', 'spraying',     'load',               1.5, 2.0),
  ('7003', '2026-07-05 18:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf010', 'spraying',     'amount_per_hectare', 2.0, NULL),
  ('536',  '2026-04-28 07:00:00', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaf011', 'broadcasting', 'amount_per_hectare', 5.0, NULL)
) AS cp(local_id, date_time, product_id, method, unit, amount_per_unit, number_of_units)
JOIN LATERAL (
  SELECT id, geometry, size FROM plots
  WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = cp.local_id ORDER BY id LIMIT 1
) p ON true;

-- Harvests: grass cuts per year (hay as square bales, silage as round bales), wheat as a
-- total amount, potatoes in crates
INSERT INTO harvests (farm_id, created_by, date, plot_id, crop_id, conservation_method,
  unit, kilos_per_unit, number_of_units, harvest_count, geometry, size)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, h.date::date, p.id, h.crop_id::uuid, h.conservation_method::conservation_method,
  h.unit::harvest_unit, h.kilos_per_unit, h.number_of_units, h.harvest_count, p.geometry, p.size
FROM (VALUES
  ('377',  '2024-06-05', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'dried',   'square_bale', 25.0,   40.0, 1),
  ('377',  '2024-07-28', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'dried',   'square_bale', 25.0,   28.0, 2),
  ('377',  '2024-09-15', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'silage',  'round_bale',  700.0,  3.0,  3),
  ('2064', '2024-06-12', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'silage',  'round_bale',  700.0,  4.0,  1),
  ('381',  '2024-07-20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', 'none',    'total_amount', 1.0, 1650.0, 1),
  ('377',  '2025-05-30', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'dried',   'square_bale', 25.0,   45.0, 1),
  ('377',  '2025-09-02', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'haylage', 'round_bale',  450.0,  4.0,  3),
  ('2064', '2025-06-08', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'silage',  'round_bale',  700.0,  5.0,  1),
  ('2064', '2025-08-10', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'silage',  'round_bale',  700.0,  3.0,  2),
  ('7003', '2025-09-20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad011', 'none',    'crate',       25.0,   60.0, 1),
  ('377',  '2026-06-02', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'dried',   'square_bale', 25.0,   38.0, 1),
  ('377',  '2026-07-24', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'dried',   'square_bale', 25.0,   30.0, 2),
  ('377',  '2026-09-10', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa50', 'silage',  'round_bale',  700.0,  2.0,  3),
  ('2064', '2026-06-15', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'silage',  'round_bale',  700.0,  5.0,  1),
  ('381',  '2026-07-18', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', 'none',    'total_amount', 1.0, 1820.0, 1),
  ('7003', '2026-09-12', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad011', 'none',    'crate',       25.0,   72.0, 1)
) AS h(local_id, date, crop_id, conservation_method, unit, kilos_per_unit, number_of_units, harvest_count)
JOIN LATERAL (
  SELECT id, geometry, size FROM plots
  WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = h.local_id ORDER BY id LIMIT 1
) p ON true;

-- Sowings of the earlier years (same base amount formula as above)
INSERT INTO sowings (farm_id, created_by, date, plot_id, crop_id, seed_id, unit, amount,
  total_base_amount, base_amount_per_hectare, geometry, size, additional_notes)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, sowing.date, p.id, sowing.crop_id, sowing.seed_id, 'kg_per_ha'::sowing_unit, sowing.amount,
  sowing.amount * 1000 * p.size / 10000.0, sowing.amount * 1000, p.geometry, p.size, NULL
FROM (VALUES
  ('381',  '2023-10-12'::date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad021'::uuid, 170.0),
  ('2064', '2024-04-05'::date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad020'::uuid, 20.0),
  ('381',  '2025-10-10'::date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad021'::uuid, 180.0),
  ('536',  '2025-04-22'::date, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad020'::uuid, 30.0)
) AS sowing(local_id, date, crop_id, seed_id, amount)
JOIN LATERAL (
  SELECT id, geometry, size FROM plots
  WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = sowing.local_id ORDER BY id LIMIT 1
) p ON true;

-- The grass rotation on plot 377 repeats yearly; winter wheat on plot 2021
INSERT INTO crop_rotation_yearly_recurrences (farm_id, crop_rotation_id, interval)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa60', 1);

INSERT INTO crop_rotations (farm_id, plot_id, crop_id, sowing_date, from_date, to_date, usage)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '2021' ORDER BY id LIMIT 1),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', '2026-10-08', '2026-10-01', '2027-07-31', 513);

-- Draft rotation plan for next year: wheat after wheat is flagged, potatoes every 4 years
INSERT INTO crop_rotation_draft_plans (id, farm_id, name)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad030', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Fruchtfolge nächstes Jahr');

INSERT INTO crop_rotation_draft_plan_plots (id, farm_id, draft_plan_id, plot_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad031', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad030',
   (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '2021' ORDER BY id LIMIT 1)),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad032', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad030',
   (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '2056' ORDER BY id LIMIT 1));

INSERT INTO crop_rotation_draft_plan_entries (farm_id, draft_plan_plot_id, crop_id, sowing_date, from_date, to_date,
  recurrence_interval, recurrence_until, usage) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad031', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010',
   '2027-10-05', '2027-10-01', '2028-07-31', NULL, NULL, 513),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad032', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad011',
   '2027-04-20', '2027-04-01', '2027-09-30', 4, '2035-12-31', 522);

-- Precipitation, last two weeks (manual gauge readings)
INSERT INTO precipitation_measurements (farm_id, date, amount_mm, note, source, created_by)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, CURRENT_DATE - days_ago, amount, note, 'manual'::precipitation_source,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
FROM (VALUES (13, 0.0, NULL), (12, 2.5, NULL), (11, 14.0, 'Gewitter'), (10, 6.5, NULL), (8, 0.0, NULL),
             (7, 1.0, NULL), (5, 22.5, 'Dauerregen'), (4, 18.0, NULL), (2, 0.5, NULL), (1, 0.0, NULL))
  AS reading(days_ago, amount, note);

-- Plot journal
INSERT INTO plot_journal_entries (plot_id, farm_id, title, date, content, created_by)
SELECT p.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, entry.title, entry.date, entry.content, entry.created_by
FROM (VALUES
  ('377', 'Mäusehügel', '2026-04-02'::date, 'Viele Mäusehügel im unteren Teil, vor dem ersten Schnitt abschleppen.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid),
  ('377', 'Erster Schnitt', '2026-06-08'::date, 'Guter Bestand, etwas Blacken am Waldrand.', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid),
  ('2021', 'Weizen aufgelaufen', CURRENT_DATE - 40, 'Gleichmässig aufgelaufen, keine Lücken.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid)
) AS entry(local_id, title, date, content, created_by)
JOIN LATERAL (
  SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = entry.local_id ORDER BY id LIMIT 1
) p ON true;

-- Presets for the "add" flows
INSERT INTO harvest_presets (farm_id, name, unit, kilos_per_unit, conservation_method) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Heu Quaderballen', 'square_bale', 25, 'dried'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Silo Rundballen', 'round_bale', 650, 'silage');

INSERT INTO sowing_presets (farm_id, name, crop_id, seed_id, unit, amount) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Knaulgras Übersaat', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa51', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad020', 'kg_per_ha', 25),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Winterweizen Normalsaat', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad021', 'kg_per_ha', 180);

INSERT INTO tillage_presets (farm_id, name, reason, action, custom_action) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Striegeln', 'weed_control', 'weed_harrowing', NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Wiese abschleppen', 'other', 'custom', 'Abschleppen');

INSERT INTO fertilizer_application_presets (farm_id, name, fertilizer_id, unit, method, amount_per_unit) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Güllefass 3000 l', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa80', 'load', 'spray', 3000);

INSERT INTO crop_protection_application_presets (farm_id, name, method, unit, custom_unit, amount_per_unit) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Blacken Einzelstock', 'spraying', 'other', 'Rückenspritze', 15);
