-- =============================================================================
-- Farm: journal, tasks, permissions, contacts, sponsorships, shop
-- =============================================================================

-- member@test.ch: full access to animals and tasks, read-only field calendar, no commerce
INSERT INTO farm_member_permissions (farm_id, user_id, feature, access) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'animals', 'write'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'field_calendar', 'read'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'commerce', 'none'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'tasks', 'write');

-- Open invite, not used yet
INSERT INTO farm_invites (id, farm_id, email, code, created_by, expires_at, role)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aushilfe@test.ch', 'SEED-INVITE-001',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', now() + interval '7 days', 'member');
INSERT INTO farm_invite_permissions (invite_id, feature, access) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae001', 'animals', 'read'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae001', 'field_calendar', 'none'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae001', 'commerce', 'none'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae001', 'tasks', 'write');

-- Farm journal
INSERT INTO farm_journal_entries (farm_id, title, date, content, created_by) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Neuer Melkroboter bestellt', CURRENT_DATE - 25,
   'Offerte von DeLaval angenommen, Lieferung im Frühling. Stallumbau muss bis Ende März fertig sein.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Betriebskontrolle', CURRENT_DATE - 9,
   'ÖLN-Kontrolle ohne Beanstandungen. Hinweis: Weidejournal konsequenter führen.', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Stromausfall', CURRENT_DATE - 3, NULL, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

-- Contacts
INSERT INTO contacts (id, farm_id, first_name, last_name, street, city, zip, phone, email, preferred_communication, labels) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Sara', 'Caflisch', 'Via Maistra 12', 'St. Moritz', '7500',
   '+41 79 000 00 67', 'sara.caflisch@example.ch', 'whatsapp', '{Kundin,Patin}'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae011', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Marco', 'Rüegg', 'Bahnhofstrasse 3', 'Samedan', '7503',
   '+41 78 000 00 21', 'marco.rueegg@example.ch', 'email', '{Kunde}'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Restaurant', 'Alpenrose (Beispiel)', NULL, 'Pontresina', '7504',
   '+41 81 000 00 13', 'kueche@alpenrose.example.ch', 'phone', '{Gastro}'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae013', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Dr. Peter', 'Meier', NULL, 'Samedan', '7503',
   '+41 81 000 00 22', NULL, 'phone', '{Tierarzt}');

-- Sponsorship: Sara sponsors Bella, first year paid
INSERT INTO sponsorship_programs (id, farm_id, name, description, yearly_cost) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae020', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Kuhpatenschaft',
   'Jahrespatenschaft inkl. Hofbesuch und 2 kg Alpkäse', 250);
INSERT INTO sponsorships (id, farm_id, contact_id, animal_id, sponsorship_program_id, start_date, notes, preferred_communication)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae021', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae010',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae020', '2025-09-01', 'Geschenk an ihre Tochter', 'whatsapp');
INSERT INTO sponsorship_paid_periods (farm_id, sponsorship_id, period_start)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae021', '2025-09-01');
INSERT INTO payments (farm_id, contact_id, sponsorship_id, date, amount, currency, method, period_start)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae010', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae021',
  '2025-09-03', 250, 'CHF', 'twint', '2025-09-01');

-- Shop: products, three orders in different states, payment for the fulfilled one
INSERT INTO products (id, farm_id, name, category, unit, price_per_unit, description, active) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae030', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Alpkäse', 'dairy', 'kg', 32, '6 Monate gereift', true),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae031', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Bergbutter 250 g', 'dairy', 'piece', 6.5, NULL, true),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae032', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Rindfleisch Mischpaket', 'meat', 'kg', 29, 'Ca. 5 kg, vakuumiert', true),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae033', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Eier', 'eggs', 'piece', 0.8, NULL, false);

INSERT INTO orders (id, farm_id, contact_id, status, order_date, shipping_date, notes) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae040', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae012', 'fulfilled', CURRENT_DATE - 21, CURRENT_DATE - 18, NULL),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae041', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae011', 'confirmed', CURRENT_DATE - 4, CURRENT_DATE + 5, 'Abholung am Hof'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae042', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae010', 'pending', CURRENT_DATE - 1, NULL, NULL);

INSERT INTO order_items (farm_id, order_id, product_id, quantity, unit_price) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae040', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae030', 8, 30),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae040', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae031', 20, 6),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae041', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae032', 5, 29),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae042', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae030', 1.5, 32),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae042', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae031', 2, 6.5);

INSERT INTO payments (farm_id, contact_id, order_id, date, amount, currency, method, notes)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae012', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae040',
  CURRENT_DATE - 10, 360, 'CHF', 'bank_transfer', 'Rechnung 2026-014');

INSERT INTO invoice_settings (farm_id, name, sender_name, street, zip, city, phone, email, iban, bank_name,
  payment_terms_days, intro_text, closing_text)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Hofladen', 'Hof Miadi', 'Chesa Veglia 7', '7504', 'Pontresina',
  '+41 81 000 00 00', 'hof@miadi.example.ch', 'CH93 0076 2011 6238 5295 7', 'Graubündner Kantonalbank', 30,
  'Vielen Dank für Ihre Bestellung.', 'Freundliche Grüsse vom Hof Miadi');

-- Tasks: open, assigned, pinned, recurring, with checklist and links, plus one done
INSERT INTO tasks (id, farm_id, name, description, labels, status, assignee_id, due_date, created_by, pinned) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae050', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Stall für Melkroboter vorbereiten',
   'Platz ausmessen, Elektriker und Sanitär koordinieren.', '{Stall,Umbau}', 'todo', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   CURRENT_DATE + 30, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae051', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Klauen Flora kontrollieren',
   NULL, '{Tiere}', 'todo', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', CURRENT_DATE + 2, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae052', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Wasser im Laufhof prüfen',
   'Bei Frost Tränke entleeren.', '{Tiere,Winter}', 'todo', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', CURRENT_DATE, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae053', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Blacken auf Parzelle 377 stechen',
   NULL, '{Feld}', 'todo', NULL, CURRENT_DATE - 5, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae054', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Bestellung Marco bereitstellen',
   NULL, '{Hofladen}', 'todo', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', CURRENT_DATE + 5, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae055', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'Kotprobe Schafe ins Labor',
   NULL, '{Tiere}', 'done', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', CURRENT_DATE - 30, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);

INSERT INTO task_checklist_items (farm_id, task_id, name, due_date, done, position) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae050', 'Plan vom Händler anfordern', NULL, true, 0),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae050', 'Elektriker anfragen', CURRENT_DATE + 7, false, 1),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae050', 'Wasseranschluss verlegen', CURRENT_DATE + 21, false, 2),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae050', 'Boden betonieren', CURRENT_DATE + 28, false, 3);

INSERT INTO task_recurrences (farm_id, task_id, frequency, interval, by_weekday) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae052', 'weekly', 1, '{MO,TH}');

INSERT INTO task_links (farm_id, task_id, link_type, linked_id) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae051', 'animal', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa20'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae051', 'treatment', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa71'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae052', 'herd', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae053', 'plot',
   (SELECT id FROM plots WHERE farm_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01' AND local_id = '377' ORDER BY id LIMIT 1)),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae054', 'order', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae041'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae054', 'contact', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae011'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaae055', 'parasite_check', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaac002');
