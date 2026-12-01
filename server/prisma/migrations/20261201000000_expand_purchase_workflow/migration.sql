-- Expand purchases into draft/order/partial receipt workflow while retaining
-- existing pending purchase orders as ordered orders.
CREATE TYPE "PurchaseStatus_new" AS ENUM (
  'DRAFT',
  'ORDERED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED'
);

ALTER TABLE "Purchase" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Purchase"
  ALTER COLUMN "status" TYPE "PurchaseStatus_new"
  USING (
    CASE "status"::text
      WHEN 'PENDING' THEN 'ORDERED'
      ELSE "status"::text
    END
  )::"PurchaseStatus_new";
DROP TYPE "PurchaseStatus";
ALTER TYPE "PurchaseStatus_new" RENAME TO "PurchaseStatus";
ALTER TABLE "Purchase" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

CREATE TYPE "PurchasePaymentStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID');

ALTER TABLE "Purchase"
  ADD COLUMN "orderDate" TIMESTAMP(3),
  ADD COLUMN "expectedDelivery" TIMESTAMP(3),
  ADD COLUMN "supplierInvoiceNo" TEXT,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "discountTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "taxTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "receivedTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "amountPaid" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "paymentStatus" "PurchasePaymentStatus" NOT NULL DEFAULT 'UNPAID';

UPDATE "Purchase" SET "orderDate" = "createdAt";
UPDATE "Purchase" SET "receivedTotal" = "total" WHERE "status" = 'RECEIVED';
ALTER TABLE "Purchase" ALTER COLUMN "orderDate" SET NOT NULL;
ALTER TABLE "Purchase" ALTER COLUMN "orderDate" SET DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "PurchaseItem"
  ADD COLUMN "freeQuantity" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "receivedQuantity" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "receivedFreeQuantity" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "purchaseUnit" TEXT NOT NULL DEFAULT 'unit',
  ADD COLUMN "conversionFactor" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0;

ALTER TABLE "PurchaseItem" ALTER COLUMN "batchNo" DROP NOT NULL;
ALTER TABLE "PurchaseItem" ALTER COLUMN "expiryDate" DROP NOT NULL;

UPDATE "PurchaseItem" AS pi
SET
  "purchaseUnit" = COALESCE(NULLIF(m."packUnit", ''), NULLIF(m."unit", ''), 'unit'),
  "conversionFactor" = CASE
    WHEN NULLIF(m."packUnit", '') IS NOT NULL THEN GREATEST(m."unitsPerPack", 1)
    ELSE 1
  END,
  "receivedQuantity" = CASE WHEN p."status" = 'RECEIVED' THEN pi."quantity" ELSE 0 END
FROM "Medicine" AS m, "Purchase" AS p
WHERE pi."medicineId" = m."id" AND pi."purchaseId" = p."id";

