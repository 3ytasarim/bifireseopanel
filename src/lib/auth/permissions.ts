import type { Role } from "@prisma/client";

export class ForbiddenError extends Error {
  constructor(message = "Bu işlem için yetkiniz yok.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Yönetici",
  VIEWER: "Salt okur",
};

export const ROLE_HINT: Record<Role, string> = {
  ADMIN: "Tüm ekranlar, ayarlar, entegrasyonlar, kullanıcılar ve ücretli işlemler.",
  VIEWER: "Panel ve raporları görüntüler; hiçbir ayarı değiştiremez.",
};
