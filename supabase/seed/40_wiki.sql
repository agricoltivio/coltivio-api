-- =============================================================================
-- Wiki: 3 categories, 6 published public entries, 2 private drafts
-- (one rich markdown article, one German-only entry, one draft without body)
-- =============================================================================

DO $$
DECLARE
  user_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  farm_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01';
  cat_animals uuid := gen_random_uuid();
  cat_crops uuid := gen_random_uuid();
  cat_grassland uuid := gen_random_uuid();
  entry_id uuid;
BEGIN
  INSERT INTO wiki_categories (id, slug, created_at) VALUES
    (cat_animals, 'animal-health', now()),
    (cat_crops, 'arable-farming', now()),
    (cat_grassland, 'grassland', now());

  INSERT INTO wiki_category_translations (id, category_id, locale, name) VALUES
    (gen_random_uuid(), cat_animals, 'de', 'Tiergesundheit'),
    (gen_random_uuid(), cat_animals, 'en', 'Animal health'),
    (gen_random_uuid(), cat_animals, 'it', 'Salute degli animali'),
    (gen_random_uuid(), cat_animals, 'fr', 'Santé animale'),
    (gen_random_uuid(), cat_crops, 'de', 'Ackerbau'),
    (gen_random_uuid(), cat_crops, 'en', 'Arable farming'),
    (gen_random_uuid(), cat_crops, 'it', 'Campicoltura'),
    (gen_random_uuid(), cat_crops, 'fr', 'Grandes cultures'),
    (gen_random_uuid(), cat_grassland, 'de', 'Futterbau'),
    (gen_random_uuid(), cat_grassland, 'en', 'Grassland'),
    (gen_random_uuid(), cat_grassland, 'it', 'Foraggicoltura'),
    (gen_random_uuid(), cat_grassland, 'fr', 'Production fourragère');

  -- 1. Rich article: exercises every markdown style
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'published', 'public', user_id, farm_id, cat_animals, now() - interval '20 days', now() - interval '3 days');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Magen-Darm-Würmer bei Ziegen',
$md$# Magen-Darm-Würmer bei Ziegen

Ziegen sind besonders anfällig für **Magen-Darm-Strongyliden**, vor allem der rote Magenwurm *Haemonchus contortus* kann bei starkem Befall tödlich sein.

## Anzeichen

- Blasse Schleimhäute (FAMACHA-Score 4–5)
- Abmagerung trotz gutem Futter
- Durchfall oder verklebter Kot
- Flaschenhals (Ödem unter dem Kiefer)

## Vorgehen

1. Kotprobe nehmen und Eizahl (EpG) bestimmen lassen
2. Nur Tiere mit hohem Befall gezielt behandeln
3. Nach 10–14 Tagen Wirksamkeit mit einer zweiten Kotprobe prüfen

> Nicht die ganze Herde routinemässig entwurmen: das fördert Resistenzen. Gezielt behandeln und unbehandelte Tiere als *Refugium* belassen.

## Richtwerte Eizahl

| EpG | Bewertung | Massnahme |
| --- | --- | --- |
| < 500 | gering | keine |
| 500–1500 | mittel | beobachten |
| > 1500 | hoch | behandeln |

---

Die Dosierung richtet sich nach dem Gewicht, z. B. `0.2 ml/kg`. Bei Ziegen liegt die Dosis oft **höher als bei Schafen**, im Zweifel den Tierarzt fragen. Mehr Infos beim [BGK](https://www.kleinwiederkaeuer.ch).
$md$, user_id, now() - interval '3 days'),
  (gen_random_uuid(), entry_id, 'en', 'Gastrointestinal worms in goats',
$md$# Gastrointestinal worms in goats

Goats are especially susceptible to **gastrointestinal strongyles**; the barber's pole worm *Haemonchus contortus* can be fatal in heavy infections.

## Signs

- Pale mucous membranes (FAMACHA score 4–5)
- Weight loss despite good feed
- Diarrhoea or soiled hindquarters
- Bottle jaw (swelling under the jaw)

## Procedure

1. Take a faecal sample and have the egg count (EPG) determined
2. Treat only animals with a high burden
3. Check efficacy with a second sample after 10–14 days

> Do not routinely deworm the whole herd: it drives resistance. Treat selectively and leave untreated animals as *refugia*.

| EPG | Rating | Action |
| --- | --- | --- |
| < 500 | low | none |
| 500–1500 | medium | monitor |
| > 1500 | high | treat |

---

Dose by weight, e.g. `0.2 ml/kg`. Goats often need a **higher dose than sheep**; ask your vet when in doubt.
$md$, user_id, now() - interval '3 days');

  -- 2. Animals: short article
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'published', 'public', user_id, farm_id, cat_animals, now() - interval '40 days', now() - interval '12 days');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Klauenpflege im Frühling',
$md$Nach dem Winter im Stall sind die Klauen oft zu lang. Vor dem Weideaustrieb alle Tiere kontrollieren und bei Bedarf schneiden.

