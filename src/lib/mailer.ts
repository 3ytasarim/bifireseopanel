import "server-only";
import { env } from "@/lib/env";

/**
 * Sistem e-postası (davet, şifre sıfırlama, ileride rapor ve uyarılar).
 * SMTP_URL yoksa gönderim yapılmaz ve false döner; çağıran taraf bunu kullanıcıya açıkça bildirir.
 */
export function mailConfigured() {
  return Boolean(env().SMTP_URL && env().SMTP_FROM);
}

export type MailAttachment = { filename: string; content: Buffer; contentType?: string };

export async function sendMail(to: string, subject: string, text: string, html?: string, attachments?: MailAttachment[]): Promise<boolean> {
  if (!mailConfigured()) return false;
  const nodemailer = await import("nodemailer");
  const e = env();
  // SMTP_TLS_INSECURE: sertifika doğrulaması kapalı, ama şifresiz bağlantıya asla düşülmez.
  const transport = e.SMTP_TLS_INSECURE
    ? nodemailer.createTransport({ url: e.SMTP_URL, requireTLS: true, tls: { rejectUnauthorized: false } })
    : nodemailer.createTransport(e.SMTP_URL);
  await transport.sendMail({ from: e.SMTP_FROM, to, subject, text, ...(html ? { html } : {}), ...(attachments?.length ? { attachments } : {}) });
  return true;
}
