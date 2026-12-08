INSERT INTO "MedicineType" ("id", "name", "kind", "createdAt", "updatedAt")
VALUES
  ('class_prescription', 'Prescription', 'CLASSIFICATION', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('class_otc', 'OTC', 'CLASSIFICATION', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('class_household_medicine', 'Household medicine', 'CLASSIFICATION', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("name", "kind") DO NOTHING;
