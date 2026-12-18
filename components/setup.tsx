import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowRight,
  Check,
  Expand,
  Hand,
  MousePointerClick,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  ZoomOut,
  PersonStanding,
  HandHelping,
} from "lucide-react";
import { movements } from "@/lib/catalog";
import {
  local,
  type Lang,
  first,
  jointIndex,
  joints,
  modeName,
  sideName,
  fingerJoint,
  type Setup,
} from "@/lib/labels";
import { Select, Switch, Modal } from "./ui";
const marks = [
  [74, 14, 36, 19],
  [54, 46, 16, 43],
  [29, 73, 11, 63],
  [18, 85, 62, 84],
];
function Arm({
  lang,
  value,
  change,
}: {
  lang: Lang;
  value: Setup;
  change: (s: Partial<Setup>) => void;
}) {
  const [big, setBig] = useState(false);
  const t = local(lang),
    isLeft = value.side === "left",
    group = Math.min(jointIndex(value.movement), 3);
  const zoom = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-center the target after a change of zoom, side or selected joint.
  useEffect(() => {
    const area = zoom.current;
    const target = area?.querySelector<HTMLElement>(
      "[data-active=true] .target",
    );
    if (!area || !target) return;
    const box = area.getBoundingClientRect(),
      spot = target.getBoundingClientRect();
    area.scrollBy(
      spot.left - box.left + (spot.width - box.width) / 2,
      spot.top - box.top + (spot.height - box.height) / 2,
    );
  }, [big, group, isLeft]);
  const select = (i: number) =>
    change({ movement: first[i === 3 ? 4 : i], method: "auto" });
  const body = (
    <div className="arm-board" dir="ltr" data-side={value.side}>
      <div className="arm-stage">
        <img
          alt={t("رسم تشريحي للطرف العلوي", "Upper limb anatomy")}
          src="/arm.png"
          draggable="false"
        />
        <svg className="leaders" viewBox="0 0 100 100" aria-hidden="true">
          {marks.map(([x, y, u, v], i) => (
            <path
              key={x}
              className={group === i ? "selected" : ""}
              d={`M${x} ${y} L${x + (i === 3 ? 6 : -6)} ${v} H${u}`}
            />
          ))}
        </svg>
        {marks.map(([x, y, u, v], i) => {
          const n = i === 3 ? t("الأصابع", "Fingers") : joints(lang)[i];
          const pos = (x: number, y: number): CSSProperties => ({
            left: (isLeft ? 100 - x : x) + "%",
            top: y + "%",
          });
          return (
            <div key={n} className="joint-button" data-active={group === i}>
              <button
                type="button"
                className="target"
                tabIndex={-1}
                aria-hidden="true"
                style={pos(x, y)}
                onClick={() => select(i)}
              >
                <i />
              </button>
              <button
                type="button"
                aria-label={n}
                aria-pressed={group === i}
                onClick={() => select(i)}
                className={"pin pin" + i}
                style={pos(u, v)}
              >
                {group === i && <Check size={15} />}
                {n}
              </button>
            </div>
          );
        })}
      </div>
      <div className="viewer-controls">
        <button
          type="button"
          className="icon"
          aria-label={
            big
              ? t("تصغير الرسم", "Zoom out")
              : t("تكبير الرسم", "Enlarge diagram")
          }
          onClick={() => setBig(!big)}
        >
          {big ? <ZoomOut /> : <Expand size={19} />}
        </button>
      </div>
      <div className="arm-help" dir={lang === "ar" ? "rtl" : "ltr"}>
        <MousePointerClick size={18} />
        {t("اضغط على المفصل لتحديده", "Select a joint on the diagram")}
      </div>
    </div>
  );
  return (
    <section className="arm panel" aria-label={t("المفاصل", "Joints")}>
      {body}
      {big && (
        <Modal
          lang={lang}
          wide
          title={t("اختر المفصل", "Select a joint")}
          close={() => setBig(false)}
        >
          <div className="zoom-area" ref={zoom} dir="ltr">
            {body}
          </div>
        </Modal>
      )}
    </section>
  );
}

