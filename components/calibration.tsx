import { useState } from "react";
import { ScanLine, Undo2, Check } from "lucide-react";
import { local, type Lang } from "@/lib/labels";
import type { Point } from "@/lib/geometry";
import { calibrate, type Calibration } from "@/lib/calibration";

export type Draft = { kind: Calibration["kind"]; points: Point[] };
type Edit = { lang: Lang; draft: Draft; edit: (draft: Draft | null) => void };
function prompts(lang: Lang, draft: Draft) {
  const t = local(lang);
  return draft.kind === "square"
    ? [
        t("أعلى اليسار", "Top left"),
        t("أعلى اليمين", "Top right"),
        t("أسفل اليمين", "Bottom right"),
        t("أسفل اليسار", "Bottom left"),
      ]
    : [t("أعلى الخط", "Top of line"), t("أسفل الخط", "Bottom of line")];
}

export function ReferenceLayer({
  lang,
  draft,
  edit,
  aspect,
}: Edit & { aspect: number }) {
  const [cursor, move] = useState<Point | null>(null);
  const promptsList = prompts(lang, draft),
    count = draft.points.length;
  function add(point: Point) {
    if (count >= promptsList.length || !point.every((x) => x > 0 && x < 1))
      return;
    edit({ ...draft, points: [...draft.points, point] });
  }
  const t = local(lang);
  const hint =
    count < promptsList.length
      ? count + 1 + " / " + promptsList.length + " · " + promptsList[count]
      : t("راجع مواضع النقاط", "Check point positions");
  return (
    <>
      <button
        type="button"
        className="reference-layer"
        aria-label={hint}
        onKeyDown={(e) => {
          if (!e.key.startsWith("Arrow")) return;
          e.preventDefault();
          const [x, y] = cursor ?? [0.5, 0.5],
            step = e.shiftKey ? 0.01 : 0.002;
          const clamp = (v: number) => Math.max(0.001, Math.min(0.999, v));
          move([
            clamp(
              x +
                (e.key === "ArrowRight"
                  ? step
                  : e.key === "ArrowLeft"
                    ? -step
                    : 0),
            ),
            clamp(
              y +
                (e.key === "ArrowDown"
                  ? step
                  : e.key === "ArrowUp"
                    ? -step
                    : 0),
            ),
          ]);
        }}
        onClick={(e) => {
          if (!e.detail) {
            add(cursor ?? [0.5, 0.5]);
            return;
          }
          const b = e.currentTarget.getBoundingClientRect();
          const w = Math.min(b.width, b.height * aspect),
            h = w / aspect;
          add([
            (e.clientX - b.left - (b.width - w) / 2) / w,
            (e.clientY - b.top - (b.height - h) / 2) / h,
          ]);
          move(null);
        }}
      >
        <svg aria-hidden="true" viewBox={"0 0 1000 " + 1000 / aspect}>
          <polyline
            points={[...draft.points, ...(count === 4 ? [draft.points[0]] : [])]
              .map(([x, y]) => x * 1000 + "," + (y * 1000) / aspect)
              .join(" ")}
            fill="none"
            stroke="#ffcf50"
            strokeWidth="4"
          />
          {draft.points.map(([x, y], i) => (
            <g
              key={promptsList[i]}
              transform={
                "translate(" + x * 1000 + "," + (y * 1000) / aspect + ")"
              }
            >
              <circle r="15" fill="#ffcf50" stroke="#152e42" strokeWidth="4" />
              <circle r="4" fill="#132e44" />
            </g>
          ))}
          {cursor && (
            <path
              stroke="#ffffff"
              strokeWidth="3"
              d={
                "M" +
                cursor[0] * 1000 +
                " " +
                (cursor[1] * 1000) / aspect +
                "m-22 0h44m-22 -22v44"
              }
            />
          )}
        </svg>
      </button>
      <span className="reference-step" aria-live="polite">
        {hint}
      </span>
    </>
  );
}

