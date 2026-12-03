import { useEffect, useId, useState } from "react";
import { BriefcaseBusiness, CheckCircle2, FileText, Flag, GraduationCap, Info, Layers, Phone, Search, ShieldCheck, SlidersHorizontal, TriangleAlert, UserRound, UsersRound } from "lucide-react";
import { CircularProgressbar, buildStyles } from "react-circular-progressbar";
import "react-circular-progressbar/dist/styles.css";
import { ratingScoreValue } from "@hr/contracts";
import { candidateFileName, candidateName, candidateScore, candidateSummary, formatScore, primaryEvaluation, rankedCandidates, scoreLabel, scoreTone, type CandidateResult } from "../lib/report-view";
import type { GuestReport } from "../lib/report-export";
import { FrameworkSelect, InfoHint, Score } from "./ui";
import { ReportRequirements } from "./ReportRequirements";
import { RatingAnalysis } from "./RatingAnalysis";

function ScoreRing({ score, small = false }: { score: number | undefined; small?: boolean }) {
  const color = score === undefined ? "#8c9aaf" : score >= 75 ? "#009b83" : score >= 45 ? "#d68b13" : "#d34b65";
  return <div className={`report-score-ring ${small ? "report-score-ring--small" : ""}`} role="img" aria-label={score === undefined ? "Оценка не определена" : `Основная оценка: ${formatScore(score)} из 100`}>
    <CircularProgressbar value={score ?? 0} strokeWidth={small ? 8 : 9} styles={buildStyles({ pathColor: color, trailColor: "#e6ebf3", strokeLinecap: "round", pathTransition: "none" })} />
    <div className="report-score-ring-label"><strong>{score === undefined ? "—" : formatScore(score)}</strong>{!small && <span>{score === undefined ? "без оценки" : "из 100 баллов"}</span>}</div>
  </div>;
}

