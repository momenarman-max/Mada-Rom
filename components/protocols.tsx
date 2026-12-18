import { useState } from "react";
import { BookOpenCheck, PenLine, Trash2, Plus } from "lucide-react";
import {
  local,
  movementName,
  sideName,
  type Lang,
  type Post,
} from "@/lib/labels";
import { movements } from "@/lib/catalog";
import type { Protocol } from "@/lib/clinician-ranges";
import { Select } from "./ui";

export function Protocols({
  lang,
  items,
  post,
  busy,
  initial,
}: {
  lang: Lang;
  items: Protocol[];
  post: Post;
  busy: boolean;
  initial: number;
}) {
  const t = local(lang);
  const [edit, choose] = useState<Protocol | null | undefined>(undefined);
  const [message, setMessage] = useState("");
  const [match, filter] = useState("");
  const selected = items
    .filter((r) => !match || r.movement === +match)
    .sort((a, b) => a.movement - b.movement || a.minAge - b.minAge);
  const options = movements.map((m) => (
    <option key={m.id} value={m.id}>
      {movementName(lang, m.id)}
    </option>
  ));
  const sexes = {
    male: t("ذكر", "Male"),
    female: t("أنثى", "Female"),
    all: t("الجميع", "All"),
  };
  const hands = {
    dominant: t("المهيمنة", "Dominant"),
    nondominant: t("غير المهيمنة", "Non-dominant"),
  };
  return (
    <>
      <p className="muted">
        {t(
          "هذه المراجع خاصة بحسابك. تُستخدم زاوية النهاية مع حدود المرجع المطابق لتحديد طبيعي أو محدود أو فوق المرجع. تحتفظ الجلسات المحفوظة بتصنيفها الأصلي.",
          "These rules belong to your account. The signed end angle is compared with the matching range. Saved visits retain their original interpretation.",
        )}
      </p>
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {edit !== undefined ? (
        <form
          className="form"
          key={edit?.id ?? "new"}
          onSubmit={async (e) => {
            e.preventDefault();
            setMessage("");
            const data = Object.fromEntries(
              new FormData(e.currentTarget),
            ) as Record<string, string>;
            const response = await post({
              action: "protocol",
              id: edit?.id,
              rule: {
                ...data,
                movement: +data.movement,
                minAge: +data.minAge,
                maxAge: +data.maxAge,
                low: +data.low,
                high: +data.high,
                approved: data.approved === "on",
              },
            });
            if (response) {
              choose(undefined);
              filter("");
              setMessage(
                t(
                  "حُفظ المرجع للقياسات الجديدة.",
                  "Reference saved for new measurements.",
                ),
              );
            }
          }}
        >
          <div className="pair">
            <label>
              {t("الحركة", "Movement")}
              <Select name="movement" defaultValue={edit?.movement ?? initial}>
                {options}
              </Select>
            </label>
            <label>
              {t("نوع القياس", "Mode")}
              <Select name="mode" defaultValue={edit?.mode}>
                {["AROM", "PROM", "AAROM"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </label>
          </div>
          <div className="pair">
            <label>
              {t("أقل عمر بالسنوات", "Minimum age in years")}
              <input
                type="number"
                name="minAge"
                required
                min="0"
                max="130"
                defaultValue={edit?.minAge}
              />
            </label>
            <label>
              {t("أعلى عمر بالسنوات", "Maximum age in years")}
              <input
                type="number"
                name="maxAge"
                required
                min="0"
                max="130"
                defaultValue={edit?.maxAge}
              />
            </label>
          </div>
          <div className="pair">
            <label>
              {t("الجنس", "Sex")}
              <Select name="sex" defaultValue={edit?.sex ?? "all"}>
                {Object.entries(sexes).map(([k, s]) => (
                  <option key={k} value={k}>
                    {s}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              {t("الطرف", "Side")}
              <Select name="side" defaultValue={edit?.side ?? ""}>
                <option value="">{t("كلا الطرفين", "Either side")}</option>
                {(["right", "left"] as const).map((s) => (
                  <option key={s} value={s}>
                    {sideName(lang, s)}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <label>
            {t("اليد المهيمنة", "Hand dominance")}
            <Select name="arm" defaultValue={edit?.arm ?? ""}>
              <option value="">
                {t("لا يشترطها المرجع", "Not distinguished")}
              </option>
              {Object.entries(hands).map(([k, s]) => (
                <option key={k} value={k}>
                  {s}
                </option>
              ))}
            </Select>
          </label>
          <div className="pair">
            <label>
              {t("الحد الأدنى بالدرجات", "Lower bound in degrees")}
              <input
                type="number"
                name="low"
                dir="ltr"
                required
                min="-360"
                max="360"
                step="0.01"
                defaultValue={edit?.low}
              />
            </label>
            <label>
              {t("الحد الأعلى بالدرجات", "Upper bound in degrees")}
              <input
                type="number"
                name="high"
                dir="ltr"
                required
                min="-360"
                max="360"
                step="0.01"
                defaultValue={edit?.high}
              />
            </label>
          </div>
          <small>
            {t(
              "الحدّان مشمولان. القراءة دون الحد الأدنى تُصنّف محدودة. يُعبَّر عن عجز البسط بقيمة سالبة.",
              "Both bounds are inclusive. Values below the lower bound are limited. An extension deficit is negative.",
            )}
          </small>
          <label>
            {t("اسم المرجع وإصداره", "Source and version")}
            <input
              name="source"
              required
              maxLength={125}
              defaultValue={edit?.source}
            />
          </label>
          <label>
            {t("رابط المصدر", "Source link")}
            <input
              name="url"
              required
              type="url"
              dir="ltr"
              placeholder="https://"
              pattern="https://.+"
              maxLength={500}
              defaultValue={edit?.url}
            />
          </label>
          <label className="check">
            <input type="checkbox" required name="approved" />
            {t(
              "أؤكد مراجعة واعتماد الحدود لهذه الفئة وطريقة القياس وفق بروتوكول العيادة.",
              "I have reviewed and approved these limits for this group and method under the clinic protocol.",
            )}
          </label>
          <div className="actions">
            <button type="submit" className="primary" disabled={busy}>
              <BookOpenCheck />
              {t("حفظ المرجع", "Save reference")}
            </button>
            <button
              type="button"
              className="text"
              disabled={busy}
              onClick={() => choose(undefined)}
            >
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="report-head">
            <Select
              className="filter"
              aria-label={t("تصفية الحركة", "Filter movement")}
              value={match}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">{t("جميع الحركات", "All movements")}</option>
              {options}
            </Select>
            <button
              type="button"
              className="primary"
              onClick={() => {
                choose(null);
                setMessage("");
              }}
            >
              <Plus />
              {t("إضافة مرجع", "Add reference")}
            </button>
          </div>
          {!selected.length && (
            <p>
              {t(
                "لا توجد حدود معتمدة لهذا الاختيار. تظهر المقارنة البحثية عند توفرها.",
                "No approved limits for this selection. Study comparisons appear when available.",
              )}
            </p>
          )}
          {selected.map((r) => (
            <div className="report-head report-section" key={r.id}>
              <div>
                <h3>
                  {movementName(lang, r.movement)} · {r.mode}
                </h3>
                <p>
                  <bdi dir="ltr">
                    {r.low}° – {r.high}°
                  </bdi>{" "}
                  · {t("العمر", "Age")}{" "}
                  <bdi dir="ltr">
                    {r.minAge}–{r.maxAge}
                  </bdi>{" "}
                  · {sexes[r.sex]} {r.side && sideName(lang, r.side)}{" "}
                  {r.arm && hands[r.arm]}
                </p>
                <a href={r.url} target="_blank" rel="noreferrer">
                  {r.source}
                </a>
              </div>
              <div className="actions">
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t("تعديل المرجع", "Edit reference")}
                  className="icon"
                  onClick={() => {
                    choose(r);
                    setMessage("");
                  }}
                >
                  <PenLine />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t("حذف المرجع", "Delete reference")}
                  className="icon danger"
                  onClick={async () => {
                    if (
                      confirm(
                        t(
                          "إزالة المرجع من القياسات القادمة؟",
                          "Remove this reference from future measurements?",
                        ),
                      ) &&
                      (await post({ action: "removeProtocol", id: r.id }))
                    )
                      setMessage(
                        t(
                          "أُزيل المرجع للقياسات القادمة.",
                          "Reference removed for future measurements.",
                        ),
                      );
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
