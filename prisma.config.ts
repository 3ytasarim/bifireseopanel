import "dotenv/config";
import { defineConfig } from "prisma/config";

// Prisma CLI (migrate) doğrudan (pooler'sız) bağlantıyı kullanır; uygulama src/lib/db.ts üzerinden bağlanır.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
});
