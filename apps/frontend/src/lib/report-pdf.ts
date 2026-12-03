import { ratingAnalysisText, ratingScoreValue } from "@hr/contracts";
import type { Content, ContentTable, TableCell, TDocumentDefinitions } from "pdfmake/interfaces.js";
import { reportStatusLabel, type GuestReport } from "./report-export.js";
import { candidateFileName, candidateName, categoryLabels, criterionStatuses, formatScore, rankedCandidates, requirementRows, type Evaluation } from "./report-view.js";

const colors = { text: "#152239", muted: "#65748a", blue: "#075fc4", border: "#dfe6f0", success: "#087252", warning: "#976310", danger: "#b2324d" };

function evaluationContent(evaluation: Evaluation, index: number, count: number): Content[] {
  const score = ratingScoreValue(evaluation), analysis = ratingAnalysisText(evaluation), rows = requirementRows(evaluation);
  const content: Content[] = [
    { text: `${count > 1 ? `Оценка ${index + 1} из ${count} · ` : ""}Основная оценка: ${score === undefined ? "не определена" : `${formatScore(score)} из 100`}`, style: "evaluationHeading", headlineLevel: 3 },
    { text: analysis.explanation, margin: [0, 0, 0, 10] },
  ];
  if (evaluation.details?.context_truncated) content.push({ text: "Оценён только фрагмент резюме.", color: colors.warning, margin: [0, 0, 0, 10] });
  if (rows.length) {
    const table: ContentTable = {
      fontSize: 8,
      margin: [0, 0, 0, 14],
      table: {
        headerRows: 1,
        widths: [130, 60, 76, "*"],
        // A single long requirement or quotation can span multiple pages.
        dontBreakRows: false,
        body: [
          ["Требование", "Тип", "Оценка", "Подтверждения и подробности"].map(text => ({ text, bold: true, fillColor: "#edf2fa", color: colors.text })),
          ...rows.map((row): TableCell[] => [
            { stack: [{ text: categoryLabels[row.category], color: colors.muted, fontSize: 7, margin: [0, 0, 0, 3] }, { text: row.requirement, bold: true }] },
            { text: row.category === "stop" ? "Стоп-фактор" : row.optional ? "Желательное" : "Основное", color: colors.muted },
            { text: criterionStatuses[row.status], color: row.status === "met" || row.status === "not_triggered" ? colors.success : row.status === "triggered" || row.status === "not_met" ? colors.danger : row.status === "partial" ? colors.warning : colors.muted },
            { stack: [
              ...row.notes.map(text => ({ text, margin: [0, 0, 0, 5] as [number, number, number, number] })),
              ...row.evidence.flatMap(source => [
                { text: `«${source.quote}»`, margin: [0, 0, 0, 3] as [number, number, number, number] },
                { text: `${source.page ? `Страница ${source.page} · ` : ""}Символы ${source.start}–${source.end}`, color: colors.muted, fontSize: 7, margin: [0, 0, 0, 7] as [number, number, number, number] },
              ]),
              ...row.evidence.length ? [] : [{ text: "Подтверждающие цитаты отсутствуют.", color: colors.muted }],
            ] },
          ]),
        ],
      },
      layout: {
        hLineWidth: () => 0.5, vLineWidth: () => 0,
        hLineColor: () => colors.border,
        paddingTop: () => 7, paddingBottom: () => 7,
        paddingLeft: () => 6, paddingRight: () => 6,
      },
    };
    content.push(table);
  } else {
    for (const group of analysis.groups.filter(group => group.text)) content.push(
      { text: group.title, style: "sectionHeading", headlineLevel: 3 },
      { text: group.text, margin: [0, 0, 0, 8] },
    );
    content.push({ text: "Стоп-факторы", style: "sectionHeading", headlineLevel: 3 }, { text: analysis.stops, margin: [0, 0, 0, 14] });
  }
  return content;
}