type Props = {
  lang: Lang;
  value: Setup;
  change: (s: Partial<Setup>) => void;
  next: () => void;
};
export default function SetupPanel({ lang, value, change, next }: Props) {
  const { movement: id, mode, side, voice } = value,
    t = local(lang),
    idx = jointIndex(id),
    hand = idx >= 3;
  const pick = (i: number) => change({ movement: first[i], method: "auto" });
  const choices = movements.filter(
    (m) => jointIndex(m.id) === idx && fingerJoint(id) === fingerJoint(m.id),
  );
  return (
    <div className="workbench">
      <Arm lang={lang} value={value} change={change} />
      <section className="panel settings">
        <h2>
          <SlidersHorizontal />
          {t("إعدادات القياس", "Measurement setup")}
        </h2>
        <div className="pair">
          <label>
            {t("المفصل", "Joint")}
            <Select
              value={Math.min(3, idx)}
              onChange={(e) =>
                pick(+e.target.value === 3 ? 4 : +e.target.value)
              }
            >
              {[...joints(lang).slice(0, 3), t("الأصابع", "Fingers")].map(
                (x, i) => (
                  <option key={x} value={i}>
                    {x}
                  </option>
                ),
              )}
            </Select>
          </label>
          <div className="field">
            <span>{t("الطرف", "Side")}</span>
            <div className="segmented">
              {(["right", "left"] as const).map((s) => (
                <button
                  type="button"
                  key={s}
                  aria-pressed={side === s}
                  onClick={() => change({ side: s })}
                >
                  {sideName(lang, s)}
                </button>
              ))}
            </div>
          </div>
        </div>
        {hand && (
          <div className="digits">
            {joints(lang)
              .slice(3)
              .map((name, d) => (
                <button
                  type="button"
                  key={name}
                  aria-pressed={idx === d + 3}
                  onClick={() => pick(d + 3)}
                >
                  <svg
                    width="26"
                    height="26"
                    viewBox="0 0 30 32"
                    aria-hidden="true"
                  >
                    <path d="M6 15H26V21Q26 30 15 30Q7 30 5 21Z" />
                    {[
                      "M7 22 2 15",
                      "M8 17V6",
                      "M13.5 17V3",
                      "M19 17V5",
                      "M24 17V9",
                    ].map((j, k) => (
                      <path
                        key={j}
                        d={j}
                        fill="none"
                        strokeLinecap="round"
                        strokeWidth="4.25"
                        className={k === d ? "chosen" : ""}
                      />
                    ))}
                  </svg>
                  {name}
                </button>
              ))}
          </div>
        )}
        <div className={hand ? "pair" : ""}>
          {hand && (
            <label>
              {t("مفصل الإصبع", "Finger joint")}
              <Select
                value={fingerJoint(id)}
                onChange={(e) =>
                  change({
                    movement: movements.find(
                      (m) =>
                        jointIndex(m.id) === idx &&
                        fingerJoint(m.id) === e.target.value,
                    )!.id,
                  })
                }
              >
                {(idx === 3 ? ["MCP", "IP"] : ["MCP", "PIP", "DIP"]).map(
                  (j) => (
                    <option key={j}>{j}</option>
                  ),
                )}
              </Select>
            </label>
          )}
          <label>
            {t("الحركة", "Movement")}
            <Select
              value={id}
              onChange={(e) =>
                change({ movement: +e.target.value, method: "auto" })
              }
            >
              {choices.map((m) => (
                <option value={m.id} key={m.id}>
                  {lang === "ar" ? m.ar + " (" + m.en + ")" : m.en}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="field">
          <span id="mode-label">
            {t("نوع مدى الحركة", "Range of motion type")}
          </span>
          <div className="modes" role="radiogroup" aria-labelledby="mode-label">
            {(["AROM", "PROM", "AAROM"] as const).map((m) => (
              <label
                key={m}
                title={
                  m === "AROM"
                    ? t(
                        "يحرك المريض الطرف بنفسه",
                        "Patient moves independently",
                      )
                    : m === "PROM"
                      ? t("يحرك المعالج طرف المريض", "Therapist moves the limb")
                      : t(
                          "يتحرك المريض بمساعدة المعالج",
                          "Patient moves with assistance",
                        )
                }
              >
                <input
                  type="radio"
                  name="range-mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => change({ mode: m })}
                />
                {m === "AROM" ? (
                  <PersonStanding />
                ) : m === "PROM" ? (
                  <Hand />
                ) : (
                  <HandHelping />
                )}
                <b>{m}</b>
                <span>{modeName(lang, m)}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="voice-row">
          <span>
            {voice ? <Volume2 /> : <VolumeX />}
            {t("التوجيه الصوتي", "Voice guidance")}
          </span>
          <Switch
            on={voice}
            label={t("التوجيه الصوتي", "Voice guidance")}
            toggle={() => change({ voice: !voice })}
          />
        </div>
        <button type="button" className="primary go" onClick={next}>
          {t("متابعة إلى ضبط الوضعية", "Continue to positioning")}
          <ArrowRight className="flip" />
        </button>
      </section>
    </div>
  );
}