function CandidateDetail({ candidate, report }: { candidate: CandidateResult; report: GuestReport }) {
  const [targetId, setTargetId] = useState("");
  const evaluation = candidate.evaluations.find(item => item.target_id === targetId) || primaryEvaluation(candidate);
  const { analysis, strengths, attention, confirmed, mandatory, unknown, triggered, experience, education, skills, stops, nextTitle, nextDescription } = candidateSummary(evaluation);
  const score = ratingScoreValue(evaluation), id = useId();
  const filename = candidateFileName(report, candidate);
  return <div className="report-detail">
    <div className="report-detail-top">
      <section className="report-panel report-profile" aria-label="Кандидат">
        <div className="report-profile-heading"><span className="report-profile-icon"><UserRound size={29} aria-hidden="true" /></span><div><span className="report-eyebrow">Кандидат</span><h2>{candidateName(candidate.candidate)}</h2></div></div>
        <div className="report-profile-contacts"><span><Phone size={16} aria-hidden="true" />{candidate.candidate.phone || "Телефон не указан"}</span><span><FileText size={16} aria-hidden="true" /><span>{filename || "Резюме обработано"}</span></span></div>
        <dl className="report-profile-facts"><div><dt>Оценок</dt><dd>{candidate.evaluations.length}</dd></div><div><dt>Основных условий</dt><dd>{analysis.evidence ? mandatory : "Нет данных"}</dd></div><div><dt>Подтверждено</dt><dd>{analysis.evidence ? confirmed : "Нет данных"}</dd></div><div><dt>Уточнений</dt><dd>{analysis.evidence ? unknown : "Нет данных"}</dd></div></dl>
        {candidate.evaluations.length > 1 && <div className="af-field"><label className="af-label" htmlFor={`${id}-evaluation`}>Вариант оценки</label><FrameworkSelect id={`${id}-evaluation`} value={evaluation.target_id} onChange={event => setTargetId(event.target.value)}>{candidate.evaluations.map((item, index) => <option key={item.target_id} value={item.target_id}>Оценка {index + 1} · {ratingScoreValue(item) == null ? "не определена" : `${formatScore(ratingScoreValue(item)!)} баллов`}</option>)}</FrameworkSelect></div>}
      </section>
      <div className="report-overview">
        <section className="report-panel report-score-overview" aria-label="Итоговая оценка">
          <ScoreRing score={score} />
          <div className="report-score-description"><div className="report-heading-info"><h3>Итоговая оценка</h3><InfoHint id={`${id}-score-info`} label="Итоговая оценка"><p>Баллы начислены за подтверждённые основные требования с учётом частичного соответствия и стоп-факторов.</p><p>Это не вероятность успешной работы. Желательные условия проверяются отдельно.</p>{candidate.evaluations.length > 1 && <p>В списке кандидатов показан наибольший балл из всех оценок. В карточке можно выбрать нужный вариант.</p>}</InfoHint></div>
            <span className={`report-score-label report-score-label--${scoreTone(score)}`}>{scoreLabel(score)}</span>
            <p>{analysis.evidence ? score === undefined ? "Основные требования для расчёта оценки не заданы." : `Подтверждено основных требований: ${confirmed} из ${mandatory}.${unknown ? ` Требуют уточнения: ${unknown}.` : ""}` : "Оценка сохранена обработчиком. Подробности приведены ниже."}</p>
            {analysis.evidence?.context_truncated && <p className="report-overview-warning">Оценён только фрагмент резюме.</p>}
          </div>
          <dl className="report-summary-facts">{[
            { label: "Опыт работы", value: experience, Icon: BriefcaseBusiness }, { label: "Образование", value: education, Icon: GraduationCap },
            { label: "Навыки", value: skills, Icon: Layers }, { label: "Стоп-факторы", value: stops, Icon: Flag },
          ].map(({ label, value, Icon }) => <div key={label}><dt><Icon size={18} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>)}</dl>
        </section>
        <div className="report-insights">
          <section className="report-insight report-insight--success"><h3><CheckCircle2 size={21} aria-hidden="true" />Подтверждено{strengths.length > 0 && <span className="report-insight-count">{strengths.length}</span>}</h3>{strengths.length ? <ul>{strengths.slice(0, 3).map(row => <li key={row.id}>{row.requirement}</li>)}</ul> : <p>{analysis.evidence ? "Полностью подтверждённых требований нет." : "Подробные подтверждения не сохранены."}</p>}</section>
          <section className="report-insight report-insight--warning"><h3><TriangleAlert size={21} aria-hidden="true" />Требует внимания{attention.length > 0 && <span className="report-insight-count">{attention.length}</span>}</h3>{attention.length ? <ul>{attention.slice(0, 3).map(row => <li key={row.id}>{row.requirement}</li>)}</ul> : <p>{analysis.evidence ? "Уточнений и несоответствий не выявлено." : "Смотрите пояснение обработчика."}</p>}</section>
          <section className="report-insight report-insight--info"><h3><Info size={21} aria-hidden="true" />Следующий шаг</h3><strong>{analysis.evidence ? nextTitle : "Проверить пояснение"}</strong><p>{analysis.evidence ? nextDescription : "Сверьте пояснение обработчика с исходным резюме перед дальнейшим решением."}</p>{triggered > 0 && <p>Сработавших стоп-факторов: {triggered}.</p>}</section>
        </div>
      </div>
    </div>
    <ReportRequirements key={evaluation.target_id} rating={evaluation} />
    {analysis.evidence && <div className="report-method-note"><ShieldCheck size={15} aria-hidden="true" /><span>{analysis.policyNote} {analysis.professionalNote} {analysis.reviewNote}</span></div>}
  </div>;
}

