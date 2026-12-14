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
  (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '377' LIMIT 1),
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
LIMIT 1;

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
LIMIT 1;

-- Tillage on plot 377
INSERT INTO tillages (id, farm_id, created_by, plot_id, geometry, size,
  reason, action, date)
SELECT 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
  p.id, p.geometry, p.size,
  'soil_loosening'::tillage_reason, 'harrowing'::tillage_action, '2025-03-10'::date
FROM plots p
WHERE p.farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND p.local_id = '377'
LIMIT 1;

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
LIMIT 1;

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
  WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = sowing.local_id LIMIT 1
) p ON true;

-- The grass rotation on plot 377 repeats yearly; winter wheat on plot 2021
INSERT INTO crop_rotation_yearly_recurrences (farm_id, crop_rotation_id, interval)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa60', 1);

INSERT INTO crop_rotations (farm_id, plot_id, crop_id, sowing_date, from_date, to_date, usage)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '2021' LIMIT 1),
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad010', '2026-10-08', '2026-10-01', '2027-07-31', 513);

-- Draft rotation plan for next year: wheat after wheat is flagged, potatoes every 4 years
INSERT INTO crop_rotation_draft_plans (id, farm_id, name)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad030', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Fruchtfolge 2027');

INSERT INTO crop_rotation_draft_plan_plots (id, farm_id, draft_plan_id, plot_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad031', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad030',
   (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '2021' LIMIT 1)),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad032', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaad030',
   (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '2056' LIMIT 1));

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
  SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = entry.local_id LIMIT 1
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
