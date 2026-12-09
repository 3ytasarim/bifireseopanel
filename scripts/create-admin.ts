/**
 * İlk yöneticiyi oluşturur ve tek kullanımlık şifre belirleme bağlantısı üretir (7 gün geçerli).
 * Şifre komut satırından ALINMAZ: bağlantı açılıp şifre tarayıcıda belirlenir (kabuk geçmişinde şifre kalmaz).
 *   npm run user:create-admin -- --email ad@alanadi.com --name "Ad Soyad"
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { issueAuthToken } from "@/lib/auth/tokens";
import { normalizeEmail } from "@/lib/normalize";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = normalizeEmail(arg("email"));
  const name = (arg("name") ?? "").trim();
  if (!email || !name) throw new Error('Kullanım: npm run user:create-admin -- --email ad@alanadi.com --name "Ad Soyad"');

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.status === "ACTIVE") throw new Error("Bu e-posta ile aktif bir kullanıcı zaten var. Şifre sıfırlama için girişteki bağlantıyı kullanın.");
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { role: "ADMIN", name } })
    : await prisma.user.create({ data: { email, name, role: "ADMIN", status: "INVITED" } });

  const link = await issueAuthToken(user.id, "INVITE", null);
  await prisma.auditLog.create({ data: { actorId: null, action: "user_invited", entityType: "user", entityId: user.id, summary: "Komut satırından ilk yönetici" } });
  console.log(`Yönetici: ${user.email}\nŞifre belirleme bağlantısı (7 gün, tek kullanımlık):\n${link}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
