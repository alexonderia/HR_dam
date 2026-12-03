import { formatExperienceDuration, ratingAnalysis, ratingEvidence, ratingScoreValue, type EvidenceDetails } from "@hr/contracts";
import type { GuestReport } from "./report-export.js";

export type CandidateResult = GuestReport["results"][number];
export type Evaluation = CandidateResult["evaluations"][number];
export const candidateName = (candidate: CandidateResult["candidate"]) =>
  [candidate.last_name, candidate.first_name, candidate.middle_name].filter(Boolean).join(" ") || "Имя не указано";

export const primaryEvaluation = (result: CandidateResult) => [...result.evaluations].sort((a, b) => (ratingScoreValue(b) ?? -1) - (ratingScoreValue(a) ?? -1))[0];
export const candidateScore = (result: CandidateResult) => ratingScoreValue(primaryEvaluation(result));
export const rankedCandidates = (report: GuestReport) => [...report.results].sort((a, b) => (candidateScore(b) ?? -1) - (candidateScore(a) ?? -1));
export const scoreTone = (score: number | undefined) => score === undefined ? "neutral" : score >= 75 ? "success" : score >= 45 ? "warning" : "danger";
export const scoreLabel = (score: number | undefined) => score === undefined ? "Без оценки" : score >= 75 ? "Высокий балл" : score >= 45 ? "Средний балл" : "Низкий балл";
export const formatScore = (score: number) => score.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
export const categoryLabels = { education: "Образование", experience: "Опыт", keyword: "Навыки", additional: "Дополнительное требование", stop: "Стоп-факторы" };
export const criterionStatuses = { met: "Подтверждено", partial: "Частично", not_met: "Не соответствует", unknown: "Нужно уточнить", triggered: "Сработал", not_triggered: "Не сработал" };

export interface RequirementRow {
  id: string;
  category: keyof typeof categoryLabels;
  requirement: string;
  optional: boolean;
  status: keyof typeof criterionStatuses;
  notes: string[];
  evidence: EvidenceDetails["criteria"][number]["evidence"];
}

export function requirementRows(rating: Evaluation): RequirementRow[] {
  const analysis = ratingAnalysis(rating);
  if (!analysis.evidence) return [];
  return [
    ...analysis.evidence.criteria.map(criterion => {
      const finding = analysis.groups.flatMap(group => group.items).find(item => item.requirement === criterion.requirement && item.category === categoryLabels[criterion.category]);
      const clarification = analysis.clarifications.find(item => item.id === criterion.id);
      return { id: criterion.id, category: criterion.category, requirement: criterion.requirement, optional: criterion.optional,
        status: criterion.status, evidence: criterion.evidence,
        notes: [...finding?.notes || [], ...clarification ? [clarification.reason + ".", clarification.question] : []] };
    }),
    ...analysis.evidence.stop_factors.map(stop => {
      const clarification = analysis.clarifications.find(item => item.id === stop.id);
      return { id: stop.id, category: "stop" as const, requirement: stop.requirement, optional: false, status: stop.status, evidence: stop.evidence,
        notes: [...stop.penalty ? [`Штраф: −${stop.penalty} баллов.`] : [], ...clarification ? [clarification.reason + ".", clarification.question] : []] };
    }),
  ];
}

export function candidateSummary(rating: Evaluation) {
  const rows = requirementRows(rating), analysis = ratingAnalysis(rating);
  const criteria = rows.filter(row => row.category !== "stop");
  const strengths = criteria.filter(row => row.status === "met");
  const attentionOrder: Partial<Record<RequirementRow["status"], number>> = { triggered: 0, not_met: 1, partial: 2, unknown: 3 };
  const attention = rows.filter(row => attentionOrder[row.status] !== undefined)
    .sort((a, b) => attentionOrder[a.status]! - attentionOrder[b.status]!);
  const experience = analysis.evidence?.criteria.filter(item => item.category === "experience") || [];
  const education = criteria.filter(row => row.category === "education");
  const skills = criteria.filter(row => row.category === "keyword");
  const stops = rows.filter(row => row.category === "stop");
  const confirmed = criteria.filter(row => !row.optional && row.status === "met").length;
  const mandatory = criteria.filter(row => !row.optional).length;
  const triggered = stops.filter(row => row.status === "triggered").length || (!analysis.evidence ? rating.triggered_stop_factors.length : 0);
  const unknown = rows.filter(row => row.status === "unknown").length;
  const mismatch = criteria.filter(row => row.status === "not_met").length;
  return { rows, analysis, strengths, attention, confirmed, mandatory, unknown, triggered, mismatch,
    experience: experience.length === 1 && experience[0].experience_months != null ? formatExperienceDuration(experience[0].experience_months)
      : experience.length ? `${experience.filter(item => item.status === "met").length} из ${experience.length} подтверждено` : "Нет данных",
    education: education.length === 1 ? criterionStatuses[education[0].status] : education.length ? `${education.filter(row => row.status === "met").length} из ${education.length} подтверждено` : "Нет данных",
    skills: skills.length ? `${skills.filter(row => row.status === "met").length} из ${skills.length} подтверждено` : "Нет данных",
    stops: triggered ? `Сработало: ${triggered}` : !analysis.evidence ? "Нет данных" : stops.some(row => row.status === "unknown") ? "Требуют уточнения" : stops.length ? "Не сработали" : "Не заданы",
    nextTitle: triggered || mismatch ? "Проверить несоответствия" : unknown ? "Уточнить сведения" : "Проверить подтверждения",
    nextDescription: triggered || mismatch ? "Проверьте подтверждения по несоответствиям и стоп-факторам перед дальнейшим решением."
      : unknown ? "Соберите недостающие сведения по требованиям, отмеченным для уточнения."
        : "Сопоставьте подтверждения из резюме с задачами вакансии перед дальнейшим решением.",
  };
}

export function candidateFileName(report: GuestReport, candidate: CandidateResult) {
  return report.files?.find(file => file.file_id === candidate.file_id)?.file_name;
}
