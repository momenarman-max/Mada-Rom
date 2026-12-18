"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Users,
  History,
  ScanLine,
  Globe2,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  LockKeyhole,
  Plus,
  UserRound,
  ClipboardList,
  ShieldCheck,
  UserRoundPlus,
  LogIn,
} from "lucide-react";
import { local, type Lang, type Setup, type Post } from "@/lib/labels";
import type { Clinic, Patient, Session, Reading } from "@/lib/model";
import { Modal, ErrorText } from "@/components/ui";
import SetupPanel from "@/components/setup";
import { Access, PatientForm, PatientList } from "@/components/people";
import { Guide, Camera } from "@/components/measure";
import { Report, Visits, Progress } from "@/components/results";
import { Protocols } from "@/components/protocols";

const blank: Clinic = { user: null, patients: [], sessions: [] };
const authEvent = "mada-auth-change";
function preferredLanguage() {
  try {
    return localStorage.getItem("mada-lang");
  } catch {
    return null;
  }
}
type Tab = "measure" | "patients" | "visits";
type View = "setup" | "guide" | "camera" | "review";
type Layer =
  | "login"
  | "signup"
  | "reset"
  | "profile"
  | "protocols"
  | "recovery"
  | "choose"
  | "new"
  | "edit"
  | "help"
  | "report"
  | "discard"
  | null;
