BEGIN;
-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Farm" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "county" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'IN',
    "pickupAddress" TEXT,
    "tagline" TEXT,
    "about" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FarmMembership" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'owner',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FarmMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FarmMembership_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Lot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "species" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Lot_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MedicineProduct" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultMeatWithdrawalDays" INTEGER,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MedicineProduct_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Animal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "lotId" TEXT,
    "tag" TEXT NOT NULL,
    "name" TEXT,
    "eid" TEXT,
    "species" TEXT NOT NULL,
    "sex" TEXT NOT NULL,
    "sexEnum" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "animalClass" TEXT NOT NULL DEFAULT 'OTHER',
    "breed" TEXT,
    "colorMarkings" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ON_FARM',
    "birthOrAcquired" DATETIME,
    "notes" TEXT,
    "damId" TEXT,
    "sireId" TEXT,
    "sireName" TEXT,
    "availableForSale" BOOLEAN NOT NULL DEFAULT false,
    "salePath" TEXT NOT NULL DEFAULT 'NONE',
    "listedAt" DATETIME,
    "unlistedAt" DATETIME,
    "targetReadyDate" DATETIME,
    "publicBlurb" TEXT,
    "sharePortion" TEXT,
    "shareSlots" INTEGER,
    "listedForShare" BOOLEAN NOT NULL DEFAULT false,
    "sharePriceCents" INTEGER,
    "mortalityReason" TEXT,
    "mortalityAt" DATETIME,
    "purchasePriceCents" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Animal_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Animal_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Animal_damId_fkey" FOREIGN KEY ("damId") REFERENCES "Animal" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Animal_sireId_fkey" FOREIGN KEY ("sireId") REFERENCES "Animal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CostEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "lotId" TEXT,
    "category" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "incurredAt" DATETIME NOT NULL,
    "periodStart" DATETIME,
    "periodEnd" DATETIME,
    "description" TEXT,
    "allocationMethod" TEXT NOT NULL DEFAULT 'EQUAL_PER_HEAD',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CostEntry_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CostEntry_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CostAllocation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "costEntryId" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "shareRatio" REAL NOT NULL,
    "notes" TEXT,
    CONSTRAINT "CostAllocation_costEntryId_fkey" FOREIGN KEY ("costEntryId") REFERENCES "CostEntry" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CostAllocation_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AnimalStatusHistory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "animalId" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "changedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    CONSTRAINT "AnimalStatusHistory_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WeightEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "animalId" TEXT NOT NULL,
    "weighedAt" DATETIME NOT NULL,
    "weightLb" REAL NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PERIODIC',
    "source" TEXT NOT NULL DEFAULT 'SCALE',
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WeightEvent_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "HealthEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "animalId" TEXT NOT NULL,
    "eventAt" DATETIME NOT NULL,
    "type" TEXT NOT NULL,
    "productName" TEXT,
    "medicineProductId" TEXT,
    "dose" TEXT,
    "route" TEXT,
    "lotBatch" TEXT,
    "administeredBy" TEXT,
    "vetName" TEXT,
    "costCents" INTEGER,
    "meatWithdrawalEndsAt" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HealthEvent_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HealthEvent_medicineProductId_fkey" FOREIGN KEY ("medicineProductId") REFERENCES "MedicineProduct" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BreedingEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "femaleId" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'NATURAL',
    "sireId" TEXT,
    "sireName" TEXT,
    "exposureStart" DATETIME,
    "exposureEnd" DATETIME,
    "aiDate" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BreedingEvent_femaleId_fkey" FOREIGN KEY ("femaleId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BreedingEvent_sireId_fkey" FOREIGN KEY ("sireId") REFERENCES "Animal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Pregnancy" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "femaleId" TEXT NOT NULL,
    "breedingEventId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'BRED',
    "breedDate" DATETIME,
    "dueDate" DATETIME,
    "checkDate" DATETIME,
    "checkResult" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Pregnancy_femaleId_fkey" FOREIGN KEY ("femaleId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Pregnancy_breedingEventId_fkey" FOREIGN KEY ("breedingEventId") REFERENCES "BreedingEvent" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AnimalShareSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "animalId" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "portion" TEXT NOT NULL DEFAULT 'HALF',
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AnimalShareSlot_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Butcher" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'IN',
    "phone" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Butcher_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ButcherPriceItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "butcherId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'lb',
    "priceCents" INTEGER NOT NULL,
    CONSTRAINT "ButcherPriceItem_butcherId_fkey" FOREIGN KEY ("butcherId") REFERENCES "Butcher" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProcessorJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "butcherId" TEXT,
    "scheduledDate" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "notes" TEXT,
    "hangingWeight" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProcessorJob_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProcessorJob_butcherId_fkey" FOREIGN KEY ("butcherId") REFERENCES "Butcher" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProcessorJobAnimal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    CONSTRAINT "ProcessorJobAnimal_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProcessorJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ProcessorJobAnimal_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CutSheet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "species" TEXT NOT NULL,
    "templateJson" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CutSheet_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProcessorJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FreezerPackage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "animalId" TEXT,
    "cutName" TEXT NOT NULL,
    "weightLbs" REAL NOT NULL,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "inspectionPath" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FreezerPackage_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FreezerPackage_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "BuyerOrder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "accessToken" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "butcherId" TEXT,
    "buyerName" TEXT NOT NULL,
    "buyerEmail" TEXT,
    "buyerPhone" TEXT,
    "smsOptIn" BOOLEAN NOT NULL DEFAULT false,
    "pickupDate" DATETIME,
    "pickupWindowNotes" TEXT,
    "checkoutMode" TEXT NOT NULL,
    "pickupType" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "stripePaymentIntentId" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BuyerOrder_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BuyerOrder_butcherId_fkey" FOREIGN KEY ("butcherId") REFERENCES "Butcher" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FarmSmsTemplate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "farmId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FarmSmsTemplate_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SmsOptOut" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "phoneE164" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OrderSmsEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "toPhone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "twilioSid" TEXT,
    "errorMessage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderSmsEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BuyerOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "packageId" TEXT,
    "label" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BuyerOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OrderItem_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "FreezerPackage" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShareOwner" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "animalId" TEXT,
    "name" TEXT NOT NULL,
    "sharePct" REAL NOT NULL DEFAULT 100,
    CONSTRAINT "ShareOwner_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BuyerOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ShareOwner_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Farm_slug_key" ON "Farm"("slug");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FarmMembership_userId_farmId_key" ON "FarmMembership"("userId", "farmId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Animal_farmId_status_idx" ON "Animal"("farmId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Animal_farmId_species_idx" ON "Animal"("farmId", "species");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Animal_farmId_eid_idx" ON "Animal"("farmId", "eid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Animal_farmId_availableForSale_idx" ON "Animal"("farmId", "availableForSale");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Animal_farmId_tag_key" ON "Animal"("farmId", "tag");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CostEntry_farmId_incurredAt_idx" ON "CostEntry"("farmId", "incurredAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CostEntry_lotId_idx" ON "CostEntry"("lotId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CostEntry_category_idx" ON "CostEntry"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CostAllocation_animalId_idx" ON "CostAllocation"("animalId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CostAllocation_costEntryId_animalId_key" ON "CostAllocation"("costEntryId", "animalId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AnimalStatusHistory_animalId_changedAt_idx" ON "AnimalStatusHistory"("animalId", "changedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WeightEvent_animalId_weighedAt_idx" ON "WeightEvent"("animalId", "weighedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HealthEvent_animalId_eventAt_idx" ON "HealthEvent"("animalId", "eventAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "HealthEvent_meatWithdrawalEndsAt_idx" ON "HealthEvent"("meatWithdrawalEndsAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "BreedingEvent_femaleId_idx" ON "BreedingEvent"("femaleId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Pregnancy_breedingEventId_key" ON "Pregnancy"("breedingEventId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Pregnancy_femaleId_dueDate_idx" ON "Pregnancy"("femaleId", "dueDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Pregnancy_dueDate_idx" ON "Pregnancy"("dueDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AnimalShareSlot_animalId_idx" ON "AnimalShareSlot"("animalId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ProcessorJobAnimal_jobId_animalId_key" ON "ProcessorJobAnimal"("jobId", "animalId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CutSheet_jobId_key" ON "CutSheet"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "BuyerOrder_accessToken_key" ON "BuyerOrder"("accessToken");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FarmSmsTemplate_farmId_kind_key" ON "FarmSmsTemplate"("farmId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SmsOptOut_phoneE164_key" ON "SmsOptOut"("phoneE164");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OrderSmsEvent_orderId_kind_idx" ON "OrderSmsEvent"("orderId", "kind");
COMMIT;