export function CalibrationControls({
  lang,
  draft,
  edit,
  applied,
  apply,
  width,
  height,
  vertical,
}: Omit<Edit, "draft"> & {
  draft: Draft | null;
  applied: Calibration | undefined;
  apply: (calibration?: Calibration) => void;
  width: number;
  height: number;
  vertical: boolean;
}) {
  const t = local(lang);
  const step = draft ? prompts(lang, draft) : [];
  const complete = draft && draft.points.length === step.length;
  const valid = complete ? calibrate(draft.points, width, height) : null;
  if (!draft)
    return (
      <div className="reference-controls">
        {applied ? (
          <>
            <span className="notice">
              <Check size={16} />
              {applied.kind === "square"
                ? t("تمّ تصحيح المنظور والميل", "Perspective and roll corrected")
                : t(
                    "تمّ تصحيح دوران الكاميرا فقط",
                    "Camera roll corrected only",
                  )}
            </span>
            <p>
              {t(
                "إذا تحرّكت الكاميرا أو تغيّر مستوى الحركة، أعد المعايرة.",
                "Recalibrate if the camera or plane of movement changes.",
              )}
            </p>
            <button type="button" className="text" onClick={() => apply()}>
              {t("مسح المعايرة", "Clear calibration")}
            </button>
          </>
        ) : (
          <>
            <p>
              {vertical
                ? t(
                    "للدوران، عاير العمودي أو استخدم مربعًا قائمًا. ميل الكاميرا يغيّر القراءة.",
                    "For rotation, calibrate vertical or use an upright square. Camera roll changes the angle.",
                  )
                : t(
                    "واجِه مستوى الحركة بالكاميرا مباشرةً. عند الميل استخدم مربعًا للمعايرة.",
                    "Face the plane of movement directly or calibrate using a square.",
                  )}
            </p>
            <button
              type="button"
              className="text"
              onClick={() => edit({ kind: "square", points: [] })}
            >
              <ScanLine size={18} />
              {t("معايرة ميل الكاميرا", "Calibrate camera tilt")}
            </button>
          </>
        )}
      </div>
    );
  return (
    <div className="reference-controls editing">
      <div className="reference-options">
        {(["square", "vertical"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={draft.kind === kind}
            onClick={() => edit({ kind, points: [] })}
          >
            {kind === "square"
              ? t("مربّع", "Square")
              : t("خط عمودي", "Vertical line")}
          </button>
        ))}
      </div>
      <p>
        {draft.kind === "square"
          ? t(
              "ثبّت الكاميرا. ضع مربّعًا كبيرًا في نفس مستوى الحركة، بحافته العلوية أفقية. المس زواياه بالترتيب الظاهر، بدءًا من أعلى اليسار.",
              "Fix the camera. Place a large square in the movement plane with its top edge level. Tap its four corners clockwise from top left.",
            )
          : t(
              "استخدم خطًا عموديًا ثابتًا مثل خيط معلّق. المس أعلاه ثم أسفله. هذا يصحّح دوران الصورة فقط.",
              "Use a fixed vertical such as a plumb line. Tap its top, then its bottom. This corrects roll only.",
            )}
      </p>
      {draft.kind === "square" && (
        <a href="/calibration-square.pdf" download>
          {t(
            "تنزيل مربّع المعايرة للطباعة (PDF)",
            "Download printable square (PDF)",
          )}
        </a>
      )}
      <p>
        {t(
          "بعد التطبيق أبعد المرجع دون تحريك الكاميرا. لا تستخدم طرف المريض كمرجع.",
          "After applying, remove the reference without moving the camera. Do not use the limb as a reference.",
        )}
      </p>
      {complete && !valid && (
        <p role="alert" className="error">
          {t(
            "تأكّد من ترتيب النقاط واستخدم مرجعًا أكبر وأوضح.",
            "Check point order and use a larger, clearer reference.",
          )}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={!valid}
          onClick={() => {
            if (valid) apply(valid);
          }}
        >
          <Check />
          {t("تطبيق", "Apply")}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!draft.points.length}
          onClick={() => edit({ ...draft, points: draft.points.slice(0, -1) })}
        >
          <Undo2 />
          {t("تراجع", "Undo")}
        </button>
        <button type="button" className="text" onClick={() => edit(null)}>
          {t("إلغاء", "Cancel")}
        </button>
      </div>
    </div>
  );
}
