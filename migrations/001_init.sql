-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Species" AS ENUM ('CATTLE', 'HOGS', 'SHEEP', 'GOATS', 'POULTRY');

-- CreateEnum
CREATE TYPE "AnimalStatus" AS ENUM ('PASTURE', 'ON_FARM', 'RESERVED_SHARE', 'BOOKED_LOCKER', 'BOOKED_AT_LOCKER', 'AT_LOCKER', 'HANGING', 'IN_FREEZER', 'SOLD', 'SOLD_RESERVED', 'DEAD', 'CULLED_OTHER');

-- CreateEnum
CREATE TYPE "AnimalSex" AS ENUM ('MALE', 'FEMALE', 'UNKNOWN', 'CASTRATE');

-- CreateEnum
CREATE TYPE "AnimalClass" AS ENUM ('CALF', 'HEIFER', 'COW', 'BULL', 'STEER', 'PIGLET', 'GILT', 'SOW', 'BARROW', 'BOAR', 'LAMB', 'EWE', 'RAM', 'WETHER', 'KID', 'DOE', 'BUCK', 'CHICK', 'HEN', 'ROOSTER', 'OTHER');

-- CreateEnum
CREATE TYPE "SalePath" AS ENUM ('NONE', 'INSPECTED_RETAIL', 'CUSTOM_EXEMPT_SHARE', 'LIVE_ANIMAL');

-- CreateEnum
CREATE TYPE "SharePortion" AS ENUM ('WHOLE', 'HALF', 'QUARTER');

-- CreateEnum
CREATE TYPE "WeightEventType" AS ENUM ('BIRTH', 'WEAN', 'PERIODIC', 'SALE', 'HANGING', 'OTHER');

-- CreateEnum
CREATE TYPE "WeightSource" AS ENUM ('SCALE', 'ESTIMATE', 'PLANT');

-- CreateEnum
CREATE TYPE "HealthEventType" AS ENUM ('VACCINE', 'TREATMENT', 'PROCEDURE', 'DIAGNOSIS', 'VET_VISIT', 'OBSERVATION');

-- CreateEnum
CREATE TYPE "BreedingMethod" AS ENUM ('NATURAL', 'AI');

-- CreateEnum
CREATE TYPE "PregnancyStatus" AS ENUM ('OPEN', 'BRED', 'CONFIRMED', 'OPEN_AFTER_CHECK', 'CALVED', 'ABORTED');

-- CreateEnum
CREATE TYPE "CheckoutMode" AS ENUM ('INSPECTED_RETAIL', 'CUSTOM_EXEMPT_SHARE');

-- CreateEnum
CREATE TYPE "PickupType" AS ENUM ('FARM', 'BUTCHER');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('DRAFT', 'RESERVED', 'PAID', 'READY_FOR_PICKUP', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'SOLD');

-- CreateEnum
CREATE TYPE "CostCategory" AS ENUM ('HAY', 'FEED', 'VET', 'HAUL', 'PROCESSING', 'OTHER');

-- CreateEnum
CREATE TYPE "CostAllocationMethod" AS ENUM ('EQUAL_PER_HEAD', 'ANIMAL_DAYS', 'WEIGHT_GAIN', 'MANUAL');

-- CreateEnum
CREATE TYPE "SmsTemplateKind" AS ENUM ('READY_FOR_PICKUP', 'DAY_BEFORE');

-- CreateEnum
CREATE TYPE "SmsEventKind" AS ENUM ('READY_FOR_PICKUP', 'DAY_BEFORE');

