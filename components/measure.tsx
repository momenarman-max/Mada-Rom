import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera as CameraIcon,
  Check,
  Mic,
  MicOff,
  RotateCcw,
  SwitchCamera,
  Volume2,
  Video,
  VideoOff,
  Square,
  Play,
  Focus,
  UserRound,
} from "lucide-react";
import {
  local,
  fullName,
  type Lang,
  type Setup,
  round,
  fingerJoint,
  sideName,
  movementName,
} from "@/lib/labels";
import type { Reading } from "@/lib/model";
import { movements } from "@/lib/catalog";
import { LiveAngle, Trial } from "@/lib/trial";
import { elbowNeedsCloserView, elbowOverlap } from "@/lib/elbow-view";
import { projectionSign, verticalReference, type Frame } from "@/lib/geometry";
import type { Calibration } from "@/lib/calibration";
import { collecting, watchLevel, type LevelState } from "@/lib/phone-level";
import { CalibrationControls, ReferenceLayer, type Draft } from "./calibration";
import { silence, speak, listen, type VoiceCommand } from "@/lib/audio";
import { Select } from "./ui";

type Arguments = { lang: Lang; setup: Setup };
function Landmarks({ setup, lang }: Arguments) {
  const { movement: id, method } = setup,
    t = local(lang);
  const labels =
    id <= 4
      ? t("الورك، الكتف، المرفق", "Hip, shoulder, elbow")
      : id <= 6
        ? t("المرفق، الرسغ", "Elbow, wrist")
        : id <= 8
          ? t(
              "الكتف المقابل، الكتف المقاس، المرفق",
              "Opposite shoulder, measured shoulder, elbow",
            )
          : id <= 10
            ? t("الكتف، المرفق، الرسغ", "Shoulder, elbow, wrist")
            : id <= 12
              ? t(
                  "قاعدة الخنصر، قاعدة السبابة",
                  "Little finger base, index finger base",
                )
              : id <= 16
                ? t(
                    "المرفق، الرسغ، قاعدة الوسطى",
                    "Elbow, wrist, middle finger base",
                  )
                : fingerJoint(id) === "MCP" && id >= 21
                  ? t(
                      "الرسغ، قاعدة الإصبع، المفصل التالي",
                      "Wrist, finger base, next joint",
                    )
                  : t(
                      "النقطة السابقة للمفصل، المفصل، النقطة التالية",
                      "Adjacent landmark, selected joint, next landmark",
                    );
  if (method === "pencil")
    return (
      <p>
        {t(
          "عند إمكانية الإمساك بالقلم، ضع علامة خضراء أسفله وزرقاء أعلاه باتجاه الإبهام. ابدأ بالقلم عموديًا.",
          "If gripping is possible, mark the pencil bottom green and its top blue, toward the thumb. Start upright.",
        )}
      </p>
    );
  return (
    <p>
      {method === "markers" && (
        <strong>
          {([5, 6, 11, 12].includes(id)
            ? t("بالأخضر ثم الأزرق", "Green then blue")
            : t("بالأحمر ثم الأخضر ثم الأزرق", "Red, green then blue")) + " — "}
        </strong>
      )}
      {labels}
    </p>
  );
}
function Illustration({ id, side }: { id: number; side: Setup["side"] }) {
  const elbow = id === 9 || id === 10,
    rotate = id === 5 || id === 6 || id === 11 || id === 12;
  const horizontal = id === 7 || id === 8,
    front = id === 3 || id === 4,
    upper = id <= 4 || horizontal;
  // Schematic screen angles in degrees, relative to the downward ray. The
  // example endpoints only illustrate direction. They never enter scoring.
  const bend = id < 21 ? -142 : -25;
  const [start, end] =
    [
      [0, -115],
      [0, 36],
      [0, 115],
      [83, 0],
      [-180, -116],
      [-180, -244],
      [-180, -90],
      [-90, -202],
      [0, -116],
      [-110, 0],
      [-180, -110],
      [-180, -250],
      [-90, -35],
      [-90, -145],
      [-180, -148],
      [-180, -198],
    ][id - 1] ?? (id % 2 ? [-90, bend] : [bend, -90]);
  const origin = front
    ? "translate(198 99)"
    : id <= 2
      ? "translate(136 99)"
      : elbow
        ? "translate(148 145)"
        : "translate(165 151)";
  return (
    <svg
      className="instruction-drawing"
      viewBox="0 0 330 270"
      aria-hidden="true"
    >
      <g
        transform={side === "left" ? "translate(330 0) scale(-1 1)" : undefined}
      >
        <g transform={origin}>
          {horizontal ? (
            <>
              <rect
                className="ghost"
                x="-99"
                y="-14"
                width="107"
                height="32"
                rx="16"
              />
              <circle className="ghost" cx="-49" r="29" />
            </>
          ) : upper ? (
            <g transform={front ? "scale(-1 1)" : undefined}>
              <circle className="ghost" r="28" cx="-37" cy="-40" />
              <path
                className="ghost"
                d="M-76 129V19Q-72 -7 -40 -7H-12Q1 -7 1 9V129"
              />
            </g>
          ) : rotate ? (
            <circle className="ghost" r="26" />
          ) : (
            <path
              className="fixed"
              d={
                elbow
                  ? "M0 -110V0"
                  : id === 15 || id === 16
                    ? "M0 89V0"
                    : "M-100 0H0"
              }
            />
          )}
          <path
            className="track-arc"
            d={`M${-74 * Math.sin((start * Math.PI) / 180)} ${74 * Math.cos((start * Math.PI) / 180)} A74 74 0 0 ${end > start ? 1 : 0} ${-74 * Math.sin((end * Math.PI) / 180)} ${74 * Math.cos((end * Math.PI) / 180)}`}
          />
          {[start, end].map((a, i) => (
            <g
              key={a}
              className={i ? "swing" : "ghost-arm"}
              style={
                {
                  "--from": start + "deg",
                  "--to": end + "deg",
                  transform: "rotate(" + a + "deg)",
                } as React.CSSProperties
              }
            >
              <path className="moving" d="M0 0V110" />
              {upper && <circle className="pivot" r="6" cy="60" />}
              <circle className="pivot" r="5" cy="110" />
            </g>
          ))}
          <circle className="pivot" r="10" />
          <circle r="4" fill="currentColor" />
        </g>
      </g>
    </svg>
  );
}
export function Guide({
  lang,
  setup,
  change,
  next,
}: Arguments & { change: (s: Partial<Setup>) => void; next: () => void }) {
  const t = local(lang),
    id = setup.movement,
    m = movements[id - 1],
    msg = m.instruction[lang],
    [audioFail, setFail] = useState(false);
  const explain = useCallback(() => {
    setFail(false);
    speak(lang, id, msg, () => setFail(true));
  }, [lang, id, msg]);
  useEffect(() => {
    if (setup.voice) explain();
    return silence;
  }, [setup.voice, explain]);
  return (
    <div className="workbench guide">
      <section className="panel diagram">
        <h2>{movementName(lang, id)}</h2>
        <p>
          {sideName(lang, setup.side)} / {setup.mode}
        </p>
        <Illustration id={id} side={setup.side} />
        <p>{t("رسم توضيحي لاتجاه الحركة", "Illustration of the motion")}</p>
        <button type="button" className="secondary" onClick={explain}>
          <Volume2 />
          {t("استماع للتعليمات", "Play instructions")}
        </button>
        {audioFail && (
          <small>
            {t(
              "تعذّر تشغيل الصوت. استخدم التعليمات المكتوبة.",
              "Audio unavailable. Follow the written directions.",
            )}
          </small>
        )}
      </section>
      <section className="panel settings guide-copy">
        <h2>
          <Focus />
          {t("الاستعداد للقياس", "Prepare to measure")}
        </h2>
        <div>
          <h3>
            <CameraIcon />
            {t("الكاميرا", "Camera")}
          </h3>
          <p>{m.view[lang]}</p>
        </div>
        <div>
          <h3>
            <UserRound />
            {t("وضعية المريض", "Patient position")}
          </h3>
          <p>{msg}</p>
        </div>
        <div>
          <h3>
            <Scan />
            {t("المعالم المطلوبة", "Landmarks in view")}
          </h3>
          <Landmarks lang={lang} setup={setup} />
        </div>
        <div className="pair">
          <label>
            {t("التتبّع", "Tracking")}
            <Select
              value={setup.method}
              onChange={(e) =>
                change({ method: e.target.value as Setup["method"] })
              }
            >
              <option value="auto">{t("تلقائي", "Automatic")}</option>
              <option value="markers">
                {t("علامات ملوّنة", "Color markers")}
              </option>
              {[11, 12].includes(id) && (
                <option value="pencil">{t("قلم معلّم", "Marked pencil")}</option>
              )}
            </Select>
          </label>
          {setup.method === "auto" && (id <= 10 || (id > 12 && id <= 16)) && (
            <label>
              {t("نموذج الجسم", "Body model")}
              <Select
                value={setup.quality}
                onChange={(e) =>
                  change({ quality: e.target.value as Setup["quality"] })
                }
              >
                <option value="full">Full</option>
                <option value="heavy">Full + Heavy</option>
              </Select>
            </label>
          )}
        </div>
        {setup.method !== "auto" && (
          <small>
            {t(
              "طريقة تجريبية. استخدم ألوانًا واضحة ومنفردة وتحقق من الجهة. تجنّب ملامسة الجلد المصاب.",
              "Experimental. Use unique bright colors and verify the side. Avoid injured skin.",
            )}
          </small>
        )}
        <button type="button" className="primary go" onClick={next}>
          <Video />
          {t("تشغيل الكاميرا", "Enable camera")}
        </button>
      </section>
    </div>
  );
}
function Scan() {
  return <Focus />;
}
type Status =
  | "loading"
  | "ready"
  | "denied"
  | "missing"
  | "unavailable"
  | "insecure"
  | "stopped";
