import { useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Download,
  FileText,
  PenLine,
  Plus,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { Clinic, Patient, Session, Reading } from "@/lib/model";
import { reference, studyMean } from "@/lib/catalog";
import {
  local,
  shortDate,
  fullName,
  round,
  type Lang,
  movementName,
  sideName,
} from "@/lib/labels";
import { Select } from "./ui";

type ReportProps = {
  lang: Lang;
  patient?: Patient;
  visit?: Session;
  protocols?: Clinic["protocols"];
  readings: Reading[];
  remove?: (index: number) => void;
};
const code = (r: Reading) => [r.side, r.movement, r.mode, r.method].join("-");
const mean = (readings: Reading[]) =>
  round(readings.reduce((sum, x) => sum + x.end, 0) / readings.length);
function byMotion(readings: Reading[]) {
  const groups = new Map<string, Reading[]>();
  for (const r of readings) {
    const key = code(r);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  return groups;
}
function method(l: Lang, r: Reading) {
  const t = local(l);
  return {
    auto: t("تلقائي", "Automatic"),
    markers: t("علامات", "Markers"),
    pencil: t("قلم", "Pencil"),
  }[r.method];
}
function referenceInfo(p: ReportProps, r: Reading) {
  const { visit, patient, lang } = p,
    t = local(lang);
  const age = visit && "age" in visit ? visit.age : patient?.age;
  const v = visit?.comparisons
    ? visit.comparisons[p.readings.indexOf(r)]
    : reference(
        r.movement,
        r.mode,
        age ?? null,
        visit?.sex ?? patient?.sex ?? "",
        r.end,
        r.side,
        visit?.dominant ?? patient?.dominant,
        visit ? [] : p.protocols,
      );
  if (!v) return null;
  const status = v.approved
    ? {
        normal: t("طبيعي", "Normal"),
        limited: t("محدود", "Limited"),
        outside: t("فوق المرجع", "Above reference"),
      }
    : {
        normal: t("ضمن نطاق الدراسة", "Within study band"),
        limited: t("دون نطاق الدراسة", "Below study band"),
        outside: t("فوق نطاق الدراسة", "Above study band"),
      };
  return { ...v, label: status[v.status] };
}
function tracksExtension(r: Reading) {
  return r.movement === 10 || (r.movement >= 18 && r.movement % 2 === 0);
}
async function download(p: ReportProps, format: "csv" | "xlsx") {
  const groups = byMotion(p.readings);
  const rows = p.readings.map((r, i) => {
    const trials = groups.get(code(r))!;
    const v = referenceInfo(p, r),
      study = !v ? studyMean(r, p.visit ? p.visit.age : p.patient?.age) : null;
    return {
      PatientCode: p.patient?.code,
      Visit: p.visit?.id,
      Date: p.visit?.date,
      VisitReading: i + 1,
      Trial: trials.indexOf(r) + 1,
      MovementID: r.movement,
      Movement: movementName("en", r.movement),
      Side: r.side,
      Type: r.mode,
      Method: r.method,
      StartDeg: r.start,
      EndDeg: r.end,
      ExcursionDeg: round(Math.abs(r.end - r.start)),
      MeanEndDeg: mean(trials),
      BestEndDeg: Math.max(...trials.map((trial) => trial.end)),
      ExtensionDeficitDeg: tracksExtension(r) ? Math.max(0, -r.end) : undefined,
      HyperextensionDeg: tracksExtension(r) ? Math.max(0, r.end) : undefined,
      ReferenceLow: v?.low,
      ReferenceHigh: v?.high,
      Source: v?.source ?? study?.source,
      SourceURL: v?.url ?? study?.url,
      StudyMeanDeg: study?.mean,
      StudySDDeg: study?.sd,
      Comparison: v?.approved
        ? "clinic"
        : v
          ? "study"
          : study
            ? "studyMean"
            : "none",
      ClinicalStatus: v?.approved ? v.status : "unclassified",
      DifferenceBelowDeg: v?.deficit,
    };
  });
  const { utils, writeFileXLSX } = await import("xlsx");
  const sheet = utils.json_to_sheet(rows),
    filename = "ROM-" + p.patient?.code + "-" + p.visit?.date.slice(0, 10);
  if (format === "xlsx") {
    const book = utils.book_new();
    utils.book_append_sheet(book, sheet, "ROM");
    writeFileXLSX(book, filename + ".xlsx");
    return;
  }
  const url = URL.createObjectURL(
    new Blob(["\ufeff" + utils.sheet_to_csv(sheet)], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Report(p: ReportProps) {
  const { lang, patient, visit, readings, remove } = p,
    t = local(lang),
    groups = byMotion(readings);
  const [failed, fail] = useState(false);
  return (
    <section className={visit ? "report" : "panel padded report"}>
      <div className="report-head">
        <h2>
          <bdi>
            {patient?.name ||
              patient?.code ||
              t("جلسة غير محفوظة", "Unsaved session")}
          </bdi>
        </h2>
        <span className="muted">
          {patient?.code} {visit && shortDate(lang, visit.date)}
        </span>
      </div>
      {Array.from(groups.entries()).map(([k, rows]) => (
        <section className="report-section" key={k}>
          <h3>{fullName(lang, rows[0])}</h3>
          <div className="report-meta">
            <span>{method(lang, rows[0])}</span>
            <span>
              {t("المحاولات", "Trials")} {rows.length}
            </span>
            <span>
              {t("متوسط النهاية", "Mean end")} <bdi>{mean(rows)}°</bdi>
            </span>
            <span>
              {t("الأقصى", "Peak")}{" "}
              <bdi>{Math.max(...rows.map((r) => r.end))}°</bdi>
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t("المحاولة", "Trial")}</th>
                  <th>{t("البداية", "Start")}</th>
                  <th>{t("النهاية", "End")}</th>
                  <th>{t("المدى", "Arc")}</th>
                  <th>{t("المرجع والتصنيف", "Reference & status")}</th>
                  {remove && <th />}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const v = referenceInfo(p, r),
                    study = !v
                      ? studyMean(r, visit ? visit.age : patient?.age)
                      : null,
                    extension = tracksExtension(r);
                  return (
                    <tr key={readings.indexOf(r)}>
                      <td>{i + 1}</td>
                      <td>
                        <bdi dir="ltr">{r.start}°</bdi>
                      </td>
                      <td>
                        <bdi dir="ltr">{r.end}°</bdi>
                        {extension && r.end !== 0 && (
                          <small>
                            {r.end < 0
                              ? t("عجز البسط", "Extension deficit")
                              : t("فرط البسط", "Hyperextension")}{" "}
                            {Math.abs(r.end)}°
                          </small>
                        )}
                      </td>
                      <td>{round(Math.abs(r.end - r.start))}°</td>
                      <td
                        data-heading={t(
                          "المرجع والتصنيف",
                          "Reference & status",
                        )}
                      >
                        {v ? (
                          <>
                            <bdi dir="ltr">
                              {v.low}° – {v.high}°
                            </bdi>
                            <small>
                              {v.label}{" "}
                              {v.deficit > 0 && <bdi>({v.deficit}°)</bdi>}
                            </small>
                            <a target="_blank" href={v.url} rel="noreferrer">
                              {v.source}
                            </a>
                          </>
                        ) : (
                          <>
                            {study && (
                              <>
                                <bdi dir="ltr">
                                  {study.mean}° ± {study.sd}°
                                </bdi>
                                <small>
                                  {t(
                                    "متوسط الدراسة ± الانحراف المعياري",
                                    "Study mean ± SD",
                                  )}
                                </small>
                                <a
                                  href={study.url}
                                  rel="noreferrer"
                                  target="_blank"
                                >
                                  {study.source}
                                </a>
                              </>
                            )}
                            <small>
                              {t("التصنيف غير متاح", "Not classified")}
                            </small>
                          </>
                        )}
                      </td>
                      {remove && (
                        <td>
                          <button
                            type="button"
                            aria-label={
                              t("حذف المحاولة", "Remove trial") + " " + (i + 1)
                            }
                            className="icon danger"
                            onClick={() => {
                              if (
                                readings.length === 1 ||
                                confirm(
                                  t("حذف هذه المحاولة؟", "Remove this trial?"),
                                )
                              )
                                remove(readings.indexOf(r));
                            }}
                          >
                            <Trash2 size={17} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <p className="muted">
        {t(
          "النتائج بحثية ونطاقات الدراسات وصفية. يظهر «طبيعي» أو «محدود» فقط عند تطابق القياس مع مرجع معتمد للحركة والفئة ونوع القياس. يمكنك إضافة مرجع للزيارات المقبلة من إعدادات حسابك ضمن «المراجع السريرية».",
          "Research estimates. Study bands are descriptive. Normal or Limited requires an approved reference matching the movement, patient group and measurement mode. Add one for future visits under Clinical references in your account settings.",
        )}
      </p>
      {visit && (
        <div className="actions no-print">
          <button
            type="button"
            className="primary"
            onClick={() => window.print()}
          >
            <FileText /> {t("طباعة / PDF", "Print / PDF")}
          </button>
          {(["xlsx", "csv"] as const).map((format) => (
            <button
              type="button"
              key={format}
              className="secondary"
              onClick={() => {
                fail(false);
                download(p, format).catch(() => fail(true));
              }}
            >
              <Download />
              {format === "xlsx" ? "Excel" : "CSV"}
            </button>
          ))}
        </div>
      )}
      {failed && (
        <p role="alert" className="error">
          {t("تعذّر التصدير. حاول مجددًا.", "Export failed. Please retry.")}
        </p>
      )}
    </section>
  );
}
type Browse = { lang: Lang; report: (s: Session) => void };
function SessionRow({
  s,
  lang,
  p,
  report,
}: Browse & { s: Session; p?: Patient }) {
  const t = local(lang);
  return (
    <button type="button" className="list-row" onClick={() => report(s)}>
      <CalendarDays />
      <span>
        <strong>
          <bdi>{p ? p.name || p.code : shortDate(lang, s.date)}</bdi>
        </strong>
        <small>
          {p ? shortDate(lang, s.date) : fullName(lang, s.readings[0])}
        </small>
      </span>
      <small>
        {t("المحاولات", "Trials")} {s.readings.length}
      </small>
      <ChevronRight className="flip" />
    </button>
  );
}
export function Visits({ clinic, lang, report }: Browse & { clinic: Clinic }) {
  const t = local(lang),
    [id, filter] = useState("");
  const visits = clinic.sessions.filter((s) => !id || s.patientId === id);
  return (
    <section className="panel padded">
      <Select
        className="filter"
        aria-label={t("تصفية حسب المريض", "Filter by patient")}
        value={id}
        onChange={(e) => filter(e.target.value)}
      >
        <option value="">{t("كل المرضى", "All patients")}</option>
        {clinic.patients.map((p) => (
          <option key={p.id} value={p.id}>
            {p.code} {p.name}
          </option>
        ))}
      </Select>
      {visits.length ? (
        visits.map((s) => (
          <SessionRow
            key={s.id}
            s={s}
            lang={lang}
            report={report}
            p={clinic.patients.find((p) => p.id === s.patientId)}
          />
        ))
      ) : (
        <div className="empty">
          <CalendarDays />
          <p>{t("لا توجد جلسات محفوظة بعد.", "No saved sessions yet.")}</p>
        </div>
      )}
    </section>
  );
}
export function Progress({
  patient: p,
  sessions,
  lang,
  report,
  back,
  edit,
  measure,
}: Browse & {
  patient: Patient;
  sessions: Session[];
  back: () => void;
  edit: () => void;
  measure: () => void;
}) {
  const t = local(lang);
  const groups = byMotion(sessions.flatMap((s) => s.readings));
  const [motion, setMotion] = useState<string>(""),
    [from, setFrom] = useState(0),
    [to, setTo] = useState<number>();
  const key = motion || [...groups.keys()][0];
  const series = sessions
    .flatMap((s) => {
      const rows = s.readings.filter((r) => code(r) === key);
      return rows.length
        ? [{ id: s.id, date: shortDate(lang, s.date), value: mean(rows) }]
        : [];
    })
    .reverse();
  const begin = series[from],
    finish = series[to ?? series.length - 1];
  const list = series.map((s, i) => (
    <option key={s.id} value={i}>
      {s.date} ({s.value}°)
    </option>
  ));
  const diff = begin && finish ? round(finish.value - begin.value) : 0;
  const lo = Math.min(...series.map((x) => x.value)),
    hi = Math.max(...series.map((x) => x.value));
  const points = series.map((s, i) => ({
    x: 32 + (i * 556) / Math.max(1, series.length - 1),
    y: hi === lo ? 90 : 146 - ((s.value - lo) / (hi - lo)) * 103,
  }));
  return (
    <>
      <div className="page-heading">
        <div className="title-line">
          <button
            type="button"
            className="icon"
            aria-label={t("رجوع", "Back")}
            onClick={back}
          >
            <ArrowRight className="back" />
          </button>
          <h1>
            <bdi>{p.name || p.code}</bdi>
          </h1>
        </div>
        <div className="actions">
          <button type="button" className="secondary" onClick={edit}>
            <PenLine />
            {t("تعديل الملف", "Edit record")}
          </button>
          <button type="button" className="primary" onClick={measure}>
            <Plus />
            {t("قياس جديد", "New measurement")}
          </button>
        </div>
      </div>
      <div className="patient-details">
        <bdi>{p.code}</bdi>
        <span>
          {t("الطرف المصاب", "Affected side")}{" "}
          {p.side === "both" ? t("كلاهما", "Both") : sideName(lang, p.side)}
        </span>
        {p.age != null && (
          <span>
            {t("العمر", "Age")} {p.age}
          </span>
        )}
        <bdi>{p.diagnosis}</bdi>
      </div>
      <div className="workbench records">
        <section className="panel padded">
          <h2>
            <TrendingUp />
            {t("تغيّر مدى الحركة", "Range of motion over time")}
          </h2>
          {series.length ? (
            <>
              <Select
                value={key}
                aria-label={t("القياس", "Measurement")}
                onChange={(e) => {
                  setMotion(e.target.value);
                  setFrom(0);
                  setTo(undefined);
                }}
              >
                {[...groups].map(([k, [r]]) => (
                  <option key={k} value={k}>
                    {fullName(lang, r)} ({method(lang, r)})
                  </option>
                ))}
              </Select>
              {series.length > 1 ? (
                <>
                  <figure>
                    <svg
                      viewBox="0 0 620 180"
                      className="plot"
                      direction="ltr"
                      aria-label={t(
                        "متوسط زاوية النهاية لكل جلسة من الأقدم إلى الأحدث",
                        "Mean end angle per session, oldest to newest",
                      )}
                    >
                      {[35, 75, 115, 155].map((n) => (
                        <line key={n} x1="0" x2="620" y1={n} y2={n} />
                      ))}
                      <polyline
                        points={points.map((p) => p.x + "," + p.y).join(" ")}
                      />
                      {points.map(({ x, y }, i) => (
                        <g key={series[i].id}>
                          <title>
                            {series[i].date + " " + series[i].value + "°"}
                          </title>
                          <circle cx={x} cy={y} r={5} />
                          {(series.length <= 9 ||
                            i === 0 ||
                            i === points.length - 1) && (
                            <text x={x} y={y - 15}>
                              {series[i].value}°
                            </text>
                          )}
                        </g>
                      ))}
                    </svg>
                    <figcaption>
                      {t(
                        "متوسط زاوية النهاية في كل جلسة، من اليسار إلى اليمين",
                        "Mean end angle per visit, oldest to newest",
                      )}
                    </figcaption>
                  </figure>
                  <div className="pair">
                    <label>
                      {t("من", "From")}
                      <Select
                        value={from}
                        onChange={(e) => setFrom(+e.target.value)}
                      >
                        {list}
                      </Select>
                    </label>
                    <label>
                      {t("إلى", "To")}
                      <Select
                        value={to ?? series.length - 1}
                        onChange={(e) => setTo(+e.target.value)}
                      >
                        {list}
                      </Select>
                    </label>
                  </div>
                  <p className="notice">
                    {t("التغيّر بين الجلستين", "Change between visits")}{" "}
                    <bdi dir="ltr">
                      {diff > 0 ? "+" : ""}
                      {diff}°
                    </bdi>
                  </p>
                </>
              ) : (
                <p>
                  {t(
                    "أضف جلسة ثانية لنفس القياس لعرض التغيّر.",
                    "Add another visit with the same measurement to see change.",
                  )}
                </p>
              )}
            </>
          ) : (
            <div className="empty">
              <Activity />
              <p>
                {t(
                  "تظهر المتابعة بعد حفظ قياسات لهذا المريض.",
                  "Save a measurement to track progress.",
                )}
              </p>
            </div>
          )}
        </section>
        <section className="panel padded">
          <h2>
            <CalendarDays />
            {t("الجلسات", "Sessions")}
          </h2>
          {sessions.length ? (
            sessions.map((s) => (
              <SessionRow key={s.id} lang={lang} s={s} report={report} />
            ))
          ) : (
            <p className="muted">{t("لا توجد جلسات بعد.", "No visits yet.")}</p>
          )}
        </section>
      </div>
    </>
  );
}
