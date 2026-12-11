import { redirect } from "next/navigation";

/** Takvim İçerik & Bağlantılar menüsüne taşındı (Faz 5 Adım 4). */
export default function MovedCalendar() {
  redirect("/icerik/takvim");
}
