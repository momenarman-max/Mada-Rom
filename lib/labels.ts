import { movements } from "./catalog";
import type { Reading } from "./model";
export type Lang = "ar" | "en";
export const local = (lang: Lang) => (ar: string, en: string) =>
  lang === "ar" ? ar : en;
export const joints = (lang: Lang) =>
  lang === "ar"
    ? [
        "الكتف",
        "المرفق",
        "الرسغ",
        "الإبهام",
        "السبابة",
        "الوسطى",
        "البنصر",
        "الخنصر",
      ]
    : [
        "Shoulder",
        "Elbow",
        "Wrist",
        "Thumb",
        "Index",
        "Middle",
        "Ring",
        "Little",
      ];
export const first = [1, 9, 13, 17, 21, 27, 33, 39];
export const jointIndex = (id: number) =>
  first.filter((n) => n <= id).length - 1;
export function fingerJoint(id: number) {
  if (id < 17) return "";
  return (id < 21 ? ["MCP", "IP"] : ["MCP", "PIP", "DIP"])[
    Math.floor((id - first[jointIndex(id)]) / 2)
  ];
}
export const modeName = (lang: Lang, mode: Reading["mode"]) =>
  ({
    AROM: local(lang)("نشط", "Active"),
    PROM: local(lang)("سلبي", "Passive"),
    AAROM: local(lang)("نشط بمساعدة", "Assisted"),
  })[mode];
export const sideName = (lang: Lang, side: Reading["side"]) =>
  side === "right"
    ? local(lang)("الأيمن", "Right")
    : local(lang)("الأيسر", "Left");
export function movementName(lang: Lang, id: number) {
  return [
    id === 11 || id === 12
      ? local(lang)("الساعد", "Forearm")
      : joints(lang)[jointIndex(id)],
    fingerJoint(id),
    movements[id - 1][lang],
  ]
    .filter(Boolean)
    .join(" ");
}
export function fullName(lang: Lang, r: Reading) {
  return [movementName(lang, r.movement), sideName(lang, r.side), r.mode].join(
    " / ",
  );
}
export const shortDate = (l: Lang, date: string) =>
  new Date(date).toLocaleDateString(l === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const round = (v: number) => Math.round(v * 10) / 10;
export type Setup = Omit<Reading, "start" | "end"> & {
  voice: boolean;
  quality: "full" | "heavy";
};
export type Post = (
  body: Record<string, unknown>,
) => Promise<import("./model").Clinic | undefined>;
