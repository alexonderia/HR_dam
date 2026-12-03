import {requirementListV5 as requirementList} from "@hr/contracts";
import { RequirementPreview } from "../components/RequirementPreview";
import { DataStorageNotice } from "../components/DataStorageNotice";
import { SavedReports } from "../components/SavedReports";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Download, FileText, LoaderCircle, Paperclip, X } from "lucide-react";
import { type AnalysisStatus } from "@hr/contracts";
import { Button, ErrorMessage, Framework, FrameworkSelect, InfoHint, RequiredMark } from "../components/ui";
import { ReportDashboard, ReportDocument } from "../components/ReportDashboard";
import { ApiError, sessionApi } from "../lib/session-api";
import { deleteGuestReport, markGuestReportReceived, savedGuestReport, savedGuestReports, saveGuestReport, type SavedReport } from "../lib/guest-cache";
import { startPolling } from "../lib/polling";
import { downloadReport } from "../lib/report-download";
import { reportFormats, type GuestReport as Report, type ReportFormat } from "../lib/report-export";
import { analysisModels } from "../lib/analysis-models";
import { parseGuestCriteria } from "../lib/guest-criteria";

interface Ticket { id: string; status: "waiting" | "admitted"; position: number }
const complete = (status: string) => ["completed", "partially_completed", "failed"].includes(status);
const statusLabel: Record<string, string> = { uploading: "Загрузка не завершена", queued: "В очереди на обработку", processing: "Обработка", completed: "Готово", partially_completed: "Готова часть отчёта", failed: "Обработка завершилась ошибкой" };
const statusDescription: Record<string, string> = {
  uploading: "Загрузка файлов ещё не завершена.",
  queued: "Ожидаем начала обработки. Результаты появятся здесь автоматически.",
  processing: "Резюме обрабатываются. Готовые оценки добавляются автоматически.",
  completed: "Обработка завершена. Все готовые оценки представлены ниже.",
  partially_completed: "Обработка завершена с ошибками. Готовые оценки доступны ниже.",
  failed: "Можно отправить файлы на обработку заново.",
};
const plural = (count: number, forms: [string, string, string]) => forms[count % 100 >= 11 && count % 100 <= 14 ? 2 : count % 10 === 1 ? 0 : count % 10 >= 2 && count % 10 <= 4 ? 1 : 2];
const guestFields = [
  { key: "education", label: "Образование", hint: ["Нужный уровень, специальность или квалификация.", "Например: «Высшее техническое образование».", "Если требований к образованию нет, укажите основное требование в другом поле."] },
  { key: "experience", label: "Опыт работы", hint: ["Укажите профессию, задачи и минимальный стаж.", "Например: «От 3 лет разработки на Python».", "Общий стаж проверяется отдельно от опыта по профессии."] },
  { key: "keywords", label: "Навыки", hint: ["Навыки, технологии и инструменты для проверки.", "Например: Python, SQL, Docker. До 100 пунктов.", "Запятые разделяют пункты. Если есть точка, точка с запятой или перенос строки, разделение идёт по ним, а запятые внутри пункта сохраняются."] },
  { key: "stop_factors", label: "Стоп-факторы", hint: ["Условия, при которых кандидат не подходит. Например: «Нет обязательного сертификата».", "До 100 пунктов. Запятые разделяют пункты. Если есть точка, точка с запятой или перенос строки, разделение идёт по ним.", "Отсутствие сведений требует уточнения. Стоп-факторы не заменяют основные требования для расчёта оценки."] },
  { key: "comment", label: "Комментарий", hint: ["Дополнительные требования и контекст вакансии.", "Желательные условия помечайте словом «желательно»: они проверяются отдельно и не влияют на основной балл."] },
] as const;
const fileSize = (bytes: number) => bytes < 1024 ? `${bytes} Б` : `${(bytes / (bytes >= 1048576 ? 1048576 : 1024)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} ${bytes >= 1048576 ? "МБ" : "КБ"}`;
export function Guest() {
  const [analysis, setAnalysis] = useState<AnalysisStatus>();
  const [report, setReport] = useState<Report>(), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [history, setHistory] = useState<SavedReport[]>([]);
  const [reportFormat, setReportFormat] = useState<ReportFormat>("html");
  const [modelId, setModelId] = useState("server-default");
  const [stage, setStage] = useState(""), [files, setFiles] = useState<File[]>([]);
  const [values, setValues] = useState({ name: "Подбор кандидатов", education: "", experience: "", keywords: "", stop_factors: "", comment: "" });
  const [taskId, setTaskId] = useState(() => localStorage.getItem("hr_guest_task") || "");
  const mounted = useRef(true), attempt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null), attachmentsId = useId();
  const reportElement = useRef<HTMLElement>(null);
  const refreshHistory = useCallback(async () => { const reports = await savedGuestReports(); if (mounted.current) setHistory(reports); return reports; }, []);
  const acknowledge = useCallback(async (entry: SavedReport) => {
    if (!entry.server_pending) return;
    try {
      await sessionApi(`/guest/tasks/${entry.task_id}/received`, { method: "POST" });
    } catch (error) {
      // An expired/deleted server copy needs no further acknowledgement.
      if (!(error instanceof ApiError) || ![404, 410].includes(error.status)) return;
    }
    await markGuestReportReceived(entry.task_id);
  }, []);
  const statusTone = report?.status === "completed" ? "success" : report?.status === "failed" ? "danger" : report?.status === "partially_completed" ? "warning" : "active";
  const showHistory = !report && !taskId && history.length > 0;
  const returnToForm = () => {
    if (busy || downloading) return;
    if (report || taskId) {
      attempt.current = undefined;
      localStorage.removeItem("hr_guest_task");
      setTaskId(""); setReport(undefined); setFiles([]); setStage(""); setError("");
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const saveReport = async () => {
    if (!report) return;
    setDownloading(true); setError("");
    try {
      if (Date.now() >= Date.parse(report.expires_at)) throw new Error("Срок доступа к данным завершён.");
      const current = complete(report.status) ? report : await sessionApi<Report>(`/guest/tasks/${report.task_id}/report`);
      setReport(current);
      // Let React render the refreshed report before capturing HTML or printing.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      if (reportElement.current) await downloadReport(reportElement.current, current, reportFormat);
    } catch (e) { setError((e as Error).message); }
    finally { setDownloading(false); }
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const refresh = () => { void refreshHistory().then(reports => Promise.all(reports.map(acknowledge))).catch(() => {}); };
    refresh();
    const timer = setInterval(refresh, 30000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    return () => { clearInterval(timer); window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh); };
  }, [refreshHistory, acknowledge]);
  useEffect(() => {
    if (!report || !complete(report.status)) return;
    const timer = setTimeout(() => {
      void deleteGuestReport(report.task_id).then(refreshHistory).catch(() => {});
      if (localStorage.getItem("hr_guest_task") === report.task_id) localStorage.removeItem("hr_guest_task");
      setReport(undefined); setTaskId(""); setError("Срок доступа к данным завершён.");
    }, Math.max(0, Date.parse(report.expires_at) - Date.now()));
    return () => clearTimeout(timer);
  }, [report, refreshHistory]);
  useEffect(() => {
    return startPolling(async signal => {
      const status = await sessionApi<AnalysisStatus>("/guest/analysis/status", { signal });
      if (!signal.aborted) setAnalysis(status);
    }, { intervalMs: 5000, enabled: () => !document.hidden,
      onError: () => setAnalysis({ available: false, message: "Не удалось проверить доступность анализа. Готовые результаты сохраняются." }),
    });
  }, []);
  useEffect(() => {
    if (!taskId) return;
    let cancelled = false, stop: (() => void) | undefined;
    void (async () => {
      const cached = await savedGuestReport(taskId).catch(() => undefined);
      if (cancelled) return;
      if (cached) { setReport(cached.report); setError(""); void acknowledge(cached).catch(() => {}); return; }
      stop = startPolling(async signal => {
        const data = await sessionApi<Report>(`/guest/tasks/${taskId}`, { signal });
        if (signal.aborted) return;
        setReport(data); setError("");
        if (complete(data.status)) {
          stop?.();
          try {
            await saveGuestReport(data);
            await refreshHistory();
            // A server copy is released only after the IndexedDB commit.
            void acknowledge({ task_id: data.task_id, report: data, server_pending: true }).catch(() => {});
          } catch {
            if (!cancelled) setError("Не удалось сохранить отчёт в браузере. Скачайте его до указанного срока; серверная копия пока сохранена.");
          }
        }
      }, { intervalMs: 2500, enabled: () => !document.hidden,
        onError: e => { if (!cancelled) setError((e as Error).message); } });
    })();
    return () => { cancelled = true; stop?.(); };
  }, [taskId, acknowledge, refreshHistory]);
  const submit = async () => {
    setError("");
    let criteria: ReturnType<typeof parseGuestCriteria>;
    try { criteria = parseGuestCriteria(values); }
    catch (e) { setError((e as Error).message); return; }
    if (!files.length || files.some(f => !f.size || f.size > 52428800) || files.length > 50 || files.reduce((n, f) => n + f.size, 0) > 262144000) {
      setError("Выберите до 50 файлов по 50 МБ, общим объёмом до 250 МБ."); return;
    }
    setBusy(true);
    try {
      setStage("Подготовка отправки…");
      const hex = (data: ArrayBuffer) => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2, "0")).join("");
      const descriptions = [];
      for (const file of files) descriptions.push({ name: file.name, size: file.size, sha256: hex(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())) });
      const fingerprint = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ criteria, files: descriptions }))));
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() };
      let ticket = await sessionApi<Ticket>("/guest/queue", { method: "POST", body: JSON.stringify({ file_count: files.length, size_bytes: files.reduce((n, f) => n + f.size, 0) }) });
      while (ticket.status === "waiting") {
        setStage(`Ожидание допуска · место ${ticket.position}. Файлы ещё не передаются.`);
        await new Promise(resolve => setTimeout(resolve, 2000)); if (!mounted.current) return;
        ticket = await sessionApi<Ticket>(`/guest/queue/${ticket.id}`);
      }
      if (!mounted.current) return;
      setStage("Загрузка файлов…");
      const form = new FormData(); form.append("criteria", JSON.stringify(criteria)); for (const file of files) form.append("files", file);
      const result = await sessionApi<Report>("/guest/tasks", { method: "POST", headers: { "Idempotency-Key": attempt.current!.key, "X-Submission-Digest": fingerprint, "X-Upload-Permit": ticket.id }, body: form });
      if (mounted.current) { localStorage.setItem("hr_guest_task", result.task_id); setReport(result); setTaskId(result.task_id); setFiles([]); setStage(""); }
    } catch (e) { if (mounted.current) setError((e as Error).message); }
    finally { if (mounted.current) { setBusy(false); setStage(""); } }
  };
  return <Framework className="guest-app"><div className={`guest-page ${report ? "guest-page--report" : ""}`}>
    <div className={`guest-workspace ${showHistory ? "guest-workspace--with-history" : ""}`}><div className="guest-primary">
    <header className={`guest-header ${!report ? "guest-header--form" : ""}`}><a className="guest-brand" href="/" aria-label="Алабуга — вернуться к форме" title="Вернуться к форме"
      aria-disabled={busy || downloading || undefined} onClick={event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); returnToForm();
      }}><img src="/assets/brand/brand-54ddb68464f478e321f2.webp" alt="Алабуга" /></a>
      {report ? <><div className="guest-report-title"><span className="guest-report-eyebrow">Подбор кандидатов / Результаты анализа</span><h1 className="af-heading">Оценка кандидатов</h1><p>{report.selection_name && <strong className="guest-selection-name">{report.selection_name} · </strong>}Отчёт доступен до {new Date(report.expires_at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} МСК</p></div>
        <div className="guest-export"><div className="guest-export-controls">
          <label className="sr-only" htmlFor={`${attachmentsId}-format`}>Формат отчёта</label>
          <FrameworkSelect id={`${attachmentsId}-format`} value={reportFormat} disabled={downloading} onChange={event => setReportFormat(event.target.value as ReportFormat)}>
            {reportFormats.map(format => <option key={format.id} value={format.id}>{format.label}</option>)}
          </FrameworkSelect>
          <Button className="guest-download" disabled={downloading} aria-busy={downloading} onClick={() => void saveReport()}><Download size={20} aria-hidden="true" />{downloading ? "Подготовка…" : "Скачать отчёт"}</Button>
        </div></div></>
        : <div className="guest-form-title"><h1 className="af-heading">Оценка резюме</h1>
          <p>Задайте критерии и загрузите резюме. Отчёт будет доступен в течение двух суток после завершения обработки.</p></div>}
    </header>
    <main className="guest-main">
      <DataStorageNotice />
      {!report && !taskId && <form className="af-card af-card--outer guest-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <div className="guest-form-heading">
        <section className="guest-model af-field" aria-labelledby={`${attachmentsId}-model-label`}>
          <div className="guest-field-heading"><label id={`${attachmentsId}-model-label`} className="af-label" htmlFor={`${attachmentsId}-model`}>Модель ИИ для анализа</label>
            <InfoHint id={`${attachmentsId}-model-help`} label="Модель ИИ для анализа"><p>Модель, которая проверяет резюме по вашим требованиям.</p><p>Сейчас используется модель сервера; другие варианты станут доступны после подключения.</p></InfoHint></div>
          <FrameworkSelect id={`${attachmentsId}-model`} className="af-select--lg" name="analysis_model" value={modelId} disabled={busy} aria-labelledby={`${attachmentsId}-model-label`} aria-describedby={`${attachmentsId}-model-help`} onChange={event => setModelId(event.target.value)}>
            {analysisModels.map(model => <option key={model.id} value={model.id} disabled={!model.available}>{model.label}</option>)}
          </FrameworkSelect>
        </section>
        <div className="af-field guest-name">
          <div className="guest-field-heading"><label className="af-label" htmlFor={`${attachmentsId}-name`} id={`${attachmentsId}-name-label`}>Название подбора<RequiredMark /></label>
            <InfoHint id={`${attachmentsId}-name-help`} label="Название подбора"><p>Название вакансии или подбора.</p><p>Например: «Python-разработчик».</p></InfoHint></div>
          <input id={`${attachmentsId}-name`} className="af-input af-input--lg" name="name" aria-labelledby={`${attachmentsId}-name-label`} aria-describedby={`${attachmentsId}-name-help`} maxLength={300} required disabled={busy} value={values.name} onChange={e => setValues({ ...values, name: e.target.value })} />
        </div></div>
        <section className="guest-requirements" aria-labelledby={`${attachmentsId}-requirements-label`} aria-describedby={`${attachmentsId}-requirements-note`}>
          <div className="guest-field-heading"><h2 className="af-label" id={`${attachmentsId}-requirements-label`}>Требования к кандидату<RequiredMark /></h2>
            <InfoHint id={`${attachmentsId}-requirements-help`} label="Требования к кандидату"><p>Для расчёта оценки нужно хотя бы одно основное требование в образовании, опыте, навыках или комментарии.</p><p>Одних стоп-факторов или желательных условий недостаточно. Остальные поля можно оставить пустыми.</p></InfoHint></div>
          <p className="af-caption" id={`${attachmentsId}-requirements-note`}>Укажите хотя бы одно основное требование.</p>
        <div className="guest-fields">{guestFields.map(({ key, label, hint }) => <div className={`af-field ${key === "comment" ? "guest-field--wide" : ""}`} key={key}>
          <div className="guest-field-heading"><label className="af-label" htmlFor={`${attachmentsId}-${key}`} id={`${attachmentsId}-${key}-label`}>{label}</label>
            <InfoHint id={`${attachmentsId}-${key}-help`} label={label}>{hint.map(paragraph => <p key={paragraph}>{paragraph}</p>)}</InfoHint></div>
          <textarea id={`${attachmentsId}-${key}`} className="af-textarea" name={key} aria-labelledby={`${attachmentsId}-${key}-label`} aria-describedby={`${attachmentsId}-${key}-help${key === "keywords" || key === "stop_factors" ? ` ${attachmentsId}-${key}-format` : ""}`} rows={3} maxLength={key === "keywords" || key === "stop_factors" ? undefined : 10000} disabled={busy} value={values[key]} onChange={e => setValues({ ...values, [key]: e.target.value })} />
          {(key === "keywords" || key === "stop_factors") && <p id={`${attachmentsId}-${key}-format`} className="af-caption">Через запятую или по одному в строке · до 100 пунктов.</p>}
        </div>)}</div>
        <RequirementPreview profile={{...values,keywords:requirementList(values.keywords),stop_factors:requirementList(values.stop_factors)}} />
        </section>
        <section className="guest-attachments" aria-labelledby={`${attachmentsId}-heading`}>
          <div className="guest-field-heading"><h2 className="af-label" id={`${attachmentsId}-heading`}>Резюме или ZIP-архив<RequiredMark /></h2>
            <InfoHint id={`${attachmentsId}-help`} label="Резюме или ZIP-архив"><p>Загрузите хотя бы одно резюме или ZIP-архив.</p><p>Поддерживаются PDF, DOCX, DOC, RTF и TXT. Один PDF может содержать несколько кандидатов.</p><p>До 50 файлов по 50 МБ, всего до 250 МБ.</p></InfoHint></div>
          <div className="guest-attachment-control"><Button secondary className="af-btn--lg" disabled={busy} aria-describedby={`${attachmentsId}-help ${attachmentsId}-status`} onClick={() => fileInput.current?.click()}>
            <Paperclip className="af-btn__icon" size={24} aria-hidden="true" />{files.length ? "Изменить файлы" : "Прикрепить файлы"}
          </Button><p className="af-caption" id={`${attachmentsId}-status`} role="status">{files.length ? `Выбрано файлов: ${files.length} · ${fileSize(files.reduce((sum, file) => sum + file.size, 0))}` : "Файлы пока не выбраны"}</p></div>
          <input ref={fileInput} type="file" multiple hidden accept=".pdf,.zip,.docx,.doc,.rtf,.txt" aria-label="Резюме или ZIP-архив" aria-required="true" aria-describedby={`${attachmentsId}-help`} disabled={busy} onChange={e => {
            const selected = Array.from(e.target.files || []);
            if (selected.length) { setFiles(selected); setError(""); }
            e.currentTarget.value = "";
          }} />
          {!!files.length && <ul className="guest-file-list" role="list">{files.map((file, index) => <li className="guest-file" key={`${file.name}-${index}`}>
            <FileText className="guest-file-icon" size={20} aria-hidden="true" /><div className="guest-file-details"><span className="af-body af-body--md">{file.name}</span><small className="af-caption">{fileSize(file.size)}</small></div>
            <Button className="af-btn--clear af-btn--icon" aria-label={`Убрать файл ${file.name}`} disabled={busy} onClick={() => { setFiles(current => current.filter((_, position) => position !== index)); setError(""); }}><X className="af-btn__icon" size={20} aria-hidden="true" /></Button>
          </li>)}</ul>}
        </section>
        {stage && <p role="status" aria-live="polite">{stage}</p>}<div className="guest-form-actions"><Button className="af-btn--lg" type="submit" disabled={busy} aria-busy={busy}>{busy ? "Отправка…" : "Оценить резюме"}</Button></div>
      </form>}
      {analysis && !analysis.available && (!report || !complete(report.status)) && <p className="af-alert af-alert--warning" role="status">{analysis.message}</p>}
      <ErrorMessage message={error} />
      {!report && taskId && <section className="af-card af-card--outer guest-report-loading" role="status"><LoaderCircle className="guest-processing-spinner" size={20} aria-hidden="true" /><span>Получаем статус обработки…</span></section>}
      {report && <section ref={reportElement} className="guest-report" aria-label="Результаты оценки">
        <div className={`guest-processing guest-processing--${statusTone}`} role="status" aria-live="polite" aria-atomic="true">
          <div className="guest-processing-heading"><span>Статус обработки</span><span className="guest-processing-badge">
            {!complete(report.status) ? <LoaderCircle className="guest-processing-spinner" size={16} aria-hidden="true" /> : report.status === "completed" ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
            {statusLabel[report.status] || "Статус не указан"}
          </span></div>
          <dl className="guest-processing-counts"><div><dt>{plural(report.source_count, ["источник", "источника", "источников"])}</dt><dd>{report.source_count}</dd></div><div><dt>{plural(report.candidate_count, ["кандидат", "кандидата", "кандидатов"])}</dt><dd>{report.candidate_count}</dd></div><div><dt>оценок</dt><dd>{report.candidate_count ? `${report.completed_count} из ${report.candidate_count}` : report.completed_count}</dd></div></dl>
          {report.status !== "completed" && <p>{statusDescription[report.status]}</p>}
        </div>
        <ReportDashboard key={report.task_id} report={report} />
        <ReportDocument report={report} />
        {report.errors.map((item, i) => <p className="af-alert af-alert--warning" key={i}>{item.code === "PROCESSING_TIMEOUT"
          ? `Для одного резюме истёк лимит времени оценки. Готовые оценки сохранены.${!complete(report.status) ? " Обработка остальных резюме продолжается." : ""}`
          : item.message}</p>)}
        {complete(report.status) && report.status !== "completed" && <p>Сохранённая часть отчёта доступна для скачивания. Для новой обработки отправьте файлы заново.</p>}
        <div className="guest-actions"><Button secondary disabled={busy || downloading} onClick={returnToForm}>Новая отправка</Button>
          <Button secondary onClick={async () => { try {
            const cached = await savedGuestReport(report.task_id).catch(() => undefined);
            if (!cached || cached.server_pending) {
              try { await sessionApi(`/guest/tasks/${report.task_id}`, { method: "DELETE" }); }
              catch (e) { if (!(e instanceof ApiError) || ![404, 410].includes(e.status)) throw e; }
            }
            await deleteGuestReport(report.task_id); await refreshHistory();
            localStorage.removeItem("hr_guest_task"); setTaskId(""); setReport(undefined); setFiles([]); setError("");
          } catch (e) { setError((e as Error).message); } }}>Удалить данные</Button>
</div>
      </section>}
      {!report && taskId && <Button secondary disabled={busy || downloading} onClick={returnToForm}>Новая отправка</Button>}
    </main>
    </div>
    {showHistory && <SavedReports reports={history} disabled={busy} onSelect={entry => {
        localStorage.setItem("hr_guest_task", entry.task_id); setTaskId(entry.task_id); setReport(entry.report); setError("");
        window.scrollTo({ top: 0, behavior: "auto" });
      }} />}
    </div>
  </div></Framework>;
}