type Phase = "preview" | "countdown" | "starting" | "moving" | "review";
function Overlay({
  frame,
  factor,
  setup,
}: {
  frame: Frame;
  factor: number;
  setup: Setup;
}) {
  const w = 1000,
    h = 1000 / factor,
    pts = frame.points.map(([x, y]) => [x * w, y * h]);
  const [a, b, c] =
    pts.length === 3 ? pts : [[pts[0][0], pts[0][1] - 100], ...pts];
  const sweep =
    frame.imageSweep ??
    (projectionSign(setup.movement, setup.side) * frame.angle * Math.PI) / 180;
  const angle2 = Math.atan2(c[1] - b[1], c[0] - b[0]),
    angle1 = angle2 - sweep;
  const rad = Math.min(
    57,
    Math.hypot(a[1] - b[1], a[0] - b[0]) * 0.6,
    Math.hypot(c[1] - b[1], c[0] - b[0]) * 0.6,
  );
  const x = (v: number) => b[0] + rad * Math.cos(v),
    y = (v: number) => b[1] + rad * Math.sin(v);
  return (
    <svg aria-hidden="true" className="overlay" viewBox={`0 0 ${w} ${h}`}>
      <polyline
        points={(pts.length === 2
          ? [
              [
                b[0] + rad * 1.35 * Math.cos(angle1),
                b[1] + rad * 1.35 * Math.sin(angle1),
              ],
              b,
              c,
            ]
          : [a, b, c]
        )
          .map((p) => p.join(","))
          .join(" ")}
      />
      <line
        x1={b[0]}
        y1={b[1]}
        x2={b[0] + rad * 1.35 * Math.cos(angle1)}
        y2={b[1] + rad * 1.35 * Math.sin(angle1)}
        strokeDasharray="6 6"
      />
      <path
        d={`M${x(angle1)} ${y(angle1)} A${rad} ${rad} 0 ${Math.abs(sweep) > Math.PI ? 1 : 0} ${sweep > 0 ? 1 : 0} ${x(angle2)} ${y(angle2)}`}
      />
      {pts.map(([x, y], i) => (
        <circle key={["base", "middle", "tip"][i]} cx={x} cy={y} r={9} />
      ))}
    </svg>
  );
}
export function Camera({
  lang,
  setup,
  back,
  accept,
}: Arguments & { back: () => void; accept: (results: Reading[]) => void }) {
  const t = local(lang),
    m = movements[setup.movement - 1];
  const video = useRef<HTMLVideoElement>(null),
    trial = useRef(new Trial());
  const display = useRef(new LiveAngle());
  const dimensions = useRef("");
  const [live, setLive] = useState<ReturnType<LiveAngle["feed"]>>(null);
  const [slowFrames, setSlowFrames] = useState(false);
  const [checkedView, confirmView] = useState(false);
  const [overlapSeen, setOverlapSeen] = useState(false);
  const [status, setStatus] = useState<Status>("loading"),
    [phase, setPhase] = useState<Phase>("preview"),
    [frame, show] = useState<Frame | null>(null);
  const [attempt, retry] = useState(0),
    [count, setCount] = useState(3),
    [facing, face] = useState<"user" | "environment">("user"),
    [aspect, setAspect] = useState(4 / 3);
  const [include, select] = useState<number[]>([]),
    [voice, setVoice] = useState(setup.voice);
  const [mic, setMic] = useState(false),
    [micIssue, issue] = useState(false);
  const [draft, edit] = useState<Draft | null>(null);
  const plane = useRef<Calibration | undefined>(undefined);
  const [calibrated, setCalibrated] = useState<Calibration>();
  const stopLevel = useRef<(() => void) | undefined>(undefined);
  const [level, setLevel] = useState<LevelState>("off");
  const [roll, setRoll] = useState<number>();
  const sampling = collecting(level);
  const apply = useCallback((value?: Calibration, sensorAngle?: number) => {
    display.current.reset();
    setLive(null);
    setSlowFrames(false);
    confirmView(false);
    setOverlapSeen(false);
    if (sensorAngle === undefined) {
      stopLevel.current?.();
      stopLevel.current = undefined;
    }
    setRoll(sensorAngle);
    setLevel("off");
    plane.current = value;
    setCalibrated(value);
    edit(null);
    show(null);
  }, []);
  function autoLevel() {
    const v = video.current;
    if (!v || draft || phase !== "preview" || status !== "ready") return;
    apply();
    stopLevel.current = watchLevel(v, setLevel, apply, () => {
      apply();
      trial.current = new Trial();
      setPhase("preview");
      select([]);
    });
  }
  const voiceRef = useRef<null | (() => void)>(null),
    latest = useRef<(s: VoiceCommand) => void>(() => {}),
    isReview = phase === "review";
  const state = useRef({ phase, lang, voice });
  state.current = { phase, lang, voice };
  const cue = useRef<(id: string) => void>(() => {});
  cue.current = (id) => {
    if (voice)
      speak(
        lang,
        id,
        {
          start: t("ابدأ الحركة الآن", "Begin the movement now"),
          done: t("انتهى القياس", "Measurement complete"),
          ready: t("اثبت في وضعية البداية", "Hold the start position"),
        }[id]!,
      );
  };
  const reset = () => {
    apply();
    trial.current = new Trial();
    setPhase("preview");
    select([]);
    show(null);
    retry((v) => v + 1);
  };
  const finish = () => {
    setPhase("review");
    cue.current("done");
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: each retry must reopen the hardware even when settings are unchanged.
  useEffect(() => {
    if (isReview) return;
    let stream: MediaStream | undefined,
      tracker:
        | Awaited<ReturnType<typeof import("@/lib/tracking").createTracker>>
        | undefined,
      closed = false,
      raf = 0,
      prev = -1,
      longGaps = 0,
      latestTime = performance.now();
    const v = video.current!;
    function stop() {
      closed = true;
      stopLevel.current?.();
      cancelAnimationFrame(raf);
      tracker?.close();
      stream?.getTracks().forEach((x) => {
        x.stop();
      });
      if (v.srcObject === stream) v.srcObject = null;
    }
    const fail = (s: Status) => {
      if (!closed) {
        stop();
        apply();
        show(null);
        setStatus(s);
      }
    };
    function tick() {
      if (closed) return;
      const began = performance.now();
      if (v.readyState >= 2 && prev !== v.currentTime) {
        const gap = began - latestTime;
        prev = v.currentTime;
        latestTime = performance.now();
        try {
          const f = tracker!.read(
            plane.current,
            state.current.phase === "preview",
          );
          const reading = display.current.feed(f, latestTime);
          longGaps = f && gap > 800 ? longGaps + 1 : 0;
          setSlowFrames(!reading && longGaps >= 2);
          setLive(reading);
          show(f);
          if (
            state.current.phase === "moving" ||
            state.current.phase === "starting"
          ) {
            const current = trial.current;
            const initial = current.start === undefined;
            current.feed(f, latestTime);
            if (elbowOverlap(setup.movement, f, v.videoWidth / v.videoHeight))
              setOverlapSeen(true);
            if (initial && current.start !== undefined) {
              setPhase("moving");
              cue.current("start");
            }
            if (current.complete) {
              setPhase("review");
              cue.current("done");
              stop();
              return;
            }
          }
        } catch {
          fail("unavailable");
          return;
        }
      } else if (performance.now() - latestTime > 800) {
        display.current.reset();
        setLive(null);
        show(null);
        trial.current.feed(null, performance.now());
        if (performance.now() - latestTime > 12000) {
          fail("stopped");
          return;
        }
      }
      // Leave a frame for buttons and painting when CPU inference is slow.
      raf =
        performance.now() - began > 45
          ? requestAnimationFrame(() => {
              if (!closed) raf = requestAnimationFrame(tick);
            })
          : requestAnimationFrame(tick);
    }
    async function run() {
      setStatus("loading");
      if (!navigator.mediaDevices?.getUserMedia) {
        fail("insecure");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30 },
          },
        });
        if (closed) {
          stream.getTracks().forEach((x) => {
            x.stop();
          });
          return;
        }
        stream.getVideoTracks()[0].onended = () => fail("stopped");
        v.srcObject = stream;
        await v.play();
        if (closed) return;
        setAspect(v.videoWidth / v.videoHeight);
      } catch (e) {
        fail(
          e instanceof DOMException &&
            ["NotAllowedError", "SecurityError"].includes(e.name)
            ? "denied"
            : "missing",
        );
        return;
      }
      try {
        const { createTracker } = await import("@/lib/tracking");
        if (closed) return;
        tracker = await createTracker(
          v,
          setup.movement,
          setup.side,
          setup.method,
          setup.quality,
        );
        if (closed) {
          tracker.close();
          return;
        }
        setStatus("ready");
        latestTime = performance.now();
        tick();
      } catch {
        fail("unavailable");
      }
    }
    const hide = () => {
      if (document.hidden) {
        silence();
        fail("stopped");
      }
    };
    document.addEventListener("visibilitychange", hide);
    run();
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [attempt, facing, isReview, setup, apply]);
  const visible = status === "ready" && !!frame && !!live;
  useEffect(() => {
    if (phase !== "countdown") return;
    if (!visible) {
      setCount(3);
      return;
    }
    const tm = setTimeout(() => {
      if (count <= 1) {
        setPhase("starting");
        cue.current("ready");
      } else setCount((v) => v - 1);
    }, 1000);
    return () => clearTimeout(tm);
  }, [phase, count, visible]);
  const ready = status === "ready",
    capturing = phase === "moving" || phase === "starting",
    data = trial.current.readings(setup),
    canStop =
      !!data.length && visible && !!live?.stable && trial.current.stable;
  const overlap = elbowOverlap(setup.movement, frame, aspect);
  const showCloserCue =
    frame?.smallProjection ||
    (!overlap &&
      !frame?.verifyVisibility &&
      !trial.current.opposite &&
      elbowNeedsCloserView(
        setup.movement,
        frame,
        video.current?.videoWidth ?? 0,
        video.current?.videoHeight ?? 0,
        setup.method,
      ));
  const needsReview =
    overlapSeen || trial.current.verifyVisibility || trial.current.smallProjection;
  const start = () => {
    if (draft || sampling) return;
    setCount(3);
    setPhase("countdown");
  };
  const save = () => {
    if (!data.length || (needsReview && !checkedView)) return;
    accept(data.filter((r, i) => i === 0 || include.includes(r.movement)));
  };
  latest.current = (s) => {
    if (isReview) {
      if (s === "repeat") reset();
      else if (s === "accept") save();
    } else if (ready && phase === "preview" && s === "start") start();
    else if (ready && capturing && canStop && s === "stop") finish();
  };
  const recognition = useRef<AbortController | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing the language must close the previous recognition session.
  useEffect(() => {
    function halt() {
      recognition.current?.abort();
      recognition.current = null;
      voiceRef.current?.();
      voiceRef.current = null;
      setMic(false);
    }
    function onVisibility() {
      if (document.hidden) halt();
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      halt();
      silence();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [lang]);
  const toggleMic = async () => {
    if (recognition.current) {
      recognition.current.abort();
      recognition.current = null;
      voiceRef.current?.();
      voiceRef.current = null;
      setMic(false);
      return;
    }
    const controller = new AbortController();
    recognition.current = controller;
    issue(false);
    try {
      const quit = await listen(
        lang,
        (s) => latest.current(s),
        () => {
          if (recognition.current !== controller) return;
          recognition.current = null;
          setMic(false);
          voiceRef.current = null;
        },
        controller.signal,
      );
      if (
        recognition.current !== controller ||
        document.hidden ||
        lang !== state.current.lang
      ) {
        quit?.();
        return;
      }
      if (!quit) recognition.current = null;
      voiceRef.current = quit;
      setMic(!!quit);
      issue(!quit);
    } catch {
      if (recognition.current !== controller) return;
      recognition.current = null;
      issue(true);
    }
  };
  const hint = {
    loading: t("جارٍ تجهيز الكاميرا والتتبّع…", "Preparing camera and tracking…"),
    ready: "",
    denied: t(
      "الوصول للكاميرا مرفوض. اسمح به من إعدادات الموقع في المتصفح ثم أعد المحاولة.",
      "Camera blocked. Allow camera access in site settings and retry.",
    ),
    missing: t(
      "تعذّر فتح الكاميرا. تأكد من توصيلها وأغلق التطبيقات التي تستخدمها.",
      "Camera unavailable. Connect it or close other apps using it.",
    ),
    insecure: t(
      "الكاميرا تحتاج إلى متصفح حديث واتصال HTTPS أو localhost.",
      "Use a supported browser with HTTPS or localhost.",
    ),
    unavailable: t(
      "تعذّر تشغيل نموذج التتبّع. أعد المحاولة أو غيّر طريقة التتبّع.",
      "Could not run tracking. Retry or choose a different method.",
    ),
    stopped: t(
      "توقّف بث الكاميرا. أعد تشغيلها للمتابعة.",
      "Camera stopped. Restart to continue.",
    ),
  }[status];
  const title = fullName(lang, { ...setup, start: 0, end: 0 });
  if (isReview && data.length)
    return (
      <div className="panel padded result-box">
        <h2>{title}</h2>
        <p>
          {t(
            "راجع القراءة قبل إضافتها للجلسة.",
            "Review the reading before adding it to the visit.",
          )}
        </p>
        {mic && (
          <button type="button" className="text" onClick={toggleMic}>
            <MicOff />
            {t("إيقاف الأوامر الصوتية", "Turn off voice commands")}
          </button>
        )}
        <div className="stats">
          {[
            t("البداية", "Start"),
            t("أقصى قراءة مستقرة", "Stable peak"),
            t("المدى المتاح", "Excursion"),
          ].map((s, i) => (
            <div key={s}>
              <span>{s}</span>
              <bdi dir="ltr">
                {
                  [
                    data[0].start,
                    data[0].end,
                    round(Math.abs(data[0].end - data[0].start)),
                  ][i]
                }
                °
              </bdi>
            </div>
          ))}
        </div>
        {needsReview && (
          <div className="notice">
            <p>
              {overlapSeen
                ? t(
                    "ظهر الساعد قريبًا من العضد في الصورة. إذا لم تتمكن من تمييز الكتف والمرفق والرسغ طوال الحركة، أعد القياس من الجانب بعد ضبط الكاميرا.",
                    "The forearm and upper arm appeared close together. If you could not distinguish the shoulder, elbow and wrist throughout the movement, reposition the camera and repeat from the side.",
                  )
                : t(
                    "كانت بعض النقاط متقاربة في الصورة. أعد القياس من مسافة أقرب إذا لم تستطع التأكد من مواضعها.",
                    "Some landmarks were close together in the image. Repeat from closer if you could not verify their positions.",
                  )}
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={checkedView}
                onChange={(e) => confirmView(e.target.checked)}
              />
              {t(
                "تحققت من مواضع النقاط أثناء القياس",
                "I verified the landmark positions during the trial",
              )}
            </label>
          </div>
        )}
        {data.slice(1).map((r) => (
          <label className="check" key={r.movement}>
            <input
              type="checkbox"
              checked={include.includes(r.movement)}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? [...include, r.movement]
                    : include.filter((k) => k !== r.movement),
                )
              }
            />
            {t("إضافة", "Include")} {fingerJoint(r.movement)}{" "}
            <bdi>
              {r.start}° → {r.end}°
            </bdi>
          </label>
        ))}
        <div className="actions">
          <button
            type="button"
            className="primary"
            onClick={save}
            disabled={needsReview && !checkedView}
          >
            <Check />
            {t("اعتماد المحاولة", "Accept trial")}
          </button>
          <button type="button" className="secondary" onClick={reset}>
            <RotateCcw />
            {t("إعادة", "Repeat")}
          </button>
          <button type="button" className="text" onClick={back}>
            {t("إلغاء", "Cancel")}
          </button>
        </div>
      </div>
    );
  return (
    <div className="workbench live">
      <div className="video panel" dir="ltr">
        <div className="feed" style={{ aspectRatio: aspect }}>
          <video
            muted
            autoPlay
            playsInline
            ref={video}
            onResize={(event) => {
              const v = event.currentTarget;
              if (!v.videoWidth || !v.videoHeight) return;
              const ratio = v.videoWidth / v.videoHeight;
              const size = v.videoWidth + "x" + v.videoHeight;
              const resized =
                !!dimensions.current && dimensions.current !== size;
              dimensions.current = size;
              setAspect(ratio);
              const changed =
                plane.current &&
                (plane.current.width !== v.videoWidth ||
                  plane.current.height !== v.videoHeight);
              if (
                (capturing || phase === "countdown") &&
                (changed || resized || Math.abs(ratio - aspect) > 0.01)
              )
                reset();
              else if (resized || changed || draft || sampling) apply();
            }}
          />
          {ready && draft && (
            <ReferenceLayer
              lang={lang}
              aspect={aspect}
              draft={draft}
              edit={edit}
            />
          )}
          {frame && ready && !draft && !sampling && (
            <Overlay frame={frame} factor={aspect} setup={setup} />
          )}
        </div>
        {!ready ? (
          <div
            className="veil"
            dir={lang === "ar" ? "rtl" : "ltr"}
            role="status"
          >
            {status === "loading" ? (
              <CameraIcon size={36} />
            ) : (
              <VideoOff size={36} />
            )}
            <p>{hint}</p>
            {status !== "loading" && (
              <button type="button" className="secondary" onClick={reset}>
                <RotateCcw />
                {t("إعادة المحاولة", "Retry camera")}
              </button>
            )}
          </div>
        ) : draft || sampling ? null : phase === "countdown" && visible ? (
          <div className="veil count">{count}</div>
        ) : (
          <div className="live-reading">
            <strong dir="ltr" className="angle">
              {frame && live ? live.angle + "°" : "—"}
            </strong>
            <span
              dir={lang === "ar" ? "rtl" : "ltr"}
              data-stable={
                !!frame &&
                live?.stable &&
                !showCloserCue &&
                !frame.verifyVisibility
              }
            >
              {!frame ? (
                t("بانتظار النقاط", "Finding landmarks")
              ) : showCloserCue ? (
                t("اقترب قليلًا", "Move closer")
              ) : frame.verifyVisibility ? (
                t("تحقّق من النقاط", "Check landmarks")
              ) : !live ? (
                t("جارٍ التحقّق", "Checking")
              ) : live.stable ? (
                <>
                  {t("ثابتة", "Steady")} · {t("التذبذب", "Spread")}{" "}
                  <bdi dir="ltr">{live.span}°</bdi>
                </>
              ) : (
                t("متغيّرة", "Changing")
              )}
            </span>
          </div>
        )}
      </div>
      <section className="panel settings guide-copy">
        <h2>{title}</h2>
        <p>{m.instruction[lang]}</p>
        <Landmarks setup={setup} lang={lang} />
        {ready && phase === "preview" && !draft && !calibrated && (
          <div className="auto-level">
            <button
              type="button"
              className="secondary"
              onClick={sampling ? () => apply() : autoLevel}
            >
              <Focus />
              {sampling
                ? t("إلغاء المعايرة", "Cancel calibration")
                : t("معايرة تلقائية بالحساسات", "Calibrate with phone sensors")}
            </button>
            <p
              role="status"
              className={level === "off" || level === "sampling" ? "" : "error"}
            >
              {
                {
                  off: t(
                    "للهاتف القائم والمواجه للحركة. تصحّح دوران الصورة فقط، دون مربّع أو خيط.",
                    "For an upright phone facing the movement plane. Corrects roll only, without a square or string.",
                  ),
                  sampling: t(
                    "ثبّت الهاتف للحظات حتى تكتمل المعايرة.",
                    "Hold the phone still while calibrating.",
                  ),
                  upright: t(
                    "اجعل الهاتف قائمًا والشاشة باتجاهك. للتصوير من أعلى استخدم المربّع.",
                    "Hold the phone upright. Use a square for overhead views.",
                  ),
                  denied: t(
                    "لم نحصل على إذن الحساسات. يمكنك استخدام المعايرة اليدوية.",
                    "Sensor permission was not granted. Manual calibration is available.",
                  ),
                  unavailable: t(
                    "تعذّر تأكيد اتجاه الهاتف أو العدسة. استخدم المعايرة اليدوية.",
                    "Phone or lens orientation unavailable. Use manual calibration.",
                  ),
                  unstable: t(
                    "لم تصل قراءات ثابتة لهاتف قائم. أعد المحاولة أو استخدم المربّع.",
                    "No stable upright readings. Retry or use a square.",
                  ),
                  moved: t(
                    "تغيّر ميل الهاتف. أُلغيت المعايرة والمحاولة. ثبّت الهاتف وأعد المعايرة.",
                    "Phone tilt changed. Trial and calibration cleared. Recalibrate with a steady phone.",
                  ),
                }[level]
              }
            </p>
          </div>
        )}
        {ready && phase === "preview" && roll !== undefined && (
          <span role="status">
            {t("دوران الصورة حسب الحساسات", "Sensor roll")}{" "}
            <bdi dir="ltr">{round(roll)}°</bdi>
          </span>
        )}
        {ready && phase === "preview" && !sampling && (
          <CalibrationControls
            lang={lang}
            draft={draft}
            edit={edit}
            width={video.current?.videoWidth ?? 0}
            height={video.current?.videoHeight ?? 0}
            applied={calibrated}
            apply={apply}
            vertical={verticalReference(setup.movement)}
          />
        )}
        {ready && !draft && !sampling && (
          <div role="status" className="notice">
            {phase === "countdown" && !visible
              ? t(
                  "بانتظار وضوح النقاط. يبدأ العدّ تلقائيًا عند ظهورها.",
                  "Waiting for landmarks. Countdown begins automatically when visible.",
                )
              : !frame
                ? t(
                    "لم تظهر النقاط بوضوح. تحقق من موضع الكاميرا والجانب المحدد.",
                    "Landmarks missing. Check the camera and selected side.",
                  )
                : slowFrames
                  ? t(
                      "الإطارات متباعدة ولا يمكن تأكيد الزاوية. أغلِق التطبيقات الثقيلة أو جرّب متصفّحًا أو جهازًا أسرع.",
                      "Frames are too far apart to confirm an angle. Close demanding apps or try a faster browser or device.",
                    )
                  : showCloserCue
                    ? t(
                        "قرّب الكاميرا مع إبقاء كل النقاط ظاهرة. قِصر المسافة بينها يزيد حساسية الزاوية لأي خطأ صغير.",
                        "Move closer while keeping all landmarks in view. Short segments magnify small tracking errors.",
                      )
                    : trial.current.opposite
                      ? t(
                          "الحركة بعكس الاتجاه المختار. تحقّق من الجهة ووضعية الكاميرا قبل المتابعة.",
                          "Movement is reversed. Check the selected side and camera position before continuing.",
                        )
                      : phase === "moving"
                        ? t(
                            "تحرّك ثم اثبت عند نهاية الحركة ضمن حدود الراحة. قد يحتاج تأكيد الثبات عدة ثوانٍ.",
                            "Move, then hold at the end if comfortable. Confirming a steady reading may take a few seconds.",
                          )
                        : phase === "starting"
                          ? t("ثبّت وضعية البداية.", "Hold the start position.")
                          : verticalReference(setup.movement) && !calibrated
                            ? t(
                                "زاوية الدوران تتأثر بميل الهاتف. عاير الاتجاه الرأسي قبل البدء وحافظ على محاذاة العدسة.",
                                "Phone roll changes this angle. Calibrate vertical before starting and keep the lens aligned.",
                              )
                            : t(
                                "تحقق من تطابق النقاط قبل البدء.",
                                "Check landmark alignment before starting.",
                              )}
          </div>
        )}
        {overlap && ready && !draft && (
          <p className="error" role="status">
            {t(
              "قد يحجب الساعد جزءًا من العضد. تحقّق من نقاط الكتف والمرفق والرسغ. إذا تداخلت، أعد القياس بكاميرا جانبية مقابلة لمستوى الحركة.",
              "The forearm may hide the upper arm. Check the shoulder, elbow and wrist points. If they overlap, repeat with a side view facing the plane of motion.",
            )}
          </p>
        )}
        {!overlap && frame?.verifyVisibility && ready && !draft && (
          <p className="error" role="status">
            {setup.movement <= 10
              ? t(
                  "راجع جهة الذراع ومواضع النقاط. افصل الذراعين ووجّه العدسة مقابل مستوى الحركة، ثم أعد القياس إذا تداخلت النقاط.",
                  "Check the arm side and landmarks. Separate the arms, face the camera toward the plane of movement and repeat if the points overlap.",
                )
              : setup.movement === 11 || setup.movement === 12
                ? t(
                    "تحقّق من موضع النقطتين عند قاعدة الخنصر وقاعدة السبابة. أعد القياس إذا تبدّل موضعهما أو اختفت إحداهما.",
                    "Check the points at the bases of the little and index fingers. Repeat if they swap places or either is hidden.",
                  )
                : t(
                    "تحقّق من ظهور المفاصل على الإصبع المحدد. أعد القياس إذا حجب إصبع أو جسم آخر إحدى النقاط.",
                    "Check the landmarks on the selected finger. Repeat if another finger or object hides a joint.",
                  )}
          </p>
        )}
        {capturing && (
          <p>
            {t("البداية", "Start")} <bdi>{trial.current.start ?? "—"}°</bdi> /{" "}
            {t("الأقصى", "Peak")} <bdi>{trial.current.peak ?? "—"}°</bdi>
          </p>
        )}
        <div className="actions">
          {!capturing && (
            <button
              type="button"
              className="secondary"
              disabled={!ready || phase === "countdown" || !!draft || sampling}
              onClick={() => {
                apply();
                face((f) => (f === "user" ? "environment" : "user"));
              }}
            >
              <SwitchCamera />
              {t("تبديل الكاميرا", "Flip camera")}
            </button>
          )}
          <button
            type="button"
            className="icon"
            title={t("التوجيه الصوتي", "Voice guidance")}
            aria-label={t("التوجيه الصوتي", "Voice guidance")}
            aria-pressed={voice}
            onClick={() => {
              if (voice) silence();
              setVoice(!voice);
            }}
          >
            <Volume2 />
          </button>
          <button
            type="button"
            className="icon"
            title={t("أوامر صوتية محلية", "Local voice commands")}
            aria-label={t("أوامر صوتية محلية", "Local voice commands")}
            aria-pressed={mic}
            onClick={toggleMic}
          >
            {mic ? <Mic /> : <MicOff />}
          </button>
        </div>
        {micIssue && (
          <small>
            {t(
              "التعرّف الصوتي المحلي غير متاح. استخدم الأزرار والعدّ التنازلي.",
              "Local recognition unavailable. Use the buttons and countdown.",
            )}
          </small>
        )}
        {mic && (
          <small>
            {t(
              "الأوامر المتاحة هي ابدأ، أوقف، أعد، اعتمد.",
              "Commands include start, stop, repeat and accept.",
            )}
          </small>
        )}
        {!capturing ? (
          <button
            type="button"
            className="primary go"
            disabled={!ready || !!draft || sampling}
            onClick={phase === "countdown" ? () => setPhase("preview") : start}
          >
            <Play />
            {phase === "countdown"
              ? t("إلغاء العد التنازلي", "Cancel countdown")
              : t("ابدأ بعد 3 ثوانٍ", "Start in 3 seconds")}
          </button>
        ) : (
          <button
            type="button"
            className="primary go"
            disabled={!canStop || !ready}
            onClick={finish}
          >
            <Square />
            {t("إيقاف ومراجعة", "Stop and review")}
          </button>
        )}
        <button type="button" className="text" onClick={back}>
          {t("العودة إلى ضبط الوضعية", "Back to positioning")}
        </button>
      </section>
    </div>
  );
}
