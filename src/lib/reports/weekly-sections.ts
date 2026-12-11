import { dataStatusSection } from "./data-status";
import type { DocSection } from "./doc";
import { aiWeekSection, backlinkWeekSection } from "./faz3-sections";
import { localProfilesSection } from "./faz4-sections";
import { balanceSection, present, rankingsSection, tasksSection } from "./sections";
import type { WeeklyReport } from "./weekly";

/** Haftalık raporun v2+ bölümleri. Eski raporlarda alanlar yoktur; o bölüm çizilmez ve eski düzen aynen kalır. */
export function weeklyExtraSections(r: WeeklyReport): DocSection[] {
  return present([rankingsSection(r.rankings), backlinkWeekSection(r.backlinks), aiWeekSection(r.ai), localProfilesSection(r.local), tasksSection(r.tasks), balanceSection(r.balance), dataStatusSection(r.sources)]);
}
