/**
 * Hosted / production pilot seed (plain JS — no tsx).
 * Creates clearly fake farm & herd sample rows only.
 * Never embeds password hashes or buyer/customer contact data in source.
 * Operator user is created only when PILOT_PASSWORD is set at runtime.
 */
import { createRequire } from "node:module";

// Capture before PrismaClient loads a local .env (hosted has no .env).
const pilotPasswordAtStart = process.env.PILOT_PASSWORD?.trim() || "";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  const farmCount = await prisma.farm.count();
  if (farmCount > 0) {
    console.log("[seed-pilot-runtime] farms already present — skipping sample data");
    return;
  }

  console.log("[seed-pilot-runtime] seeding minimal fake pilot farms/herd");

  const meadow = await prisma.farm.create({
    data: {
      name: "Sample Meadow Farm",
      slug: "sample-meadow-farm",
      city: "Sampleville",
      county: "Demo",
      state: "IN",
      pickupAddress: "100 Sample Road",
      tagline: "Demo cattle & hogs for the pilot storefront",
      about:
        "Fictional sample farm used only for storefront demos. Not a real business or address.",
    },
  });

  const creek = await prisma.farm.create({
    data: {
      name: "Sample Creek Farm",
      slug: "sample-creek-farm",
      city: "Exampleton",
      county: "Demo",
      state: "IN",
      pickupAddress: "200 Example Lane",
      tagline: "Demo sheep packages for the pilot storefront",
      about: "Fictional sample farm for pilot UX only.",
    },
  });

  const meadowLot = await prisma.lot.create({
    data: { name: "Demo Pasture A", farmId: meadow.id, species: "CATTLE" },
  });
  const hogLot = await prisma.lot.create({
    data: { name: "Demo Hog Pen", farmId: meadow.id, species: "HOGS" },
  });
  const creekLot = await prisma.lot.create({
    data: { name: "Demo Pasture B", farmId: creek.id, species: "SHEEP" },
  });

  const shareSteer = await prisma.animal.create({
    data: {
      farmId: meadow.id,
      lotId: meadowLot.id,
      tag: "SAMPLE-STEER-1",
      species: "CATTLE",
      sex: "steer",
      sexEnum: "CASTRATE",
      animalClass: "STEER",
      status: "ON_FARM",
      salePath: "CUSTOM_EXEMPT_SHARE",
      listedForShare: true,
      sharePriceCents: 160000,
      publicBlurb: "Sample live-share listing for the pilot storefront (fictional animal).",
      statusHistory: { create: { toStatus: "ON_FARM", notes: "Runtime sample seed" } },
    },
  });

  const hogForCuts = await prisma.animal.create({
    data: {
      farmId: meadow.id,
      lotId: hogLot.id,
      tag: "SAMPLE-HOG-1",
      species: "HOGS",
      sex: "barrow",
      sexEnum: "CASTRATE",
      animalClass: "BARROW",
      status: "IN_FREEZER",
      salePath: "INSPECTED_RETAIL",
      listedForShare: false,
      publicBlurb: "Sample retail source animal (fictional).",
      statusHistory: { create: { toStatus: "IN_FREEZER", notes: "Runtime sample seed" } },
    },
  });

  const sheep = await prisma.animal.create({
    data: {
      farmId: creek.id,
      lotId: creekLot.id,
      tag: "SAMPLE-EWE-1",
      species: "SHEEP",
      sex: "ewe",
      sexEnum: "FEMALE",
      animalClass: "EWE",
      status: "IN_FREEZER",
      salePath: "INSPECTED_RETAIL",
      listedForShare: false,
      publicBlurb: "Sample sheep retail source (fictional).",
      statusHistory: { create: { toStatus: "IN_FREEZER", notes: "Runtime sample seed" } },
    },
  });

  await prisma.freezerPackage.createMany({
    data: [
      {
        farmId: meadow.id,
        animalId: hogForCuts.id,
        cutName: "Sample ground pork",
        weightLbs: 2.5,
        priceCents: 1800,
        status: "AVAILABLE",
        inspectionPath: "INSPECTED_RETAIL",
      },
      {
        farmId: meadow.id,
        animalId: hogForCuts.id,
        cutName: "Sample pork chops",
        weightLbs: 3.0,
        priceCents: 2400,
        status: "AVAILABLE",
        inspectionPath: "INSPECTED_RETAIL",
      },
      {
        farmId: creek.id,
        animalId: sheep.id,
        cutName: "Sample ground lamb",
        weightLbs: 2.0,
        priceCents: 2200,
        status: "AVAILABLE",
        inspectionPath: "INSPECTED_RETAIL",
      },
    ],
  });

  void shareSteer;

  if (pilotPasswordAtStart) {
    const passwordHash = await bcrypt.hash(pilotPasswordAtStart, 10);
    const ops = await prisma.user.create({
      data: {
        email: "nathan@herd2home.local",
        name: "Pilot Operator",
        passwordHash,
      },
    });
    await prisma.farmMembership.createMany({
      data: [
        { userId: ops.id, farmId: meadow.id, role: "owner" },
        { userId: ops.id, farmId: creek.id, role: "owner" },
      ],
    });
    console.log("[seed-pilot-runtime] created operator nathan@herd2home.local from PILOT_PASSWORD");
  } else {
    console.log("[seed-pilot-runtime] PILOT_PASSWORD unset — no operator user created");
  }

  console.log(
    "[seed-pilot-runtime] done. Shop examples: /shop/sample-meadow-farm · /shop/sample-creek-farm",
  );
}

main()
  .catch((err) => {
    console.error("[seed-pilot-runtime] failed", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
