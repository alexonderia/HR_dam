import { useId } from "react";
import { ChevronRight, Clock3, FileText, FolderClock } from "lucide-react";
import type { SavedReport } from "../lib/guest-cache";

export function SavedReports({ reports, disabled, onSelect }: {
  reports: SavedReport[];
  disabled: boolean;
  onSelect: (entry: SavedReport) => void;
}) {
  const headingId = useId();
  return <section className="saved-reports" aria-labelledby={headingId}>
    <div className="saved-reports-heading">
      <FolderClock size={20} aria-hidden="true" />
      <h2 id={headingId}>Сохранённые отчёты</h2>
      <span className="saved-reports-count" aria-label={`Количество отчётов: ${reports.length}`}>{reports.length}</span>
    </div>
    <p className="saved-reports-description">Доступны только в этом браузере</p>
    <ul className="saved-report-list">
      {reports.map(entry => {
        const name = entry.report.selection_name || "Отчёт об оценке резюме";
        return <li key={entry.task_id}>
          <button className="saved-report-button" type="button" aria-label={name} title={name}
            disabled={disabled} onClick={() => onSelect(entry)}>
            <span className="saved-report-icon"><FileText size={18} aria-hidden="true" /></span>
            <span className="saved-report-content">
              <strong>{name}</strong>
              <span className="saved-report-meta">Кандидатов: {entry.report.candidate_count}</span>
              <span className="saved-report-expiry"><Clock3 size={12} aria-hidden="true" /><time dateTime={entry.report.expires_at}>
                До {new Date(entry.report.expires_at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" })} МСК
              </time></span>
            </span>
            <ChevronRight className="saved-report-chevron" size={16} aria-hidden="true" />
          </button>
        </li>;
      })}
    </ul>
    {disabled && <p className="saved-reports-description">Дождитесь завершения отправки, чтобы открыть отчёт.</p>}
  </section>;
}
