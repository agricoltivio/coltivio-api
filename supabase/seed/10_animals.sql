-- =============================================================================
-- Animals + pasture
-- =============================================================================

INSERT INTO herds (id, farm_id, name)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Milchkühe');

INSERT INTO ear_tags (id, farm_id, number) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa30', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'CH 120.0012.3456.7'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa31', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'CH 120.0012.3456.8'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa32', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'CH 120.0012.3456.9');

-- 2 female cows, 1 bull, 2 sheep
INSERT INTO animals (id, farm_id, name, type, usage, sex, date_of_birth, registered, ear_tag_id, mother_id, father_id, herd_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Flora',  'cow',   'milk',  'female', '2019-03-15', true,  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa30', NULL, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Bella',  'cow',   'milk',  'female', '2020-05-22', true,  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa31', NULL, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Bruno',  'cow',   'other', 'male',   '2018-09-10', true,  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa32', NULL, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Wolke',  'sheep', 'other', 'female', '2021-04-01', false, NULL, NULL, NULL, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Schnee', 'sheep', 'other', 'female', '2022-03-18', false, NULL, NULL, NULL, NULL);

-- Calf: child of Flora (mother) and Bruno (father)
INSERT INTO animals (id, farm_id, name, type, usage, sex, date_of_birth, registered, mother_id, father_id, herd_id)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Alina', 'cow', 'milk', 'female', '2024-02-10', false,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10');

INSERT INTO herd_memberships (farm_id, animal_id, herd_id, from_date) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', '2019-03-15'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', '2020-05-22'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', '2018-09-10'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', '2024-02-10');

-- Outdoor schedule (pasture for the herd)
INSERT INTO outdoor_shedules (id, farm_id, herd_id, start_date, end_date, type, notes)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab0', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', '2025-05-01', '2025-10-15', 'pasture', 'Sommerweide');
-- Drug
INSERT INTO drugs (id, farm_id, name, critical_antibiotic, received_from, notes)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa70', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  'Cobactan 2.5%', false, 'Dr. Meier, Tierarztpraxis Muster', 'Suspension zur Injektion');

-- Treatment (for cow Flora)
INSERT INTO treatments (id, farm_id, drug_id, start_date, end_date, name, notes,
  drug_dose_unit, drug_dose_value, drug_dose_per_unit, drug_received_from,
  critical_antibiotic, antibiogram_available,
  milk_usable_date, meat_usable_date, organs_usable_date, created_by)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa71', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa70',
  '2025-06-10', '2025-06-13', 'Klauenbehandlung Flora', 'Lahmheit vorne links',
  'ml', 2.0, 'kg', 'Dr. Meier, Tierarztpraxis Muster',
  false, false,
  '2025-06-17', '2025-06-20', '2025-06-20',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

INSERT INTO animal_treatments (farm_id, animal_id, treatment_id)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa71');

-- Withdrawal periods for the drug, so a new treatment prefills them
INSERT INTO drug_treatment (drug_id, animal_type, dose_unit, dose_value, dose_per_unit,
  milk_waiting_days, meat_waiting_days, organs_waiting_days)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa70', 'cow', 'ml', 2.0, 'kg', 4, 7, 7);

-- Gestation lengths used by the breeding calendar
INSERT INTO farm_gestation_settings (farm_id, animal_type, gestation_days) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'cow', 285),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'sheep', 150);

-- Weights: Alina's growth curve, two weighings for Wolke
INSERT INTO animal_weights (farm_id, animal_id, date, weight_kg, notes, created_by) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', '2024-02-10', 38, 'Geburtsgewicht', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', '2024-05-10', 112, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', '2024-09-10', 205, 'Nach der Alp', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', '2025-03-10', 290, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', CURRENT_DATE - 20, 410, NULL, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', CURRENT_DATE - 90, 61.5, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', CURRENT_DATE - 10, 64.0, 'Gut im Futter', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