export function reportPdfDefinition(report: GuestReport): TDocumentDefinitions {
  const content: Content[] = [
    { text: "Отчёт об оценке резюме", style: "title", headlineLevel: 1 },
    ...report.selection_name ? [{ text: report.selection_name, style: "selection" }] : [],
    { text: `Статус: ${reportStatusLabel(report.status)}`, bold: true, margin: [0, 0, 0, 5] },
    { text: `Источников: ${report.source_count} · Кандидатов: ${report.candidate_count} · Готовых оценок: ${report.completed_count}`, margin: [0, 0, 0, 5] },
    { text: `Доступ к отчёту в приложении до ${new Date(report.expires_at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} МСК`, style: "metadata" },
    { text: `ID задачи: ${report.task_id}`, style: "metadata", margin: [0, 0, 0, 16] },
  ];
  rankedCandidates(report).forEach((candidate, index) => {
    content.push({ text: candidateName(candidate.candidate), style: "candidateHeading", headlineLevel: 2, pageBreak: index ? "before" : undefined });
    const filename = candidateFileName(report, candidate);
    if (candidate.candidate.phone) content.push({ text: `Телефон: ${candidate.candidate.phone}`, style: "metadata" });
    if (filename) content.push({ text: `Файл: ${filename}`, style: "metadata" });
    candidate.evaluations.forEach((evaluation, evaluationIndex) => content.push(...evaluationContent(evaluation, evaluationIndex, candidate.evaluations.length)));
  });
  if (!report.results.length) content.push({ text: "Готовые оценки отсутствуют.", color: colors.muted, margin: [0, 8, 0, 12] });
  if (report.errors.length) {
    content.push({ text: "Ошибки обработки", style: "sectionHeading", headlineLevel: 2 });
    report.errors.forEach(error => content.push({ text: `${error.code}: ${error.message}`, color: colors.danger, margin: [0, 4, 0, 4] }, { text: `Файл: ${error.file_id}`, style: "metadata" }));
  }
  return {
    pageSize: "A4", pageMargins: [36, 42, 36, 42],
    info: { title: report.selection_name ? `Оценка кандидатов — ${report.selection_name}` : "Отчёт об оценке резюме", author: "HR DAM", subject: "Результаты анализа резюме" },
    defaultStyle: { font: "Roboto", fontSize: 9, lineHeight: 1.2, color: colors.text },
    styles: {
      title: { fontSize: 21, bold: true, color: colors.blue, margin: [0, 0, 0, 10] },
      selection: { fontSize: 13, bold: true, margin: [0, 0, 0, 12] },
      candidateHeading: { fontSize: 16, bold: true, color: colors.blue, margin: [0, 8, 0, 8] },
      evaluationHeading: { fontSize: 12, bold: true, margin: [0, 12, 0, 8] },
      sectionHeading: { fontSize: 11, bold: true, margin: [0, 8, 0, 6] },
      metadata: { fontSize: 8, color: colors.muted, margin: [0, 0, 0, 5] },
    },
    header: { text: "HR DAM · Оценка кандидатов", color: colors.muted, fontSize: 8, margin: [36, 15, 36, 0] },
    footer: (page, pages) => ({ text: `Страница ${page} из ${pages}`, alignment: "center", color: colors.muted, fontSize: 8, margin: [36, 12, 36, 0] }),
    pageBreakBefore: (node, queries) => Boolean(node.headlineLevel) && queries.getFollowingNodesOnPage().length === 0,
    content,
  };
}

export async function reportPdf(report: GuestReport): Promise<Blob> {
  // Both the renderer and Cyrillic-capable fonts are bundled locally and loaded
  // only when PDF is requested. Report contents never go to an external service.
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import("pdfmake/build/pdfmake.js"), import("pdfmake/build/vfs_fonts.js"),
  ]);
  pdfMake.addVirtualFileSystem(fonts);
  return pdfMake.createPdf(reportPdfDefinition(report)).getBlob();
}