export function ReportDashboard({ report }: { report: GuestReport }) {
  const [query, setQuery] = useState(""), [sort, setSort] = useState("score"), [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const id = useId(), candidates = rankedCandidates(report);
  useEffect(() => { if (!selectedId || !report.results.some(result => result.file_id === selectedId)) setSelectedId(rankedCandidates(report)[0]?.file_id || ""); }, [report.results, selectedId]);
  const normalized = (value: string) => value.toLocaleLowerCase("ru").replaceAll("ё", "е");
  const visible = candidates.filter(candidate => normalized(candidateName(candidate.candidate) + " " + (candidate.candidate.phone || "")).includes(normalized(query.trim())) && (filter === "all" || scoreTone(candidateScore(candidate)) === filter));
  if (sort === "name") visible.sort((a, b) => candidateName(a.candidate).localeCompare(candidateName(b.candidate), "ru"));
  else if (sort === "ascending") visible.sort((a, b) => (candidateScore(a) ?? -1) - (candidateScore(b) ?? -1));
  const selected = visible.find(candidate => candidate.file_id === selectedId) || visible[0];
  const finished = ["completed", "partially_completed", "failed"].includes(report.status);
  return <div className="report-dashboard">
    <aside className="report-panel report-candidate-list" aria-label="Список кандидатов">
      <div className="report-list-heading"><h2><UsersRound size={20} aria-hidden="true" />Кандидаты <span>{candidates.length}</span></h2><p>{candidates.some(candidate => candidate.evaluations.length > 1) ? "Наибольший балл по оценкам кандидата" : "Готовые результаты анализа"}</p></div>
      <div className="report-list-tools"><label className="report-search"><Search size={18} aria-hidden="true" /><span className="sr-only">Поиск кандидата</span><input className="af-input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Поиск по имени или телефону" /></label>
        <div className="report-list-filters"><div><label className="sr-only" htmlFor={`${id}-sort`}>Сортировка кандидатов</label><FrameworkSelect id={`${id}-sort`} value={sort} onChange={event => setSort(event.target.value)}><option value="score">По убыванию балла</option><option value="ascending">По возрастанию балла</option><option value="name">По имени</option></FrameworkSelect></div><div><label className="sr-only" htmlFor={`${id}-filter`}>Фильтр по баллу</label><FrameworkSelect id={`${id}-filter`} value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Все баллы</option><option value="success">75–100</option><option value="warning">45–74,99</option><option value="danger">До 45</option><option value="neutral">Без оценки</option></FrameworkSelect></div></div>
      </div>
      <p className="report-list-count"><SlidersHorizontal size={13} aria-hidden="true" />{visible.length !== candidates.length ? `Найдено: ${visible.length} из ${candidates.length} · ` : ""}{sort === "name" ? "По имени" : sort === "ascending" ? "По возрастанию балла" : "По убыванию основного балла"}</p>
      <ul className="report-candidate-items">{visible.map(candidate => <li key={candidate.file_id}><button type="button" className="report-candidate-button" aria-pressed={selected?.file_id === candidate.file_id} onClick={() => setSelectedId(candidate.file_id)}>
        <span className="report-candidate-icon"><UserRound size={22} aria-hidden="true" /></span><span className="report-candidate-name"><strong>{candidateName(candidate.candidate)}</strong><span className={`report-list-score-label report-list-score-label--${scoreTone(candidateScore(candidate))}`}>{scoreLabel(candidateScore(candidate))}</span></span><ScoreRing score={candidateScore(candidate)} small />
      </button></li>)}</ul>
      {!visible.length && <p className="report-empty">{candidates.length ? "Кандидаты не найдены. Измените поиск или фильтр." : finished ? "Готовых оценок нет." : "Готовые оценки появятся здесь по мере обработки."}</p>}
    </aside>
    {selected ? <CandidateDetail key={selected.file_id} candidate={selected} report={report} /> : <section className="report-panel report-empty-selection"><UsersRound size={36} aria-hidden="true" /><h2>{candidates.length ? "Нет результатов по запросу" : finished ? "Нет готовых оценок" : "Ожидаем результаты"}</h2><p>{candidates.length ? "Измените параметры поиска, чтобы выбрать кандидата." : finished ? "Проверьте сообщения об обработке ниже и отправьте резюме заново." : "После анализа здесь появятся карточка кандидата, оценка и подтверждения по требованиям."}</p></section>}
  </div>;
}

// Export every candidate independently of the dashboard's selection and filters.
export function ReportDocument({ report }: { report: GuestReport }) {
  return <div className="report-document" hidden aria-hidden="true">{rankedCandidates(report).map(candidate => <article className="guest-candidate" key={candidate.file_id}>
    <header className="guest-document-candidate-heading"><h2>{candidateName(candidate.candidate)}</h2><div className="guest-candidate-score">{candidate.evaluations.map(evaluation => <span key={evaluation.target_id} className="guest-score-value"><Score rating={evaluation} />{ratingScoreValue(evaluation) != null && <span className="guest-score-scale">из 100</span>}</span>)}</div></header>
    <div className="guest-candidate-body">{candidate.evaluations.map(evaluation => <div key={evaluation.target_id}><RatingAnalysis rating={evaluation} /></div>)}</div>
  </article>)}</div>;
}