-- Heats: Bella mated with Bruno (due date shows in the breeding calendar), Flora by AI
INSERT INTO animal_heats (farm_id, animal_id, date, mated, sire_id, sire_name, notes, created_by) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', CURRENT_DATE - 63, false, NULL, NULL, 'Stillbrünstig', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', CURRENT_DATE - 42, true, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22', NULL, NULL, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', CURRENT_DATE - 18, true, NULL, 'KB Stier Huray', 'Besamung durch Swissgenetics', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

-- Animal journal
INSERT INTO animal_journal_entries (animal_id, farm_id, title, date, content, created_by) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Lahmheit vorne links', '2025-06-09',
   'Flora geht seit heute Morgen lahm. Klaue warm, Tierarzt für morgen bestellt.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Wieder fit', '2025-06-20',
   'Läuft wieder normal, zurück auf der Weide.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Erstes Mal auf der Weide', '2024-05-12',
   'Alina war heute zum ersten Mal mit der Herde draussen. Ist sehr neugierig und bleibt nah bei Flora.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Schur', CURRENT_DATE - 150,
   NULL, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

-- Parasite checks: FAMACHA for the sheep, then a fecal egg count with lab results
INSERT INTO parasite_checks (id, farm_id, date, method, lab_name, notes, name, created_by) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 35, 'famacha', NULL,
   'Schnee auffällig blass', 'FAMACHA Herbst', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 30, 'fecal_egg_count', 'Labor Beispiel',
   'Mischprobe beider Schafe', 'Kotprobe Herbst', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

INSERT INTO parasite_check_animals (farm_id, check_id, animal_id, famacha_score) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 2),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', 4),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', NULL);

INSERT INTO parasite_fec_samples (id, farm_id, check_id, label) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac002', 'Schafe Mischprobe');

INSERT INTO parasite_fec_sample_animals (farm_id, sample_id, animal_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24');

-- A result is either a count per gram or a grade, never both
INSERT INTO parasite_fec_results (farm_id, sample_id, parasite_type, count_per_gram, grade) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'strongyles', 850, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'haemonchus', 400, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'coccidia', NULL, 'low'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac003', 'liver_fluke', NULL, 'negative');

-- Re-check two weeks after deworming, linked to the autumn fecal egg count: shows the egg
-- count reduction per parasite in the comparison
INSERT INTO parasite_checks (id, farm_id, date, method, lab_name, notes, name, created_by, previous_check_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9016', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 14, 'fecal_egg_count', 'Labor Beispiel',
   'Nach Entwurmung', 'Kotprobe Nachkontrolle', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac002');
INSERT INTO parasite_check_animals (farm_id, check_id, animal_id, famacha_score) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9016', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', NULL), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9016', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', NULL);
INSERT INTO parasite_fec_samples (id, farm_id, check_id, label) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9016', 'Schafe Mischprobe');
INSERT INTO parasite_fec_sample_animals (farm_id, sample_id, animal_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24');
INSERT INTO parasite_fec_results (farm_id, sample_id, parasite_type, count_per_gram, grade) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'strongyles', 50, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'haemonchus', 0, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'coccidia', NULL, 'negative'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9017', 'liver_fluke', NULL, 'negative');

-- Earlier checks of the sheep (FAMACHA and fecal egg counts over the seasons) and one fecal
-- egg count of the cows, for the parasite charts, the method chips and the animal type tabs
INSERT INTO parasite_checks (id, farm_id, date, method, lab_name, notes, name, created_by) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 420, 'famacha', NULL, NULL, 'FAMACHA Frühling', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9005', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 410, 'fecal_egg_count', 'Labor Beispiel', NULL, 'Kotprobe Frühling', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9006', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 330, 'famacha', NULL, 'Nach Entwurmung wieder gut', 'FAMACHA Sommer', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9007', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 250, 'fecal_egg_count', 'Labor Beispiel', NULL, 'Kotprobe Herbst Vorjahr', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9008', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 180, 'famacha', NULL, NULL, 'FAMACHA Frühling', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 120, 'fecal_egg_count', 'Labor Beispiel', NULL, 'Kotprobe Sommer', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 90, 'famacha', NULL, NULL, 'FAMACHA Sommer', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', CURRENT_DATE - 60, 'fecal_egg_count', 'Tierarztpraxis', 'Vor dem Alpabzug', 'Kotprobe Kühe', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

INSERT INTO parasite_check_animals (farm_id, check_id, animal_id, famacha_score) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 2), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', 3),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9005', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', NULL), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9005', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9006', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 1), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9006', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', 2),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9007', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', NULL), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9007', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9008', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 2), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9008', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', 2),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', NULL), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9009', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 3), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24', 4),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20', NULL), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', NULL);