-- CreateEnum
CREATE TYPE "SmsDeliveryStatus" AS ENUM ('QUEUED_DEV', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Farm" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "county" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'IN',
    "pickupAddress" TEXT,
    "tagline" TEXT,
    "about" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Farm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FarmMembership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'owner',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FarmMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lot" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "species" "Species" NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicineProduct" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultMeatWithdrawalDays" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MedicineProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Animal" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "lotId" TEXT,
    "tag" TEXT NOT NULL,
    "name" TEXT,
    "eid" TEXT,
    "species" "Species" NOT NULL,
    "sex" TEXT NOT NULL,
    "sexEnum" "AnimalSex" NOT NULL DEFAULT 'UNKNOWN',
    "animalClass" "AnimalClass" NOT NULL DEFAULT 'OTHER',
    "breed" TEXT,
    "colorMarkings" TEXT,
    "status" "AnimalStatus" NOT NULL DEFAULT 'ON_FARM',
    "birthOrAcquired" TIMESTAMP(3),
    "notes" TEXT,
    "damId" TEXT,
    "sireId" TEXT,
    "sireName" TEXT,
    "availableForSale" BOOLEAN NOT NULL DEFAULT false,
    "salePath" "SalePath" NOT NULL DEFAULT 'NONE',
    "listedAt" TIMESTAMP(3),
    "unlistedAt" TIMESTAMP(3),
    "targetReadyDate" TIMESTAMP(3),
    "publicBlurb" TEXT,
    "sharePortion" "SharePortion",
    "shareSlots" INTEGER,
    "listedForShare" BOOLEAN NOT NULL DEFAULT false,
    "sharePriceCents" INTEGER,
    "mortalityReason" TEXT,
    "mortalityAt" TIMESTAMP(3),
    "purchasePriceCents" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Animal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostEntry" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "lotId" TEXT,
    "category" "CostCategory" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "incurredAt" TIMESTAMP(3) NOT NULL,
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "description" TEXT,
    "allocationMethod" "CostAllocationMethod" NOT NULL DEFAULT 'EQUAL_PER_HEAD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CostAllocation" (
    "id" TEXT NOT NULL,
    "costEntryId" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "shareRatio" DOUBLE PRECISION NOT NULL,
    "notes" TEXT,

    CONSTRAINT "CostAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnimalStatusHistory" (
    "id" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    "fromStatus" "AnimalStatus",
    "toStatus" "AnimalStatus" NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,

    CONSTRAINT "AnimalStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeightEvent" (
    "id" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    "weighedAt" TIMESTAMP(3) NOT NULL,
    "weightLb" DOUBLE PRECISION NOT NULL,
    "type" "WeightEventType" NOT NULL DEFAULT 'PERIODIC',
    "source" "WeightSource" NOT NULL DEFAULT 'SCALE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeightEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthEvent" (
    "id" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    "eventAt" TIMESTAMP(3) NOT NULL,
    "type" "HealthEventType" NOT NULL,
    "productName" TEXT,
    "medicineProductId" TEXT,
    "dose" TEXT,
    "route" TEXT,
    "lotBatch" TEXT,
    "administeredBy" TEXT,
    "vetName" TEXT,
    "costCents" INTEGER,
    "meatWithdrawalEndsAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BreedingEvent" (
    "id" TEXT NOT NULL,
    "femaleId" TEXT NOT NULL,
    "method" "BreedingMethod" NOT NULL DEFAULT 'NATURAL',
    "sireId" TEXT,
    "sireName" TEXT,
    "exposureStart" TIMESTAMP(3),
    "exposureEnd" TIMESTAMP(3),
    "aiDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BreedingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pregnancy" (
    "id" TEXT NOT NULL,
    "femaleId" TEXT NOT NULL,
    "breedingEventId" TEXT,
    "status" "PregnancyStatus" NOT NULL DEFAULT 'BRED',
    "breedDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "checkDate" TIMESTAMP(3),
    "checkResult" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pregnancy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnimalShareSlot" (
    "id" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "portion" "SharePortion" NOT NULL DEFAULT 'HALF',
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnimalShareSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Butcher" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'IN',
    "phone" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Butcher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ButcherPriceItem" (
    "id" TEXT NOT NULL,
    "butcherId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'lb',
    "priceCents" INTEGER NOT NULL,

    CONSTRAINT "ButcherPriceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessorJob" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "butcherId" TEXT,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "notes" TEXT,
    "hangingWeight" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcessorJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessorJobAnimal" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "animalId" TEXT NOT NULL,

    CONSTRAINT "ProcessorJobAnimal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CutSheet" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "species" "Species" NOT NULL,
    "templateJson" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CutSheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FreezerPackage" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "animalId" TEXT,
    "cutName" TEXT NOT NULL,
    "weightLbs" DOUBLE PRECISION NOT NULL,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "status" "PackageStatus" NOT NULL DEFAULT 'AVAILABLE',
    "inspectionPath" "CheckoutMode" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FreezerPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerOrder" (
    "id" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "butcherId" TEXT,
    "buyerName" TEXT NOT NULL,
    "buyerEmail" TEXT,
    "buyerPhone" TEXT,
    "smsOptIn" BOOLEAN NOT NULL DEFAULT false,
    "pickupDate" TIMESTAMP(3),
    "pickupWindowNotes" TEXT,
    "checkoutMode" "CheckoutMode" NOT NULL,
    "pickupType" "PickupType" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'DRAFT',
    "stripePaymentIntentId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FarmSmsTemplate" (
    "id" TEXT NOT NULL,
    "farmId" TEXT NOT NULL,
    "kind" "SmsTemplateKind" NOT NULL,
    "body" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FarmSmsTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsOptOut" (
    "id" TEXT NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmsOptOut_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderSmsEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" "SmsEventKind" NOT NULL,
    "status" "SmsDeliveryStatus" NOT NULL,
    "toPhone" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "twilioSid" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderSmsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "packageId" TEXT,
    "label" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShareOwner" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "animalId" TEXT,
    "name" TEXT NOT NULL,
    "sharePct" DOUBLE PRECISION NOT NULL DEFAULT 100,

    CONSTRAINT "ShareOwner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Session_token_key" ON "Session"("token");

-- CreateIndex
CREATE UNIQUE INDEX "Farm_slug_key" ON "Farm"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "FarmMembership_userId_farmId_key" ON "FarmMembership"("userId", "farmId");

-- CreateIndex
CREATE INDEX "Animal_farmId_status_idx" ON "Animal"("farmId", "status");

-- CreateIndex
CREATE INDEX "Animal_farmId_species_idx" ON "Animal"("farmId", "species");

-- CreateIndex
CREATE INDEX "Animal_farmId_eid_idx" ON "Animal"("farmId", "eid");

-- CreateIndex
CREATE INDEX "Animal_farmId_availableForSale_idx" ON "Animal"("farmId", "availableForSale");

-- CreateIndex
CREATE UNIQUE INDEX "Animal_farmId_tag_key" ON "Animal"("farmId", "tag");

-- CreateIndex
CREATE INDEX "CostEntry_farmId_incurredAt_idx" ON "CostEntry"("farmId", "incurredAt");

-- CreateIndex
CREATE INDEX "CostEntry_lotId_idx" ON "CostEntry"("lotId");

-- CreateIndex
CREATE INDEX "CostEntry_category_idx" ON "CostEntry"("category");

-- CreateIndex
CREATE INDEX "CostAllocation_animalId_idx" ON "CostAllocation"("animalId");

-- CreateIndex
CREATE UNIQUE INDEX "CostAllocation_costEntryId_animalId_key" ON "CostAllocation"("costEntryId", "animalId");

-- CreateIndex
CREATE INDEX "AnimalStatusHistory_animalId_changedAt_idx" ON "AnimalStatusHistory"("animalId", "changedAt");

-- CreateIndex
CREATE INDEX "WeightEvent_animalId_weighedAt_idx" ON "WeightEvent"("animalId", "weighedAt");

-- CreateIndex
CREATE INDEX "HealthEvent_animalId_eventAt_idx" ON "HealthEvent"("animalId", "eventAt");

-- CreateIndex
CREATE INDEX "HealthEvent_meatWithdrawalEndsAt_idx" ON "HealthEvent"("meatWithdrawalEndsAt");

-- CreateIndex
CREATE INDEX "BreedingEvent_femaleId_idx" ON "BreedingEvent"("femaleId");

-- CreateIndex
CREATE UNIQUE INDEX "Pregnancy_breedingEventId_key" ON "Pregnancy"("breedingEventId");

-- CreateIndex
CREATE INDEX "Pregnancy_femaleId_dueDate_idx" ON "Pregnancy"("femaleId", "dueDate");

-- CreateIndex
CREATE INDEX "Pregnancy_dueDate_idx" ON "Pregnancy"("dueDate");

-- CreateIndex
CREATE INDEX "AnimalShareSlot_animalId_idx" ON "AnimalShareSlot"("animalId");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessorJobAnimal_jobId_animalId_key" ON "ProcessorJobAnimal"("jobId", "animalId");

-- CreateIndex
CREATE UNIQUE INDEX "CutSheet_jobId_key" ON "CutSheet"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerOrder_accessToken_key" ON "BuyerOrder"("accessToken");

-- CreateIndex
CREATE UNIQUE INDEX "FarmSmsTemplate_farmId_kind_key" ON "FarmSmsTemplate"("farmId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "SmsOptOut_phoneE164_key" ON "SmsOptOut"("phoneE164");

-- CreateIndex
CREATE INDEX "OrderSmsEvent_orderId_kind_idx" ON "OrderSmsEvent"("orderId", "kind");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FarmMembership" ADD CONSTRAINT "FarmMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FarmMembership" ADD CONSTRAINT "FarmMembership_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lot" ADD CONSTRAINT "Lot_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicineProduct" ADD CONSTRAINT "MedicineProduct_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Animal" ADD CONSTRAINT "Animal_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Animal" ADD CONSTRAINT "Animal_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Animal" ADD CONSTRAINT "Animal_damId_fkey" FOREIGN KEY ("damId") REFERENCES "Animal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Animal" ADD CONSTRAINT "Animal_sireId_fkey" FOREIGN KEY ("sireId") REFERENCES "Animal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "Lot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostAllocation" ADD CONSTRAINT "CostAllocation_costEntryId_fkey" FOREIGN KEY ("costEntryId") REFERENCES "CostEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostAllocation" ADD CONSTRAINT "CostAllocation_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnimalStatusHistory" ADD CONSTRAINT "AnimalStatusHistory_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeightEvent" ADD CONSTRAINT "WeightEvent_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthEvent" ADD CONSTRAINT "HealthEvent_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthEvent" ADD CONSTRAINT "HealthEvent_medicineProductId_fkey" FOREIGN KEY ("medicineProductId") REFERENCES "MedicineProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreedingEvent" ADD CONSTRAINT "BreedingEvent_femaleId_fkey" FOREIGN KEY ("femaleId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BreedingEvent" ADD CONSTRAINT "BreedingEvent_sireId_fkey" FOREIGN KEY ("sireId") REFERENCES "Animal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pregnancy" ADD CONSTRAINT "Pregnancy_femaleId_fkey" FOREIGN KEY ("femaleId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pregnancy" ADD CONSTRAINT "Pregnancy_breedingEventId_fkey" FOREIGN KEY ("breedingEventId") REFERENCES "BreedingEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnimalShareSlot" ADD CONSTRAINT "AnimalShareSlot_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Butcher" ADD CONSTRAINT "Butcher_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ButcherPriceItem" ADD CONSTRAINT "ButcherPriceItem_butcherId_fkey" FOREIGN KEY ("butcherId") REFERENCES "Butcher"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessorJob" ADD CONSTRAINT "ProcessorJob_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessorJob" ADD CONSTRAINT "ProcessorJob_butcherId_fkey" FOREIGN KEY ("butcherId") REFERENCES "Butcher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessorJobAnimal" ADD CONSTRAINT "ProcessorJobAnimal_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProcessorJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessorJobAnimal" ADD CONSTRAINT "ProcessorJobAnimal_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CutSheet" ADD CONSTRAINT "CutSheet_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ProcessorJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreezerPackage" ADD CONSTRAINT "FreezerPackage_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreezerPackage" ADD CONSTRAINT "FreezerPackage_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerOrder" ADD CONSTRAINT "BuyerOrder_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerOrder" ADD CONSTRAINT "BuyerOrder_butcherId_fkey" FOREIGN KEY ("butcherId") REFERENCES "Butcher"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FarmSmsTemplate" ADD CONSTRAINT "FarmSmsTemplate_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderSmsEvent" ADD CONSTRAINT "OrderSmsEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BuyerOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BuyerOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "FreezerPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareOwner" ADD CONSTRAINT "ShareOwner_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BuyerOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareOwner" ADD CONSTRAINT "ShareOwner_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "Animal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

