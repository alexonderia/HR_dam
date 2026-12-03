import { ratingAnalysisText, ratingScoreValue, type ProcessingResult } from "@hr/contracts";

export interface GuestReport {
  task_id: string;
  selection_name?: string | null;
  status: string;
  source_count: number;
  candidate_count: number;
  completed_count: number;
  expires_at: string;
  files?: { file_id: string; file_name: string; source_file_id?: string | null; pages?: number[] }[];
  results: ({ file_id: string } & Extract<ProcessingResult, { evaluations: unknown }>)[];
  errors: { file_id: string; message: string; code: string }[];
}

export const reportFormats = [
  { id: "html", label: "HTML — полный отчёт" },
  { id: "pdf", label: "PDF — документ" },
  { id: "csv", label: "CSV — таблица для Excel" },
  { id: "json", label: "JSON — исходные данные" },
  { id: "txt", label: "TXT — текстовый отчёт" },
] as const;
export type ReportFormat = typeof reportFormats[number]["id"];

const statuses: Record<string, string> = {
  uploading: "Загрузка не завершена", queued: "В очереди на обработку", processing: "Обработка",
  completed: "Готово", partially_completed: "Готова часть отчёта", failed: "Обработка завершилась ошибкой",
};
export const reportStatusLabel = (status: string) => statuses[status] || status;

function reportRows(report: GuestReport) {
  const bestScore = (result: GuestReport["results"][number]) => Math.max(-1, ...result.evaluations.map(evaluation => evaluation.score));
  return [...report.results].sort((a, b) => bestScore(b) - bestScore(a)).flatMap(result => result.evaluations.map(evaluation => {
    const analysis = ratingAnalysisText(evaluation);
    return {
      name: [result.candidate.last_name, result.candidate.first_name, result.candidate.middle_name].filter(Boolean).join(" ") || "Имя не указано",
      fileId: result.file_id, targetId: evaluation.target_id,
      score: ratingScoreValue(evaluation)?.toLocaleString("ru-RU", { maximumFractionDigits: 2 }) ?? "Оценка не определена",
      explanation: analysis.explanation,
      findings: analysis.groups.filter(group => group.text).map(group => `${group.title}:\n${group.text}`).join("\n\n"),
      stops: analysis.stops,
    };
  }));
}

// Quoting alone does not stop spreadsheet formulas. Prefix dangerous text before
// quoting, including formulas preceded by whitespace and control characters.
function csvCell(value: string) {
  const safe = /^[\s\u0000-\u001f]*[=+@-]/u.test(value) ? "'" + value : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function reportCsv(report: GuestReport) {
  const rows = [
    ["Тип записи", "Кандидат", "Основная оценка", "Обоснование", "Требования и уточнения", "Стоп-факторы", "ID файла", "ID оценки", "Статус отчёта", "ID задачи"],
    ...reportRows(report).map(row => ["Оценка", row.name, row.score, row.explanation, row.findings, row.stops, row.fileId, row.targetId, statuses[report.status] || report.status, report.task_id]),
    ...report.errors.map(error => ["Ошибка", "", "", `${error.code}: ${error.message}`, "", "", error.file_id, "", statuses[report.status] || report.status, report.task_id]),
  ];
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n");
}

export function reportText(report: GuestReport) {
  return [
    "Отчёт об оценке резюме", `Задача: ${report.task_id}`, `Статус: ${statuses[report.status] || report.status}`,
    `Источников: ${report.source_count}. Кандидатов: ${report.candidate_count}. Готовых оценок: ${report.completed_count}.`,
    `Доступно до: ${new Date(report.expires_at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} МСК`,
    ...reportRows(report).map(row => `\n${row.name}\nОсновная оценка: ${row.score}${row.score === "Оценка не определена" ? "" : " из 100"}\nID оценки: ${row.targetId}\n${row.explanation}\n\n${row.findings}\n\nСтоп-факторы:\n${row.stops}`),
    ...report.errors.map(error => `\nОшибка (${error.file_id}, ${error.code}): ${error.message}`),
  ].join("\n");
}

export function reportDataFile(report: GuestReport, format: "csv" | "json" | "txt") {
  if (format === "csv") return { content: reportCsv(report), mime: "text/csv;charset=utf-8" };
  if (format === "txt") return { content: reportText(report), mime: "text/plain;charset=utf-8" };
  return { content: JSON.stringify(report, null, 2), mime: "application/json;charset=utf-8" };
}
