CREATE TABLE "MedicineType" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MedicineType_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MedicineType_name_key" ON "MedicineType"("name");

CREATE TABLE "Unit" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Unit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Unit_name_key" ON "Unit"("name");

INSERT INTO "MedicineType" ("id", "name", "updatedAt") VALUES
  ('type_tablet', 'Tablet', CURRENT_TIMESTAMP),
  ('type_capsule', 'Capsule', CURRENT_TIMESTAMP),
  ('type_inhaler', 'Inhaler', CURRENT_TIMESTAMP),
  ('type_syrup', 'Syrup', CURRENT_TIMESTAMP),
  ('type_injection', 'Injection', CURRENT_TIMESTAMP),
  ('type_cream', 'Cream', CURRENT_TIMESTAMP),
  ('type_drops', 'Drops', CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "MedicineType" ("id", "name", "updatedAt")
SELECT 'type_' || md5(trim("form")), trim("form"), CURRENT_TIMESTAMP
FROM "Medicine"
WHERE trim("form") <> ''
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "Unit" ("id", "name", "updatedAt")
SELECT 'unit_' || md5(unit_name), unit_name, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT trim(value) AS unit_name
  FROM "Medicine",
  LATERAL unnest(ARRAY["unit", "packUnit"]) AS value
  WHERE trim(value) <> ''
) existing_units
ON CONFLICT ("name") DO NOTHING;
INSERT INTO "Unit" ("id", "name", "updatedAt") VALUES
  ('unit_tablet', 'tablet', CURRENT_TIMESTAMP),
  ('unit_capsule', 'capsule', CURRENT_TIMESTAMP),
  ('unit_bottle', 'bottle', CURRENT_TIMESTAMP),
  ('unit_box', 'box', CURRENT_TIMESTAMP),
  ('unit_pack', 'pack', CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;