INSERT INTO parasite_fec_samples (id, farm_id, check_id, label) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9005', 'Schafe Mischprobe'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9013', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9007', 'Schafe Mischprobe'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9014', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9009', 'Schafe Mischprobe'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9015', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9011', 'Kühe Mischprobe');

INSERT INTO parasite_fec_sample_animals (farm_id, sample_id, animal_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9013', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9013', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9014', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9014', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa24'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9015', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20'), ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9015', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21');

INSERT INTO parasite_fec_results (farm_id, sample_id, parasite_type, count_per_gram, grade) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9012', 'strongyles', 300, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9012', 'haemonchus', 150, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9012', 'coccidia', NULL, 'medium'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9013', 'strongyles', 1200, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9013', 'haemonchus', 650, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9013', 'coccidia', NULL, 'low'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9014', 'strongyles', 500, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9014', 'haemonchus', 200, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9014', 'coccidia', NULL, 'negative'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9015', 'strongyles', 150, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa9015', 'liver_fluke', NULL, 'low');

-- Meadows near the farm; one archived (no schedules on it, as archiving requires)
INSERT INTO meadows (id, farm_id, name, geometry, size, additional_notes, archived_at)
SELECT id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01'::uuid, name, geom, ST_Area(geom::geography)::integer, notes, archived_at
FROM (VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac010'::uuid, 'Weide Chesa', ST_Multi(ST_MakeEnvelope(9.1225, 46.3070, 9.1240, 46.3080, 4326)), 'Tränke beim Stall', NULL::timestamptz),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac011'::uuid, 'Weide Ova', ST_Multi(ST_MakeEnvelope(9.1245, 46.3062, 9.1262, 46.3071, 4326)), NULL, NULL::timestamptz),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac012'::uuid, 'Alte Rossweide', ST_Multi(ST_MakeEnvelope(9.1210, 46.3082, 9.1220, 46.3089, 4326)), 'Seit 2025 verpachtet', now() - interval '200 days')
) AS meadow(id, name, geom, notes, archived_at);

-- The existing summer pasture runs on Weide Chesa and repeats every year
UPDATE outdoor_shedules SET meadow_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac010' WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab0';
INSERT INTO outdoor_schedule_recurrences (farm_id, outdoor_schedule_id, frequency, interval)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaab0', 'yearly', 1);

-- Winter: exercise yard three times a week
INSERT INTO outdoor_shedules (id, farm_id, herd_id, start_date, end_date, type, notes)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac020', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10',
  '2026-11-02', '2026-11-02', 'exercise_yard', 'Laufhof im Winter');
INSERT INTO outdoor_schedule_recurrences (farm_id, outdoor_schedule_id, frequency, interval, by_weekday, until)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac020', 'weekly', 1, '{MO,WE,FR}', '2027-04-30');

-- Overrides: stable during a cold snap, one week on Weide Ova in summer
INSERT INTO outdoor_schedule_overrides (farm_id, herd_id, meadow_id, start_date, end_date, type, notes) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', NULL, CURRENT_DATE - 2, CURRENT_DATE + 3, 'stable', 'Kälteeinbruch, Herde bleibt im Stall'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac011', '2026-07-06', '2026-07-12', 'pasture', 'Chesa erholen lassen');

-- Manual outdoor journal category for the calf (overrides the age-based one)
INSERT INTO custom_outdoor_journal_categories (farm_id, animal_id, start_date, end_date, category)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa25', '2024-02-10', '2024-08-10', 'A9');