- Tragrand auf Sohlenhöhe kürzen
- Lose Wand und Steinchen entfernen
- Bei Moderhinke betroffene Tiere separieren und ein Klauenbad einrichten
$md$, user_id, now() - interval '12 days'),
  (gen_random_uuid(), entry_id, 'en', 'Hoof trimming in spring',
$md$After a winter indoors, hooves are often overgrown. Check all animals before turnout and trim where needed.

- Trim the wall level with the sole
- Remove loose wall and small stones
- Separate animals with foot rot and set up a footbath
$md$, user_id, now() - interval '12 days');

  -- 3. Crops
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'published', 'public', user_id, farm_id, cat_crops, now() - interval '60 days', now() - interval '30 days');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Fruchtfolge planen',
$md$## Grundregeln

Eine gute Fruchtfolge wechselt zwischen **Blattfrüchten** (Raps, Kartoffeln, Leguminosen) und **Halmfrüchten** (Weizen, Gerste, Mais).

- Mindestens 4 Jahre Anbaupause bei Raps und Kartoffeln
- Leguminosen liefern Stickstoff für die Folgekultur
- Kunstwiese im ÖLN anrechnen

> Faustregel: nie zweimal hintereinander dieselbe Kultur auf derselben Parzelle.
$md$, user_id, now() - interval '30 days'),
  (gen_random_uuid(), entry_id, 'en', 'Planning a crop rotation',
$md$## Basic rules

A good rotation alternates between **broadleaf crops** (rapeseed, potatoes, legumes) and **cereals** (wheat, barley, maize).

- At least 4 years between rapeseed or potato crops
- Legumes supply nitrogen to the following crop

> Rule of thumb: never grow the same crop twice in a row on the same plot.
$md$, user_id, now() - interval '30 days');

  -- 4. Crops, German only (tests the fallback to de)
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'published', 'public', user_id, farm_id, cat_crops, now() - interval '15 days', now() - interval '15 days');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Kartoffeln vorkeimen',
$md$Vorgekeimte Kartoffeln laufen schneller auf und können früher geerntet werden, was das Risiko von Krautfäule senkt.

Die Knollen etwa **4–6 Wochen vor dem Pflanzen** hell und bei 10–15 °C in flachen Kisten auslegen. Die Keime sollen kurz, kräftig und grün bleiben.
$md$, user_id, now() - interval '15 days');

  -- 5. Grassland
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'published', 'public', user_id, farm_id, cat_grassland, now() - interval '90 days', now() - interval '45 days');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Umtriebsweide richtig führen',
$md$Bei der Umtriebsweide wird die Fläche in Koppeln eingeteilt, die nacheinander beweidet werden. So kann sich das Gras zwischen den Durchgängen erholen.

1. Auftrieb bei etwa 15–20 cm Aufwuchshöhe
2. Abtrieb bei 5–7 cm Resthöhe
3. Ruhezeit je nach Witterung 3–6 Wochen

Kurze Besatzzeiten (1–3 Tage) unterbrechen auch den Entwicklungszyklus der Magen-Darm-Würmer.
$md$, user_id, now() - interval '45 days'),
  (gen_random_uuid(), entry_id, 'en', 'Running a rotational grazing system',
$md$In rotational grazing the area is divided into paddocks that are grazed one after another, so the sward can recover between rounds.

1. Turn in at about 15–20 cm sward height
2. Move on at 5–7 cm residual height
3. Rest period of 3–6 weeks depending on the weather
$md$, user_id, now() - interval '45 days');

  -- 6. Grassland
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'published', 'public', user_id, farm_id, cat_grassland, now() - interval '25 days', now() - interval '8 days');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Blacken bekämpfen',
$md$Die Blacke (*Rumex obtusifolius*) breitet sich auf nährstoffreichen, lückigen Wiesen stark aus.

- Einzelpflanzen mit dem Blackeneisen samt Wurzel ausstechen
- Lücken sofort nachsäen
- Nicht absamen lassen: eine Pflanze bildet bis zu 60 000 Samen
$md$, user_id, now() - interval '8 days'),
  (gen_random_uuid(), entry_id, 'en', 'Controlling broad-leaved dock',
$md$Broad-leaved dock (*Rumex obtusifolius*) spreads quickly in nutrient-rich, patchy meadows.

- Dig out single plants with a dock lifter, including the root
- Reseed gaps right away
- Don't let it go to seed: one plant produces up to 60,000 seeds
$md$, user_id, now() - interval '8 days');

  -- 7. Private draft
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'draft', 'private', user_id, farm_id, cat_animals, now() - interval '2 days', now() - interval '1 day');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Unser Ablauf beim Gitzi-Enthornen',
$md$Notizen für uns: Enthornen zwischen dem **3. und 10. Lebenstag**, nur mit Schmerzmittel und Betäubung durch den Tierarzt.

- Termin mit Tierarzt früh vereinbaren
- Gitzi danach warm halten und beobachten
$md$, user_id, now() - interval '1 day');

  -- 8. Private draft, no body yet (tests the empty excerpt)
  entry_id := gen_random_uuid();
  INSERT INTO wiki_entries (id, status, visibility, created_by, farm_id, category_id, created_at, updated_at)
  VALUES (entry_id, 'draft', 'private', user_id, farm_id, cat_crops, now() - interval '1 day', now() - interval '1 day');
  INSERT INTO wiki_entry_translations (id, entry_id, locale, title, body, updated_by, updated_at) VALUES
  (gen_random_uuid(), entry_id, 'de', 'Saatgut-Bestellung nächstes Jahr', '', user_id, now() - interval '1 day');
END $$;

