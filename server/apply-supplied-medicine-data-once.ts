import { prisma } from './src/prisma'

async function main() {
  const changed = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`
      INSERT INTO "Unit" ("id", "name", "createdAt", "updatedAt")
      VALUES ('unit_strip', 'Strip', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("name") DO NOTHING
    `)
    await tx.$executeRawUnsafe(`
      INSERT INTO "MedicineType" ("id", "name", "kind", "createdAt", "updatedAt")
      VALUES ('type_delayed_release_capsule', 'Delayed-release capsule', 'FORM', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("name", "kind") DO NOTHING
    `)
    const count = await tx.$executeRawUnsafe(`
      WITH updates ("name", "genericName", "strength", "form", "medicineClass", "categoryName", "unit", "brand") AS (
        VALUES
          ('Amlodipine', 'Amlodipine besylate', '5 mg', 'Tablet', NULL, 'Cardiovascular', 'Tablet', NULL),
          ('Amoxicillin', 'Amoxicillin trihydrate', '500 mg', 'Capsule', NULL, 'Antibiotics', 'Capsule', NULL),
          ('Atorvastatin', 'Atorvastatin calcium', '20 mg', 'Tablet', NULL, 'Cardiovascular', 'Tablet', NULL),
          ('Cetirizine HCl', 'Cetirizine hydrochloride', '10 mg', 'Tablet', NULL, 'Allergy', 'Tablet', NULL),
          ('Ibuprofen', 'Ibuprofen', '400 mg', 'Tablet', NULL, 'Pain Relief', 'Tablet', NULL),
          ('Metformin HCl', 'Metformin hydrochloride', '500 mg', 'Tablet', NULL, 'Diabetes', 'Tablet', NULL),
          ('Miracid', 'Omeprazole', '20 mg', 'Delayed-release capsule', NULL, 'Digestive', 'Capsule', 'Miracid'),
          ('Omeprazole', 'Omeprazole', '20 mg', 'Capsule', NULL, 'Digestive', 'Capsule', NULL),
          ('Paracetamol', 'Paracetamol (acetaminophen)', '500 mg', 'Tablet', NULL, 'Pain Relief', 'Tablet', NULL)
      )
      UPDATE "Medicine" AS medicine
      SET "genericName" = updates."genericName",
          "strength" = updates."strength",
          "form" = updates."form",
          "medicineClass" = updates."medicineClass",
          "categoryId" = category."id",
          "unit" = updates."unit",
          "packUnit" = 'Strip',
          "unitsPerPack" = 10,
          "packPurchasePrice" = NULL,
          "packSellingPrice" = medicine."sellingPrice" * 10,
          "brand" = COALESCE(updates."brand", medicine."brand"),
          "updatedAt" = CURRENT_TIMESTAMP
      FROM updates
      JOIN "Category" AS category ON category."name" = updates."categoryName" AND category."isActive" = TRUE
      WHERE medicine."name" = updates."name" AND medicine."isActive" = TRUE
    `)
    if (count !== 9) throw new Error(`Expected to update 9 active medicines, updated ${count}; transaction rolled back`)
    await tx.$executeRawUnsafe(`
      UPDATE "MedicinePackLevel" AS level
      SET "isActive" = FALSE, "updatedAt" = CURRENT_TIMESTAMP
      FROM "Medicine" AS medicine
      WHERE level."medicineId" = medicine."id"
        AND medicine."isActive" = TRUE
        AND medicine."name" IN ('Amlodipine', 'Amoxicillin', 'Atorvastatin', 'Cetirizine HCl', 'Ibuprofen', 'Metformin HCl', 'Miracid', 'Omeprazole', 'Paracetamol')
        AND level."name" <> 'Box'
        AND level."isActive" = TRUE
    `)
    await tx.$executeRawUnsafe(`
      INSERT INTO "MedicinePackLevel" ("id", "medicineId", "name", "conversionFactor", "isActive", "createdAt", "updatedAt")
      SELECT 'mpl_' || md5(medicine."id" || ':Box'), medicine."id", 'Box', 100, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      FROM "Medicine" AS medicine
      WHERE medicine."isActive" = TRUE
        AND medicine."name" IN ('Amlodipine', 'Amoxicillin', 'Atorvastatin', 'Cetirizine HCl', 'Ibuprofen', 'Metformin HCl', 'Miracid', 'Omeprazole', 'Paracetamol')
      ON CONFLICT ("medicineId", "name") DO UPDATE
      SET "conversionFactor" = 100, "isActive" = TRUE, "updatedAt" = CURRENT_TIMESTAMP
    `)
    return count
  })
  console.log(`Updated ${changed} matching medicine records; saved Strip = 10 base units and Box = 100 base units.`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(() => prisma.$disconnect())