CREATE TABLE "MedicinePackLevel" (
  "id" TEXT NOT NULL,
  "medicineId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "conversionFactor" INTEGER NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MedicinePackLevel_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MedicinePackLevel_medicineId_name_key" ON "MedicinePackLevel"("medicineId", "name");
CREATE INDEX "MedicinePackLevel_medicineId_idx" ON "MedicinePackLevel"("medicineId");
ALTER TABLE "MedicinePackLevel"
  ADD CONSTRAINT "MedicinePackLevel_medicineId_fkey"
  FOREIGN KEY ("medicineId") REFERENCES "Medicine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "MedicinePackLevel" ("id", "medicineId", "name", "conversionFactor", "isActive", "createdAt", "updatedAt")
SELECT
  'mpl_' || md5(m."id" || ':' || m."packUnit"),
  m."id",
  m."packUnit",
  GREATEST(m."unitsPerPack", 1),
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "Medicine" AS m
WHERE NULLIF(m."packUnit", '') IS NOT NULL
ON CONFLICT ("medicineId", "name") DO NOTHING;

ALTER TABLE "Batch" ADD COLUMN "costPerBaseUnit" DECIMAL(12,4) NOT NULL DEFAULT 0;
UPDATE "Batch" AS b SET "costPerBaseUnit" = m."purchasePrice" FROM "Medicine" AS m WHERE b."medicineId" = m."id";

ALTER TABLE "SaleItem" ADD COLUMN "costOfGoods" DECIMAL(12,2) NOT NULL DEFAULT 0;
UPDATE "SaleItem" AS si
SET "costOfGoods" = m."purchasePrice" * si."quantity" * CASE WHEN si."saleUnit" = 'PACK' THEN si."unitsPerPack" ELSE 1 END
FROM "Medicine" AS m
WHERE si."medicineId" = m."id";

CREATE TABLE "PurchaseReceipt" (
  "id" TEXT NOT NULL,
  "purchaseId" TEXT NOT NULL,
  "receivedById" TEXT NOT NULL,
  "note" TEXT,
  "subtotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "discountTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "reversedAt" TIMESTAMP(3),
  "reversedById" TEXT,
  "reversalReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchaseReceipt_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PurchaseReceipt_purchaseId_idx" ON "PurchaseReceipt"("purchaseId");
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceipt" ADD CONSTRAINT "PurchaseReceipt_receivedById_fkey"
  FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PurchaseReceiptItem" (
  "id" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "purchaseItemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "freeQuantity" INTEGER NOT NULL DEFAULT 0,
  "conversionFactor" INTEGER NOT NULL,
  "baseQuantity" INTEGER NOT NULL,
  "unitCost" DECIMAL(12,2) NOT NULL,
  "costPerBaseUnit" DECIMAL(12,4) NOT NULL,
  "discountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "lineTotal" DECIMAL(12,2) NOT NULL,
  "batchNo" TEXT NOT NULL,
  "expiryDate" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PurchaseReceiptItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PurchaseReceiptItem_receiptId_idx" ON "PurchaseReceiptItem"("receiptId");
CREATE INDEX "PurchaseReceiptItem_purchaseItemId_idx" ON "PurchaseReceiptItem"("purchaseItemId");
CREATE INDEX "PurchaseReceiptItem_batchId_idx" ON "PurchaseReceiptItem"("batchId");
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_receiptId_fkey"
  FOREIGN KEY ("receiptId") REFERENCES "PurchaseReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_purchaseItemId_fkey"
  FOREIGN KEY ("purchaseItemId") REFERENCES "PurchaseItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptItem" ADD CONSTRAINT "PurchaseReceiptItem_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PurchasePayment" (
  "id" TEXT NOT NULL,
  "purchaseId" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "note" TEXT,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchasePayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PurchasePayment_purchaseId_idx" ON "PurchasePayment"("purchaseId");
ALTER TABLE "PurchasePayment" ADD CONSTRAINT "PurchasePayment_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchasePayment" ADD CONSTRAINT "PurchasePayment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PurchaseAuditLog" (
  "id" TEXT NOT NULL,
  "purchaseId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PurchaseAuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PurchaseAuditLog_purchaseId_createdAt_idx" ON "PurchaseAuditLog"("purchaseId", "createdAt");
ALTER TABLE "PurchaseAuditLog" ADD CONSTRAINT "PurchaseAuditLog_purchaseId_fkey"
  FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseAuditLog" ADD CONSTRAINT "PurchaseAuditLog_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MedicinePriceHistory" (
  "id" TEXT NOT NULL,
  "medicineId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "oldSellingPrice" DECIMAL(12,2) NOT NULL,
  "newSellingPrice" DECIMAL(12,2) NOT NULL,
  "oldPackSellingPrice" DECIMAL(12,2),
  "newPackSellingPrice" DECIMAL(12,2),
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MedicinePriceHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MedicinePriceHistory_medicineId_createdAt_idx" ON "MedicinePriceHistory"("medicineId", "createdAt");
ALTER TABLE "MedicinePriceHistory" ADD CONSTRAINT "MedicinePriceHistory_medicineId_fkey"
  FOREIGN KEY ("medicineId") REFERENCES "Medicine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MedicinePriceHistory" ADD CONSTRAINT "MedicinePriceHistory_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
