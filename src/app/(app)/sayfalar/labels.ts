import type { PageStatus, PlanStage } from "@prisma/client";
import type { Tone } from "@/components/ui/primitives";

export const STATUS_VIEW: Record<PageStatus, [string, Tone]> = {
  PUBLISHED: ["Yayında", "success"],
  DRAFT: ["Yazıldı · yayında değil", "info"],
  REMOVED: ["Kaldırıldı", "neutral"],
};

export const STAGE_TONE: Record<PlanStage, Tone> = {
  PLANNED: "neutral",
  WRITTEN: "info",
  PUBLISHED: "accent",
  INDEXED: "success",
  TRAFFIC: "success",
};
