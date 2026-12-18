import { useState } from "react";
import { ChevronRight, LogOut, Search, UserRound, Users } from "lucide-react";
import type { Patient, User } from "@/lib/model";
import { local, type Lang, type Post } from "@/lib/labels";
import { Select } from "./ui";
type FormBase = { lang: Lang; busy: boolean; post: Post };
type Screen = "login" | "signup" | "reset" | "profile";
export function Access({
  layer,
  user,
  lang,
  busy,
  post,
  open,
  done,
  exit,
}: FormBase & {
  layer: string;
  user: User | null;
  open: (to: Screen | "recovery" | "protocols") => void;
  done: () => void;
  exit: () => void;
}) {
  const t = local(lang),
    profile = layer === "profile",
    register = layer === "signup",
    reset = layer === "reset",
    login = layer === "login";
  const [avatar, setAvatar] = useState(user?.avatar ?? "");
  const [problem, problemSet] = useState("");
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        if (!fields.password) delete fields.password;
        if (!fields.currentPassword) delete fields.currentPassword;
        const response = await post({
          action: register ? "register" : layer,
          ...fields,
          lang: fields.lang ?? lang,
          ...(profile ? { avatar } : {}),
        });
        if (response?.recoveryCode) open("recovery");
        else if (response) done();
      }}
    >
      {register && (
        <p className="account-note">
          {t(
            "أنشئ حسابك بالبريد وكلمة مرور خاصة بمدى. بعد التسجيل احفظ رمز الاسترداد، فلن يصلك بالبريد. هذه نسخة بحثية، استخدم سجلات وهمية فقط.",
            "Use your email and a password unique to Mada. Save the recovery code after registration. It will not be emailed. Use fictional patient records for this research trial.",
          )}
        </p>
      )}
      {profile && (
        <button
          type="button"
          className="secondary"
          onClick={() => open("protocols")}
        >
          {t("المراجع السريرية", "Clinical references")}
          <ChevronRight className="flip" />
        </button>
      )}
      {(profile || register) && (
        <label>
          {t("الاسم الكامل", "Full name")}
          <input
            required
            autoComplete="name"
            name="name"
            maxLength={120}
            defaultValue={user?.name}
          />
        </label>
      )}
      <label>
        {t("البريد الإلكتروني", "Email")}
        <input
          required
          name="email"
          autoComplete="email"
          type="email"
          dir="ltr"
          maxLength={254}
          placeholder="name@clinic.com"
          defaultValue={user?.email}
        />
      </label>
      {(profile || register) && (
        <div className="pair">
          <label>
            {t("المسمى المهني", "Professional title")}
            <input name="title" maxLength={120} defaultValue={user?.title} />
          </label>
          <label>
            {t("العيادة (اختياري)", "Clinic (optional)")}
            <input name="clinic" defaultValue={user?.clinic} maxLength={200} />
          </label>
        </div>
      )}
      {profile && (
        <>
          <div className="avatar-edit">
            {avatar && (
              <>
                <img src={avatar} alt="" />
                <button
                  type="button"
                  className="text"
                  onClick={() => setAvatar("")}
                >
                  {t("حذف الصورة", "Remove photo")}
                </button>
              </>
            )}
            <label>
              {t("صورة المعالج", "Profile picture")}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    if (f.size > 6e6) throw Error();
                    const b = await createImageBitmap(f),
                      d = Math.min(b.width, b.height);
                    const c = document.createElement("canvas");
                    c.width = c.height = 192;
                    c.getContext("2d")!.drawImage(
                      b,
                      (b.width - d) / 2,
                      (b.height - d) / 2,
                      d,
                      d,
                      0,
                      0,
                      192,
                      192,
                    );
                    b.close();
                    setAvatar(c.toDataURL("image/jpeg", 0.86));
                    problemSet("");
                  } catch {
                    problemSet(
                      t(
                        "اختر صورة سليمة أصغر من 6 ميغابايت",
                        "Choose a valid image under 6 MB",
                      ),
                    );
                  }
                }}
              />
            </label>
          </div>
          {problem && <p className="error">{problem}</p>}
          <label>
            {t("اللغة المفضلة", "Preferred language")}
            <Select name="lang" defaultValue={lang}>
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </Select>
          </label>
          <label>
            {t(
              "كلمة المرور الحالية لتغيير البريد أو كلمة المرور",
              "Current password to change email or password",
            )}
            <input
              name="currentPassword"
              autoComplete="current-password"
              type="password"
            />
          </label>
        </>
      )}
      {reset && (
        <label>
          {t(
            "رمز الاسترداد الذي حصلت عليه عند إنشاء الحساب",
            "Recovery code provided at registration",
          )}
          <input required dir="ltr" name="recoveryCode" />
        </label>
      )}
      <label>
        {profile || reset
          ? t("كلمة المرور الجديدة", "New password")
          : t("كلمة المرور", "Password")}
        <input
          type="password"
          required={!profile}
          autoComplete={login ? "current-password" : "new-password"}
          name="password"
          minLength={8}
          maxLength={256}
          placeholder={
            login ? "" : t("8 أحرف على الأقل", "At least 8 characters")
          }
        />
      </label>
      <button type="submit" className="primary" disabled={busy}>
        {busy
          ? t("جارٍ المتابعة…", "Please wait…")
          : register
            ? t("إنشاء الحساب", "Create account")
            : profile
              ? t("حفظ التغييرات", "Save changes")
              : reset
                ? t("تعيين كلمة المرور", "Set password")
                : t("تسجيل الدخول", "Sign in")}
      </button>
      {profile ? (
        <button
          type="button"
          disabled={busy}
          className="text danger"
          onClick={async () => {
            if (
              confirm(
                t(
                  "تسجيل الخروج؟ ستفقد المحاولات غير المحفوظة.",
                  "Sign out? Unsaved trials will be lost.",
                ),
              ) &&
              (await post({ action: "logout" }))
            )
              exit();
          }}
        >
          <LogOut />
          {t("تسجيل الخروج", "Sign out")}
        </button>
      ) : (
        <div className="aside-actions">
          {login && (
            <button
              className="text"
              type="button"
              onClick={() => open("reset")}
            >
              {t("نسيت كلمة المرور؟", "Forgot password?")}
            </button>
          )}
          <button
            type="button"
            className="text"
            onClick={() => open(login ? "signup" : "login")}
          >
            {login
              ? t("إنشاء حساب معالج", "Create therapist account")
              : t("العودة لتسجيل الدخول", "Back to sign in")}
          </button>
        </div>
      )}
    </form>
  );
}

