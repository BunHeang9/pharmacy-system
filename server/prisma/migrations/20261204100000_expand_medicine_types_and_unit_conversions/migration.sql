ALTER TABLE "MedicineType" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'FORM';
DROP INDEX "MedicineType_name_key";
CREATE UNIQUE INDEX "MedicineType_name_kind_key" ON "MedicineType"("name", "kind");
ALTER TABLE "Medicine" ADD COLUMN "medicineClass" TEXT;

INSERT INTO "MedicineType" ("id", "name", "kind", "updatedAt") VALUES
  ('class_otc', 'OTC', 'CLASSIFICATION', CURRENT_TIMESTAMP),
  ('class_prescription', 'Prescription', 'CLASSIFICATION', CURRENT_TIMESTAMP)
ON CONFLICT ("name", "kind") DO NOTHING;

INSERT INTO "MedicineType" ("id", "name", "kind", "updatedAt") VALUES
  ('type_ointment', 'Ointment', 'FORM', CURRENT_TIMESTAMP)
ON CONFLICT ("name", "kind") DO NOTHING;
INSERT INTO "Unit" ("id", "name", "updatedAt")
SELECT 'unit_' || md5(trim("name")), trim("name"), CURRENT_TIMESTAMP
FROM "MedicinePackLevel"
WHERE trim("name") <> ''
ON CONFLICT ("name") DO NOTHING;