export default function Page() {
  const [lang, setLang] = useState<Lang>("ar");
  const [mobileTrial, setMobileTrial] = useState(false);
  const [tab, setTab] = useState<Tab>("measure"),
    [view, setView] = useState<View>("setup"),
    [layer, setLayer] = useState<Layer>(null);
  const [clinic, setClinic] = useState<Clinic>(blank),
    [busy, setBusy] = useState(false),
    [loaded, load] = useState(false),
    [error, setError] = useState("");
  const [patientId, setPatientId] = useState(""),
    [file, setFile] = useState(""),
    [visitId, setVisitId] = useState(""),
    [recovery, setRecovery] = useState(""),
    [chooseAfter, setChooseAfter] = useState(false);
  const [setup, setSetup] = useState<Setup>({
    movement: 1,
    mode: "AROM",
    side: "right",
    method: "auto",
    voice: true,
    quality: "full",
  });
  const [pending, setPending] = useState<Reading[]>([]);
  const user = clinic.user,
    person = clinic.patients.find((p) => p.id === patientId),
    profile = clinic.patients.find((p) => p.id === file),
    report = clinic.sessions.find((s) => s.id === visitId),
    t = local(lang);
  const previousOwner = useRef<string | undefined>(undefined);
  const request = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  function invalidateOtherTabs() {
    // No names, tokens or patient data in browser storage or messages.
    if (channel.current) channel.current.postMessage("invalidate");
    else {
      try {
        localStorage.setItem(authEvent, crypto.randomUUID());
      } catch {
        /* The server still checks the account on every write. */
      }
    }
  }
  function changeLanguage(l: Lang) {
    setLang(l);
    try {
      localStorage.setItem("mada-lang", l);
    } catch {
      /* Only the current page keeps this preference. */
    }
  }
  function open(dialog: Layer) {
    setError("");
    setLayer(dialog);
  }
  const clearPrivate = useCallback(() => {
    setFile("");
    setVisitId("");
    setPatientId("");
    setPending([]);
    setRecovery("");
    setView("setup");
    setLayer(null);
    setChooseAfter(false);
    setClinic(blank);
    previousOwner.current = undefined;
  }, []);
  useEffect(() => {
    function invalidate() {
      request.current++;
      clearPrivate();
      setBusy(false);
      load(true);
      setError("");
    }
    function clearOtherSession(e: StorageEvent) {
      if (e.key === authEvent) invalidate();
    }
    try {
      channel.current = new BroadcastChannel(authEvent);
      channel.current.onmessage = invalidate;
    } catch {
      /* Use the storage event in older browsers. */
    }
    function resume(e: PageTransitionEvent) {
      if (e.persisted) {
        clearPrivate();
        location.reload();
      }
    }
    window.addEventListener("storage", clearOtherSession);
    window.addEventListener("pageshow", resume);
    return () => {
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("storage", clearOtherSession);
      window.removeEventListener("pageshow", resume);
    };
  }, [clearPrivate]);
  function visit(v: View) {
    setView(v);
    setLayer(null);
    setError("");
    window.scrollTo(0, 0);
  }
  function nav(next: Tab) {
    setTab(next);
    setFile("");
    visit("setup");
    history.replaceState(null, "", "#" + next);
  }
  const post: Post = async (body) => {
    const n = ++request.current;
    const errors: Record<string, string> = {
      overlap: t(
        "هناك مرجع لنفس الحركة ونوع القياس ينطبق على هذه الفئة. عدّل المرجع أو اختر فئة مختلفة.",
        "An existing rule covers this group and measurement. Edit that rule or select another group.",
      ),
      invalid: t(
        "تأكّد من الحقول المطلوبة وصيغة البيانات.",
        "Check the required fields and try again.",
      ),
      password: t(
        "استخدم كلمة مرور من 8 أحرف على الأقل.",
        "Use a password of at least 8 characters.",
      ),
      credentials: t(
        "تحقّق من البريد وكلمة المرور.",
        "Check your email and password.",
      ),
      email_taken: t(
        "البريد مستخدم بالفعل. جرّب تسجيل الدخول.",
        "This email is registered. Try signing in.",
      ),
      expired: t(
        "انتهت الجلسة. سجّل الدخول من جديد.",
        "Your session expired. Sign in again.",
      ),
      recovery: t(
        "تحقّق من البريد ورمز الاسترداد.",
        "Check the email and recovery code.",
      ),
      rate_limit: t(
        "محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.",
        "Too many attempts. Try again later.",
      ),
      not_found: t(
        "السجل غير متاح. حدّث الصفحة.",
        "Record unavailable. Refresh the page.",
      ),
      server: t(
        "تعذّر الاتصال. تحقق من الشبكة وحاول مجددًا.",
        "Could not connect. Check your connection and retry.",
      ),
    };
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        "/api/clinic",
        body.action
          ? {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(user ? { "X-Mada-Account": user.id } : {}),
              },
              body: JSON.stringify(body),
            }
          : { cache: "no-store" },
      );
      const d = await response.json();
      if (request.current !== n) return;
      if (!response.ok) {
        if (d.error === "expired") {
          clearPrivate();
          setLayer("login");
        }
        setError(errors[d.error] ?? errors.server);
        return;
      }
      if (previousOwner.current && d.user?.id !== previousOwner.current)
        clearPrivate();
      if (
        ["login", "logout", "register", "reset"].includes(
          String(body.action),
        ) ||
        (body.action === "profile" &&
          (body.password || user?.email !== d.user?.email))
      )
        invalidateOtherTabs();
      previousOwner.current = d.user?.id;
      setClinic({
        user: d.user,
        patients: d.patients,
        sessions: d.sessions,
        protocols: d.protocols,
      });
      if (d.recoveryCode) setRecovery(d.recoveryCode);
      if (
        d.user &&
        (["login", "register", "reset", "profile"].includes(
          String(body.action),
        ) ||
          !preferredLanguage())
      )
        changeLanguage(d.user.lang);
      return d as Clinic;
    } catch {
      if (request.current === n) setError(errors.server);
    } finally {
      if (request.current === n) {
        setBusy(false);
        load(true);
      }
    }
  };
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);
  useEffect(() => {
    setMobileTrial(location.hostname.endsWith(".trycloudflare.com"));
    if (preferredLanguage() === "en") setLang("en");
    const initial = location.hash.slice(1);
    if (initial === "patients" || initial === "visits") setTab(initial);
    void currentRequest.current.post({});
  }, []);
  useEffect(() => {
    if (!loaded) return;
    const accountLink = () => {
      const page = location.hash.slice(1);
      if (page !== "signup" && page !== "login") return;
      history.replaceState(null, "", location.pathname + location.search);
      if (!user && !busy && !layer && view === "setup") {
        setChooseAfter(false);
        setLayer(page);
      }
    };
    accountLink();
    window.addEventListener("hashchange", accountLink);
    return () => window.removeEventListener("hashchange", accountLink);
  }, [loaded, busy, user, layer, view]);
  const currentRequest = useRef({ busy, post });
  currentRequest.current = { busy, post };
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let idle: ReturnType<typeof setTimeout>,
      last = Date.now();
    const reset = () => {
      clearTimeout(idle);
      idle = setTimeout(
        async () => {
          request.current++;
          clearPrivate();
          setBusy(false);
          setLayer("login");
          invalidateOtherTabs();
          await fetch("/api/clinic", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Mada-Account": userId,
            },
            body: '{"action":"logout"}',
          }).catch(() => {});
        },
        30 * 60 * 1000,
      );
      if (!currentRequest.current.busy && Date.now() - last > 10 * 60 * 1000) {
        last = Date.now();
        void currentRequest.current.post({});
      }
    };
    reset();
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(idle);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [userId, clearPrivate]);
  useEffect(() => {
    if (!pending.length) return;
    const protect = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [pending.length]);
  function choose(p: Patient) {
    setPatientId(p.id);
    if (!pending.length && p.side !== "both")
      setSetup((o) => ({ ...o, side: p.side as Reading["side"] }));
    open(null);
  }
  function pickPatient() {
    if (user) open("choose");
    else {
      setChooseAfter(true);
      open("login");
    }
  }
  function authDone() {
    open(chooseAfter ? "choose" : null);
    setChooseAfter(false);
  }
  function startFor(p: Patient) {
    if (pending.length && patientId !== p.id) {
      nav("measure");
      visit("review");
      setError(
        t(
          "أنهِ الجلسة الحالية قبل تغيير المريض.",
          "Finish this session before changing patients.",
        ),
      );
      return;
    }
    choose(p);
    nav("measure");
  }
  function openReport(s: Session) {
    setVisitId(s.id);
    open("report");
  }
  const showError = <ErrorText error={error} />;
  const tabs = [
    { id: "measure", label: t("القياس", "Measure"), Icon: ScanLine },
    { id: "patients", label: t("المرضى", "Patients"), Icon: Users },
    { id: "visits", label: t("الجلسات", "Sessions"), Icon: History },
  ] as const;
  const patientBtn = (
    <button
      type="button"
      className="secondary patient-btn"
      onClick={pickPatient}
      disabled={!!pending.length && !!person}
    >
      <UserRound size={18} />
      <bdi>
        {person?.name || person?.code || t("اختيار مريض", "Select patient")}
      </bdi>
      <ChevronDown size={16} />
    </button>
  );
  const save = async () => {
    if (!person) {
      pickPatient();
      return;
    }
    const result = await post({
      action: "session",
      patientId: person.id,
      readings: pending,
    });
    if (result) {
      setPending([]);
      nav("visits");
      openReport(result.sessions[0]);
    }
  };
  const change = (s: Partial<Setup>) => setSetup((old) => ({ ...old, ...s }));
  return (
    <>
      <a className="skip" href="#main">
        {t("إلى المحتوى", "Skip to content")}
      </a>
      <header className="main-bar">
        <div className="shell bar-inner">
          <button
            type="button"
            className="brand"
            onClick={() => nav("measure")}
            aria-label="Mada"
          >
            <img src="/icon.svg" alt="" />
            <span>{t("مدى", "Mada")}</span>
          </button>
          <nav>
            {tabs.map(({ id, label, Icon }) => (
              <button
                type="button"
                aria-current={tab === id ? "page" : undefined}
                key={id}
                onClick={() => nav(id)}
              >
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <div className="tools">
            <button
              type="button"
              className="icon"
              title={t("المساعدة", "Help")}
              aria-label={t("المساعدة", "Help")}
              onClick={() => open("help")}
            >
              <CircleHelp />
            </button>
            <button
              type="button"
              className="language"
              onClick={() => changeLanguage(lang === "ar" ? "en" : "ar")}
            >
              <Globe2 size={18} />
              {t("EN", "عربي")}
            </button>
            <span className="rule" />
            <button
              type="button"
              className="account"
              onClick={() => {
                setChooseAfter(false);
                open(user ? "profile" : "login");
              }}
              disabled={!loaded}
            >
              {user ? (
                <>
                  <span className="avatar">
                    {user.avatar ? (
                      <img alt="" src={user.avatar} />
                    ) : (
                      user.name.slice(0, 1)
                    )}
                  </span>
                  <bdi>{user.name}</bdi>
                  <ChevronDown size={16} />
                </>
              ) : (
                <>
                  <UserRound size={18} />
                  {t("تسجيل الدخول", "Sign in")}
                </>
              )}
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="shell">
        {view === "setup" && tab === "measure" && (
          <div className="trial-access">
            <span>
              <ShieldCheck size={19} aria-hidden="true" />
              {mobileTrial
                ? t(
                    "نسخة مؤقتة بقاعدة منفصلة. استخدم بيانات تجريبية فقط.",
                    "Temporary site with separate storage. Use test records only.",
                  )
                : t(
                    "نسخة بحثية للتجربة. استخدم بيانات وهمية فقط.",
                    "Research trial. Use fictional patient data only.",
                  )}
            </span>
            {loaded && !user && (
              <button
                type="button"
                className="text"
                onClick={() => {
                  setChooseAfter(false);
                  open("signup");
                }}
              >
                <UserRoundPlus size={18} />
                {t("إنشاء حساب معالج", "Create therapist account")}
              </button>
            )}
          </div>
        )}
        {!layer && showError}
        {tab === "measure" ? (
          <>
            <div className="page-heading">
              <div className="title-line">
                {view !== "setup" && (
                  <button
                    type="button"
                    className="icon"
                    aria-label={t("رجوع", "Back")}
                    onClick={() => visit(view === "camera" ? "guide" : "setup")}
                  >
                    <ArrowRight className="back" />
                  </button>
                )}
                <h1>
                  {
                    {
                      setup: t("قياس جديد", "New measurement"),
                      guide: t("ضبط الوضعية", "Positioning"),
                      camera: t("القياس المباشر", "Live measurement"),
                      review: t("ملخص الجلسة", "Session summary"),
                    }[view]
                  }
                </h1>
              </div>
              {view !== "camera" && (
                <div className="patient-actions">
                  {!!pending.length && view !== "review" && (
                    <button
                      type="button"
                      className="text"
                      onClick={() => visit("review")}
                    >
                      <ClipboardList />
                      {t("مراجعة", "Review")} ({pending.length})
                    </button>
                  )}
                  {patientBtn}
                </div>
              )}
            </div>
            <ol className="steps">
              {[
                t("إعداد القياس", "Setup"),
                t("ضبط الوضعية", "Positioning"),
                t("القياس", "Measure"),
                t("الملخص", "Summary"),
              ].map((name, i) => {
                const step = ["setup", "guide", "camera", "review"].indexOf(
                  view,
                );
                return (
                  <li
                    key={name}
                    className={step >= i ? "active" : ""}
                    aria-current={step === i ? "step" : undefined}
                  >
                    <i>{step > i ? <Check size={15} /> : i + 1}</i>
                    {name}
                  </li>
                );
              })}
            </ol>
            {view === "setup" ? (
              <SetupPanel
                lang={lang}
                value={setup}
                change={change}
                next={() => visit("guide")}
              />
            ) : view === "guide" ? (
              <Guide
                lang={lang}
                setup={setup}
                change={change}
                next={() => visit("camera")}
              />
            ) : view === "camera" ? (
              <Camera
                lang={lang}
                setup={setup}
                back={() => visit("guide")}
                accept={(readings) => {
                  setPending((old) => [...old, ...readings]);
                  visit("review");
                }}
              />
            ) : (
              <>
                <Report
                  readings={pending}
                  protocols={clinic.protocols}
                  lang={lang}
                  patient={person}
                  remove={(i) => {
                    if (pending.length === 1) {
                      open("discard");
                      return;
                    }
                    setPending((old) => old.filter((_, j) => j !== i));
                  }}
                />
                <div className="actions under">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => visit("setup")}
                  >
                    <Plus />
                    {t("قياس آخر", "Add measurement")}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !pending.length}
                    onClick={save}
                  >
                    {busy
                      ? t("جارٍ الحفظ…", "Saving…")
                      : person
                        ? t("حفظ الجلسة", "Save session")
                        : t("اختيار مريض للحفظ", "Select patient to save")}
                  </button>
                  <button
                    type="button"
                    className="text danger"
                    onClick={() => open("discard")}
                  >
                    {t("إلغاء الجلسة", "Discard session")}
                  </button>
                </div>
              </>
            )}
          </>
        ) : !loaded ? (
          <div className="loading" />
        ) : !user ? (
          <section className="empty panel">
            <LockKeyhole />
            <h1>
              {tab === "patients"
                ? t("ملفات المرضى", "Patient records")
                : t("سجل الجلسات", "Session history")}
            </h1>
            <p>
              {t(
                "سجّل الدخول للوصول إلى سجلاتك الخاصة.",
                "Sign in to access your private records.",
              )}
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => open("login")}
            >
              <LogIn />
              {t("تسجيل الدخول", "Sign in")}
            </button>
            <button
              type="button"
              className="text"
              onClick={() => {
                setChooseAfter(false);
                open("signup");
              }}
            >
              {t("إنشاء حساب معالج", "Create therapist account")}
            </button>
          </section>
        ) : tab === "patients" ? (
          profile ? (
            <Progress
              lang={lang}
              patient={profile}
              sessions={clinic.sessions.filter((s) => s.patientId === file)}
              back={() => setFile("")}
              edit={() => open("edit")}
              measure={() => startFor(profile)}
              report={openReport}
            />
          ) : (
            <section>
              <div className="page-heading">
                <h1>{t("المرضى", "Patients")}</h1>
                <button
                  type="button"
                  className="primary"
                  onClick={() => open("new")}
                >
                  <UserRoundPlus />
                  {t("مريض جديد", "New patient")}
                </button>
              </div>
              <div className="panel padded">
                <PatientList
                  lang={lang}
                  list={clinic.patients}
                  pick={(p) => setFile(p.id)}
                />
              </div>
            </section>
          )
        ) : (
          <>
            <div className="page-heading">
              <h1>{t("سجل الجلسات", "Session history")}</h1>
              <button
                type="button"
                className="primary"
                onClick={() => nav("measure")}
              >
                <Plus />
                {t("قياس جديد", "New measurement")}
              </button>
            </div>
            <Visits lang={lang} clinic={clinic} report={openReport} />
          </>
        )}
        <footer>
          <span>
            <ShieldCheck size={17} />
            {t(
              "تُعالج الصورة على جهازك دون حفظ صور أو فيديو",
              "Video stays on this device and is never saved",
            )}
          </span>
          <span>
            {t(
              "نسخة بحثية قيد التحقق السريري",
              "Research version awaiting clinical validation",
            )}
          </span>
        </footer>
      </main>
      {layer && (
        <Modal
          lang={lang}
          wide={
            layer === "protocols" ||
            layer === "report" ||
            layer === "edit" ||
            layer === "new"
          }
          title={
            {
              login: t("تسجيل الدخول", "Sign in"),
              signup: t("إنشاء حساب معالج", "Create therapist account"),
              reset: t("استعادة الحساب", "Recover account"),
              profile: t("إعدادات الحساب", "Account settings"),
              protocols: t("المراجع السريرية", "Clinical references"),
              recovery: t("احتفظ برمز الاسترداد", "Save your recovery code"),
              new: t("مريض جديد", "New patient"),
              choose: t("اختيار مريض", "Select patient"),
              edit: t("تعديل ملف المريض", "Edit patient"),
              help: t("دليل القياس", "Measurement guide"),
              discard: t("إلغاء الجلسة؟", "Discard session?"),
              report: t("تقرير الجلسة", "Session report"),
            }[layer]
          }
          close={() => {
            if (!busy) {
              if (
                layer === "recovery" &&
                recovery &&
                !confirm(
                  t(
                    "لن يظهر رمز الاسترداد مجددًا. هل حفظته في مكان آمن؟",
                    "This recovery code will not appear again. Have you saved it somewhere safe?",
                  ),
                )
              )
                return;
              open(null);
              setChooseAfter(false);
              setRecovery("");
            }
          }}
        >
          {layer === "protocols" ? (
            <Protocols
              lang={lang}
              items={clinic.protocols ?? []}
              post={post}
              busy={busy}
              initial={setup.movement}
            />
          ) : layer === "choose" ? (
            <>
              <PatientList list={clinic.patients} lang={lang} pick={choose} />
              <button
                type="button"
                className="primary full"
                onClick={() => open("new")}
              >
                <UserRoundPlus />
                {t("إضافة مريض", "Add patient")}
              </button>
            </>
          ) : layer === "new" || layer === "edit" ? (
            <PatientForm
              patient={layer === "edit" ? profile : undefined}
              lang={lang}
              post={post}
              busy={busy}
              done={(p) => {
                if (tab === "measure") choose(p);
                else {
                  setFile(p.id);
                  open(null);
                }
              }}
            />
          ) : layer === "report" && report ? (
            <Report
              lang={lang}
              visit={report}
              readings={report.readings}
              patient={clinic.patients.find((p) => p.id === report.patientId)}
            />
          ) : layer === "discard" ? (
            <>
              <p>
                {t(
                  "ستفقد جميع المحاولات غير المحفوظة.",
                  "All unsaved trials will be lost.",
                )}
              </p>
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => open(null)}
                >
                  {t("رجوع", "Go back")}
                </button>
                <button
                  type="button"
                  className="primary destructive"
                  onClick={() => {
                    setPending([]);
                    visit("setup");
                  }}
                >
                  {t("إلغاء الجلسة", "Discard session")}
                </button>
              </div>
            </>
          ) : layer === "recovery" ? (
            <>
              <p>
                {t(
                  "استخدم هذا الرمز مع بريدك لتغيير كلمة المرور إذا نسيتها. سيظهر مرة واحدة فقط.",
                  "Keep this code safe. It is shown once and is needed with your email to reset your password.",
                )}
              </p>
              <code dir="ltr">{recovery}</code>
              <button
                type="button"
                className="primary full"
                onClick={() => {
                  setRecovery("");
                  authDone();
                }}
              >
                {t("حفظت الرمز", "I saved the code")}
              </button>
            </>
          ) : layer === "help" ? (
            <div className="guide-copy">
              <h3>{t("القياس والمعايرة", "Measurement and calibration")}</h3>
              <p>
                {t(
                  "اختر أحد المفاصل من الرسم، ثم حدّد الطرف والحركة ونوع المساعدة. تستطيع تجربة القياس قبل تسجيل الدخول.",
                  "Pick a joint on the diagram, then choose the side, movement and assistance. You can try a measurement before signing in.",
                )}
              </p>
              <p>
                {t(
                  "ثبّت الكاميرا واتبع تعليمات الوضعية. راجع مواضع النقاط على الطرف المقصود قبل البدء.",
                  "Steady the camera and follow positioning instructions. Verify the landmarks on the intended limb before starting.",
                )}
              </p>
              <p>
                {t(
                  "إذا كان الهاتف قائمًا ومواجهًا لمستوى الحركة، اختر «معايرة تلقائية بالحساسات». تصحّح الحساسات دوران الصورة فقط. للتصوير من أعلى أو لتصحيح المنظور، ضع المربّع في مستوى الحركة. أعد المعايرة إذا حرّكت الهاتف.",
                  "With an upright phone facing the movement plane, choose “Calibrate with phone sensors” to correct image roll. Use a square in the movement plane for overhead views or perspective correction. Recalibrate whenever the phone moves.",
                )}
              </p>
              <h3>
                {t("حساب المعالج والخصوصية", "Therapist accounts and privacy")}
              </h3>
              <p>
                {t(
                  "أثناء الجلسة يمكنك تكرار الحركة أو إضافة حركة أخرى. اختر مريضًا وسجّل الدخول لحفظ النتائج.",
                  "Repeat or add measurements in the same session. Sign in and select a patient to save results.",
                )}
              </p>
              <p>
                {t(
                  "يُحفظ ملف المريض والنتائج على الخادم ضمن حسابك. تُعالَج صور الكاميرا وبيانات الميل على جهازك دون حفظها. تُحفظ صورة الملف الشخصي فقط إذا رفعتها باختيارك. عند مشاركة جهاز، سجّل الخروج واحتفظ بالتقارير التي نزّلتها في مكان خاص.",
                  "The server stores patient records and results under your account. Camera frames and tilt data are processed locally and discarded. An optional profile photo is stored if you upload one. Sign out on shared devices and keep downloaded reports private.",
                )}
              </p>
              <p className="notice">
                {t(
                  "القراءات تقديرية لأغراض البحث. استخدم بيانات اختبار فقط حتى انتهاء التحقق السريري ومراجعة خصوصية الاستضافة.",
                  "Measurements are research estimates. Use test records only pending clinical validation and hosting privacy review.",
                )}
              </p>
            </div>
          ) : (
            <Access
              key={layer}
              layer={layer}
              user={user}
              post={post}
              lang={lang}
              busy={busy}
              open={open}
              done={authDone}
              exit={() => {
                clearPrivate();
                nav("measure");
              }}
            />
          )}
          {showError}
        </Modal>
      )}
    </>
  );
}
