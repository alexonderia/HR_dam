import { useState } from "react";
import { CheckCircle2, ChevronDown, CircleHelp, Eye, EyeOff, TriangleAlert, XCircle } from "lucide-react";
import { categoryLabels, criterionStatuses, requirementRows, type Evaluation, type RequirementRow } from "../lib/report-view";
import { Button } from "./ui";
import { RatingAnalysis } from "./RatingAnalysis";

const categories = [
  { id: "all", label: "Все требования" }, { id: "keyword", label: "Навыки" }, { id: "experience", label: "Опыт работы" },
  { id: "education", label: "Образование" }, { id: "stop", label: "Стоп-факторы" },
] as const;

export function RequirementStatus({ status }: { status: RequirementRow["status"] }) {
  const Icon = status === "met" || status === "not_triggered" ? CheckCircle2 : status === "not_met" || status === "triggered" ? XCircle : status === "partial" ? TriangleAlert : CircleHelp;
  return <span className={`report-status report-status--${status}`}><Icon size={15} aria-hidden="true" />{criterionStatuses[status]}</span>;
}

export function ReportRequirements({ rating }: { rating: Evaluation }) {
  const [category, setCategory] = useState<typeof categories[number]["id"]>("all");
  const [kind, setKind] = useState("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const rows = requirementRows(rating);
  if (!rows.length) return <section className="report-panel report-legacy"><h3>Анализ резюме</h3><RatingAnalysis rating={rating} /></section>;
  const section = rows.filter(row => category === "all" || row.category === category);
  const visible = section.filter(row => kind === "all" || (kind === "optional" ? row.optional : !row.optional && row.category !== "stop"));
  const allExpanded = visible.length > 0 && visible.every(row => expanded[row.id]);
  return <section className="report-requirements" aria-label="Оценка по требованиям">
    <div className="report-tabs" role="group" aria-label="Разделы оценки">{categories.map(tab => <Button key={tab.id} secondary aria-pressed={category === tab.id} onClick={() => { setCategory(tab.id); setKind("all"); }}>{tab.label}</Button>)}</div>
    <div className="report-panel report-table-panel">
      <div className="report-table-toolbar"><div className="report-type-filters" role="group" aria-label="Тип требования">
        {[{ id: "all", label: "Все", count: section.length }, { id: "mandatory", label: "Основные", count: section.filter(row => !row.optional && row.category !== "stop").length }, { id: "optional", label: "Желательные", count: section.filter(row => row.optional).length }].map(filter => <Button key={filter.id} secondary aria-pressed={kind === filter.id} onClick={() => setKind(filter.id)}>{filter.label} <span>{filter.count}</span></Button>)}
      </div><Button secondary className="report-disclosures" disabled={!visible.length} onClick={() => setExpanded(current => ({ ...current, ...Object.fromEntries(visible.map(row => [row.id, !allExpanded])) }))}>
        {allExpanded ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}{allExpanded ? "Скрыть подтверждения" : "Показать подтверждения"}
      </Button></div>
      {!visible.length ? <p className="report-empty">В этом разделе требований нет.</p> : <div className="report-table-wrap"><table className="report-table">
        <thead><tr><th scope="col">Требование</th><th scope="col">Тип</th><th scope="col">Оценка</th><th scope="col">Подтверждения и подробности</th></tr></thead>
        <tbody>{visible.map(row => <tr key={row.id}>
          <td data-label="Требование"><span className="sr-only">{categoryLabels[row.category]}: </span><strong>{row.requirement}</strong></td>
          <td data-label="Тип"><span className={`report-type report-type--${row.category === "stop" ? "stop" : row.optional ? "optional" : "mandatory"}`}>{row.category === "stop" ? "Стоп-фактор" : row.optional ? "Желательное" : "Основное"}</span></td>
          <td data-label="Оценка"><RequirementStatus status={row.status} /></td>
          <td data-label="Подтверждения"><details className="report-row-details" open={expanded[row.id] ?? false} onToggle={event => { const open = event.currentTarget.open; setExpanded(current => current[row.id] === open ? current : { ...current, [row.id]: open }); }}>
            <summary><ChevronDown size={15} aria-hidden="true" />{row.evidence.length ? `Подробности · цитат: ${row.evidence.length}` : row.status === "unknown" ? "Что уточнить" : "Подробности"}</summary>
            <div className="report-row-content">{row.notes.map((note, index) => <p key={index}>{note}</p>)}
              {!row.evidence.length && <p>Подтверждающие цитаты отсутствуют.</p>}
              {row.evidence.map((source, index) => <figure key={index}><blockquote>{source.quote}</blockquote><figcaption>{source.page ? `Страница ${source.page} · ` : ""}Символы {source.start}–{source.end}</figcaption></figure>)}
            </div>
          </details></td>
        </tr>)}</tbody>
      </table></div>}
    </div>
  </section>;
}
