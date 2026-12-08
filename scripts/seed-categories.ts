import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const categories = [
  {
    name: "Electronics",
    slug: "electronics",
    description: "Smartphones, computers, cameras and electronic devices.",
  },
  {
    name: "Fashion & Accessories",
    slug: "fashion-accessories",
    description: "Clothing, footwear, watches and accessories.",
  },
  {
    name: "Collectibles",
    slug: "collectibles",
    description: "Rare finds, memorabilia, antiques and collectibles.",
  },
  {
    name: "Home & Living",
    slug: "home-living",
    description: "Furniture, decor, appliances and home essentials.",
  },
  {
    name: "Sports & Outdoors",
    slug: "sports-outdoors",
    description: "Sports equipment, fitness gear and outdoor products.",
  },
  {
    name: "Vehicles",
    slug: "vehicles",
    description: "Cars, motorcycles and vehicle-related items.",
  },
];

async function main() {
  for (const category of categories) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      create: category,
      update: { isActive: true },
    });

    console.log(`Ready: ${category.name}`);
  }

  console.log("\nCategory seeding completed.");
}

main()
  .catch((error) => {
    console.error("Category seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