export function PatientForm({
  patient: p,
  lang,
  busy,
  post,
  done,
}: FormBase & { patient?: Patient; done: (patient: Patient) => void }) {
  const t = local(lang);
  const sides = (
    <>
      <option value="right">{t("الأيمن", "Right")}</option>
      <option value="left">{t("الأيسر", "Left")}</option>
      <option value="both">{t("كلاهما", "Both")}</option>
    </>
  );
  return (
    <form
      className="form"
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.currentTarget));
        const response = await post({
          action: "patient",
          id: p?.id,
          ...fields,
          age: fields.age ? Number(fields.age) : null,
        });
        if (response)
          done(
            p
              ? response.patients.find((x) => x.id === p.id)!
              : response.patients[0],
          );
      }}
    >
      <p className="muted">
        {p
          ? p.code + " · " + t("بيانات تجريبية فقط", "Test data only")
          : t(
              "يُنشأ رمز للمريض تلقائيًا. يمكنك ترك الاسم فارغًا. استخدم بيانات اختبار فقط.",
              "A patient code is created automatically. Name is optional. Test data only.",
            )}
      </p>
      <label>
        {t("اسم المريض (اختياري)", "Patient name (optional)")}
        <input name="name" maxLength={120} defaultValue={p?.name} />
      </label>
      <div className="pair">
        <label>
          {t("العمر بالسنوات", "Age in years")}
          <input
            name="age"
            type="number"
            min={0}
            max={130}
            defaultValue={p?.age ?? ""}
          />
        </label>
        <label>
          {t("الجنس", "Sex")}
          <Select name="sex" defaultValue={p?.sex}>
            <option value="">—</option>
            <option value="female">{t("أنثى", "Female")}</option>
            <option value="male">{t("ذكر", "Male")}</option>
          </Select>
        </label>
        <label>
          {t("الطرف المصاب", "Affected side")}
          <Select required name="side" defaultValue={p?.side ?? ""}>
            <option disabled value="">
              {t("اختيار", "Select")}
            </option>
            {sides}
          </Select>
        </label>
        <label>
          {t("اليد المهيمنة", "Dominant hand")}
          <Select name="dominant" defaultValue={p?.dominant}>
            <option value="">—</option>
            {sides}
          </Select>
        </label>
        <label>
          {t("التشخيص", "Diagnosis")}
          <input name="diagnosis" maxLength={500} defaultValue={p?.diagnosis} />
        </label>
        <label>
          {t("تاريخ الإصابة", "Date of injury")}
          <input type="date" name="injury" defaultValue={p?.injury} />
        </label>
      </div>
      <label>
        {t("ملاحظات سريرية", "Clinical notes")}
        <textarea name="notes" maxLength={5000} defaultValue={p?.notes} />
      </label>
      <button type="submit" disabled={busy} className="primary">
        {t("حفظ الملف", "Save record")}
      </button>
    </form>
  );
}

export function PatientList({
  lang,
  list,
  pick,
}: {
  lang: Lang;
  list: Patient[];
  pick: (p: Patient) => void;
}) {
  const [search, set] = useState(""),
    t = local(lang),
    filtered = list.filter((p) =>
      (p.name + " " + p.code)
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
    );
  return (
    <>
      {list.length > 0 && (
        <label className="search">
          <Search size={19} />
          <input
            type="search"
            placeholder={t("بحث بالاسم أو الرمز", "Search by name or code")}
            aria-label={t("البحث عن مريض", "Find patient")}
            value={search}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      )}
      {filtered.length ? (
        <div className="list">
          {filtered.map((p) => (
            <button
              type="button"
              className="list-row"
              key={p.id}
              onClick={() => pick(p)}
            >
              <span className="avatar">
                <UserRound />
              </span>
              <strong>
                <bdi>{p.name || p.code}</bdi>
              </strong>
              <small>{p.name ? p.code : ""}</small>
              <ChevronRight className="flip" />
            </button>
          ))}
        </div>
      ) : (
        <div className="empty">
          <Users />
          <p>
            {list.length
              ? t("لا توجد نتائج مطابقة.", "No matches.")
              : t(
                  "أضف مريضًا لبدء توثيق الجلسات.",
                  "Add a patient to start saving sessions.",
                )}
          </p>
        </div>
      )}
    </>
  );
}
