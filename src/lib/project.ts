import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";

/** Panelin ölçtüğü site. Kurulumda `npm run db:seed` ile oluşturulur. */
export const PRIMARY_PROJECT_SLUG = "bifire";

export const getProject = cache(async () => {
  const project = await prisma.project.findUnique({ where: { slug: PRIMARY_PROJECT_SLUG } });
  if (!project) throw new Error("Proje kaydı yok. Kurulum için `npm run db:seed` çalıştırın.");
  return project;
});
