import Link from "next/link";
import { Badge } from "@/components/ui/primitives";
import { cellFor, type AnswerLite } from "@/lib/ai/core";

/** Soru × platform hücresi: Kaynak (Bifire kaynak gösterildi) > Anıldı > Yok. Yanıt detayına bağlanır. */
export function AiCell({ answer }: { answer: (AnswerLite & { id: string }) | undefined }) {
  const c = cellFor(answer);
  if (!answer || c === null) return <span className="text-muted">—</span>;
  const badge =
    c === "cited" ? (
      <Badge tone="success">Kaynak</Badge>
    ) : c === "mentioned" ? (
      <Badge tone="info">Anıldı</Badge>
    ) : c === "failed" ? (
      <Badge tone="danger">Hata</Badge>
    ) : (
      <span className="text-[13px] text-muted underline-offset-4 hover:underline">Yok</span>
    );
  return (
    <Link href={`/ai-gorunurlugu/yanit/${answer.id}`} className="inline-flex min-h-11 items-center" aria-label="Yanıtı aç">
      {badge}
    </Link>
  );
}
