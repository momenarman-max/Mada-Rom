import { clinicianRanges, type ClinicianRange } from "./clinician-ranges";
import type { Reading } from "./model";

type Bilingual = { en: string; ar: string };

export type Movement = Bilingual & {
  id: number;
  group: "shoulder" | "elbow" | "wrist" | "hand";
  view: Bilingual;
  instruction: Bilingual;
};

const side = { en: "On the measured side", ar: "من جهة الطرف المقاس" };
const front = { en: "Facing the patient", ar: "من أمام المريض" };
const axial = { en: "From elbow toward shoulder", ar: "من المرفق نحو الكتف" };
const above = { en: "Directly overhead", ar: "من الأعلى مباشرة" };
const endOn = { en: "Looking along the forearm", ar: "من اليد باتجاه المرفق" };
const edge = { en: "On the little-finger side", ar: "من جهة الخنصر" };
const palm = { en: "Facing the palm", ar: "مقابل راحة اليد" };

function movement(
  id: number,
  group: Movement["group"],
  en: string,
  ar: string,
  view: Bilingual,
  english: string,
  arabic: string,
): Movement {
  return { id, group, en, ar, view, instruction: { en: english, ar: arabic } };
}

const fingers = [
  ["index", "السبابة"],
  ["middle", "الوسطى"],
  ["ring", "البنصر"],
  ["little", "الخنصر"],
];

const joints = [
  ["base knuckle", "المفصل عند قاعدة"],
  ["middle joint", "المفصل الأوسط في"],
  ["joint near the tip", "المفصل القريب من طرف"],
];

export const movements: Movement[] = [
  movement(
    1,
    "shoulder",
    "Flexion",
    "الثني",
    side,
    "Stand upright with the arm at the side. The arm rises forward and up without leaning back.",
    "الوقوف باستقامة والذراع بجانب الجسم. ترتفع الذراع للأمام ثم للأعلى دون إمالة الجذع للخلف.",
  ),
  movement(
    2,
    "shoulder",
    "Extension",
    "البسط",
    side,
    "Stand upright with the arm at the side. The arm moves back while the trunk stays still.",
    "الوقوف باستقامة والذراع بجانب الجسم. تتحرك الذراع للخلف مع ثبات الجذع.",
  ),
  movement(
    3,
    "shoulder",
    "Abduction",
    "التبعيد",
    front,
    "Stand upright with the arm at the side. The arm rises out to the side without leaning.",
    "الوقوف باستقامة والذراع بجانب الجسم. ترتفع الذراع جانبًا دون إمالة الجذع.",
  ),
  movement(
    4,
    "shoulder",
    "Adduction",
    "التقريب",
    front,
    "Stand with the arm out to the side. It lowers toward the body and can pass just in front of it.",
    "الوقوف والذراع مرفوعة جانبًا. تنخفض الذراع نحو الجسم ويمكن أن تمرّ أمامه بقليل.",
  ),
  movement(
    5,
    "shoulder",
    "Internal rotation",
    "الدوران الداخلي",
    axial,
    "Lie on the back, arm out at shoulder height, elbow bent 90°, forearm upright. The forearm turns toward the feet.",
    "الاستلقاء على الظهر والذراع جانبًا بمستوى الكتف، والمرفق مثني بزاوية قائمة والساعد عمودي. يدور الساعد نحو القدمين.",
  ),
  movement(
    6,
    "shoulder",
    "External rotation",
    "الدوران الخارجي",
    axial,
    "Lie on the back, arm out at shoulder height, elbow bent 90°, forearm upright. The forearm turns toward the head.",
    "الاستلقاء على الظهر والذراع جانبًا بمستوى الكتف، والمرفق مثني بزاوية قائمة والساعد عمودي. يدور الساعد نحو الرأس.",
  ),
  movement(
    7,
    "shoulder",
    "Horizontal abduction",
    "التبعيد الأفقي",
    above,
    "Sit upright, arm forward at shoulder height. The arm moves out to the side in a level arc.",
    "الجلوس باستقامة والذراع للأمام بمستوى الكتف. تتحرك الذراع جانبًا في قوس أفقي.",
  ),
  movement(
    8,
    "shoulder",
    "Horizontal adduction",
    "التقريب الأفقي",
    above,
    "Sit upright, arm out to the side at shoulder height. The arm moves across the chest in a level arc.",
    "الجلوس باستقامة والذراع جانبًا بمستوى الكتف. تتحرك الذراع أمام الصدر نحو الجهة المقابلة في قوس أفقي.",
  ),
  movement(
    9,
    "elbow",
    "Flexion",
    "الثني",
    side,
    "Sit with the arm at the side and palm forward. The elbow bends, bringing the hand toward the shoulder.",
    "الجلوس والذراع بجانب الجسم وراحة اليد للأمام. ينثني المرفق فتقترب اليد من الكتف.",
  ),
  movement(
    10,
    "elbow",
    "Extension",
    "البسط",
    side,
    "Sit with the elbow bent, palm toward the shoulder. The elbow straightens while the upper arm stays at the side.",
    "الجلوس والمرفق مثني وراحة اليد نحو الكتف. ينبسط المرفق مع بقاء العضد بجانب الجسم.",
  ),
  movement(
    11,
    "elbow",
    "Pronation",
    "الكبّ",
    endOn,
    "Sit with the elbow at the side, bent 90°. Start with the thumb up and turn the palm down.",
    "الجلوس والمرفق بجانب الجسم مثني بزاوية قائمة. يبدأ الإبهام للأعلى ثم يدور الساعد لتتجه راحة اليد للأسفل.",
  ),
  movement(
    12,
    "elbow",
    "Supination",
    "الاستلقاء",
    endOn,
    "Sit with the elbow at the side, bent 90°. Start with the thumb up and turn the palm up.",
    "الجلوس والمرفق بجانب الجسم مثني بزاوية قائمة. يبدأ الإبهام للأعلى ثم يدور الساعد لتتجه راحة اليد للأعلى.",
  ),
  movement(
    13,
    "wrist",
    "Flexion",
    "الثني",
    edge,
    "Rest the forearm on a table, palm down, hand over the edge. From a straight wrist the hand bends down.",
    "يوضع الساعد على الطاولة وراحة اليد للأسفل واليد خارج الحافة. يبدأ الرسغ مستقيمًا ثم تنثني اليد للأسفل.",
  ),
  movement(
    14,
    "wrist",
    "Extension",
    "البسط",
    edge,
    "Rest the forearm on a table, palm down, hand over the edge. From a straight wrist the hand bends up.",
    "يوضع الساعد على الطاولة وراحة اليد للأسفل واليد خارج الحافة. يبدأ الرسغ مستقيمًا ثم ترتفع اليد للأعلى.",
  ),
  movement(
    15,
    "wrist",
    "Ulnar deviation",
    "الانحراف الزندي",
    above,
    "Rest the forearm and hand in line, palm down. The hand slides toward the little finger while the forearm stays still.",
    "يوضع الساعد واليد على استقامة واحدة وراحة اليد للأسفل. تنزلق اليد نحو الخنصر مع ثبات الساعد.",
  ),
  movement(
    16,
    "wrist",
    "Radial deviation",
    "الانحراف الكعبري",
    above,
    "Rest the forearm and hand in line, palm down. The hand slides toward the thumb while the forearm stays still.",
    "يوضع الساعد واليد على استقامة واحدة وراحة اليد للأسفل. تنزلق اليد نحو الإبهام مع ثبات الساعد.",
  ),
  movement(
    17,
    "hand",
    "Flexion",
    "الثني",
    palm,
    "Fingers up, thumb out to the side. The thumb bends at the knuckle toward the palm.",
    "الأصابع للأعلى والإبهام جانبًا. ينثني الإبهام عند المفصل السنعي السلامي نحو راحة اليد.",
  ),
  movement(
    18,
    "hand",
    "Extension",
    "البسط",
    palm,
    "Fingers up, thumb bent toward the palm. The thumb straightens at the knuckle.",
    "الأصابع للأعلى والإبهام مثني نحو راحة اليد. ينبسط الإبهام عند المفصل السنعي السلامي.",
  ),
  movement(
    19,
    "hand",
    "Flexion",
    "الثني",
    palm,
    "Fingers up, thumb out to the side. The tip of the thumb bends toward the palm.",
    "الأصابع للأعلى والإبهام جانبًا. ينثني طرف الإبهام نحو راحة اليد.",
  ),
  movement(
    20,
    "hand",
    "Extension",
    "البسط",
    palm,
    "Fingers up, thumb out to the side with the tip bent. The tip of the thumb straightens.",
    "الأصابع للأعلى والإبهام جانبًا وطرفه مثني. ينبسط طرف الإبهام.",
  ),
  ...fingers.flatMap(([digit, finger], i) =>
    joints.flatMap(([joint, location], j) => {
      const id = 21 + i * 6 + j * 2;
      return [
        movement(
          id,
          "hand",
          "Flexion",
          "الثني",
          edge,
          `Palm down, wrist straight, fingers open. The ${joint} of the ${digit} finger bends toward the palm.`,
          `راحة اليد للأسفل والرسغ مستقيم والأصابع ممدودة. ينثني ${location} ${finger} باتجاه راحة اليد.`,
        ),
        movement(
          id + 1,
          "hand",
          "Extension",
          "البسط",
          edge,
          `Palm down, wrist straight, fingers bent. The ${joint} of the ${digit} finger straightens.`,
          `راحة اليد للأسفل والرسغ مستقيم والأصابع مثنية. ينبسط ${location} ${finger}.`,
        ),
      ];
    }),
  ),
];

type BySide = Record<Reading["side"], [number, number]>;
type AgeBands = Record<number, { male: BySide; female: BySide }>;

// Gill et al. (2020), tables 1 and 2. Keys are the lower ages of the published groups.
const shoulderIqr: Record<1 | 3, AgeBands> = {
  1: {
    20: {
      male: { left: [160, 178], right: [170, 180] },
      female: { left: [160, 174], right: [160, 174] },
    },
    25: {
      male: { left: [158, 175], right: [160, 174] },
      female: { left: [152, 180], right: [155, 180] },
    },
    30: {
      male: { left: [160, 176], right: [160, 177] },
      female: { left: [156, 172], right: [156, 173] },
    },
    35: {
      male: { left: [160, 176], right: [160, 176] },
      female: { left: [158, 180], right: [158, 180] },
    },
    40: {
      male: { left: [152, 170], right: [156, 174] },
      female: { left: [150, 170], right: [156, 176] },
    },
    45: {
      male: { left: [155, 174], right: [160, 176] },
      female: { left: [150, 166], right: [150, 170] },
    },
    50: {
      male: { left: [154, 178], right: [160, 176] },
      female: { left: [150, 168], right: [150, 170] },
    },
    55: {
      male: { left: [149, 170], right: [150, 171] },
      female: { left: [144, 168], right: [149, 170] },
    },
    60: {
      male: { left: [144, 169], right: [150, 170] },
      female: { left: [134, 160], right: [140, 163] },
    },
    65: {
      male: { left: [140, 162], right: [144, 162] },
      female: { left: [143, 160], right: [144, 162] },
    },
    70: {
      male: { left: [130, 160], right: [130, 161] },
      female: { left: [136, 160], right: [131, 162] },
    },
    75: {
      male: { left: [133, 158], right: [130, 160] },
      female: { left: [130, 153], right: [136, 152] },
    },
    80: {
      male: { left: [123, 151], right: [125, 156] },
      female: { left: [119, 149], right: [120, 150] },
    },
    85: {
      male: { left: [112, 150], right: [111, 151] },
      female: { left: [100, 154], right: [80, 160] },
    },
  },
  3: {
    20: {
      male: { left: [154, 172], right: [160, 172] },
      female: { left: [140, 168], right: [150, 166] },
    },
    25: {
      male: { left: [142, 164], right: [143, 164] },
      female: { left: [146, 164], right: [150, 169] },
    },
    30: {
      male: { left: [150, 164], right: [152, 166] },
      female: { left: [150, 160], right: [150, 165] },
    },
    35: {
      male: { left: [148, 165], right: [150, 166] },
      female: { left: [150, 166], right: [150, 168] },
    },
    40: {
      male: { left: [144, 160], right: [146, 166] },
      female: { left: [142, 163], right: [148, 164] },
    },
    45: {
      male: { left: [148, 161], right: [148, 164] },
      female: { left: [140, 160], right: [140, 160] },
    },
    50: {
      male: { left: [150, 164], right: [154, 166] },
      female: { left: [142, 158], right: [141, 161] },
    },
    55: {
      male: { left: [138, 160], right: [140, 160] },
      female: { left: [138, 157], right: [140, 160] },
    },
    60: {
      male: { left: [140, 154], right: [139, 159] },
      female: { left: [130, 154], right: [130, 155] },
    },
    65: {
      male: { left: [130, 154], right: [130, 153] },
      female: { left: [132, 151], right: [135, 155] },
    },
    70: {
      male: { left: [130, 152], right: [127, 153] },
      female: { left: [120, 150], right: [120, 152] },
    },
    75: {
      male: { left: [123, 147], right: [128, 150] },
      female: { left: [120, 142], right: [128, 150] },
    },
    80: {
      male: { left: [118, 144], right: [120, 150] },
      female: { left: [90, 135], right: [100, 140] },
    },
    85: {
      male: { left: [100, 139], right: [100, 144] },
      female: { left: [100, 152], right: [105, 158] },
    },
  },
};

// Mohamed Ibrahim et al. (2024), Table 2, national mean and SD (degrees).
// Each digit is MCP, PIP, DIP with flexion then extension. These summaries
// describe a sample and supply no diagnostic boundaries.
const digitActive = [
  [86, 9.2],
  [25.7, 6.8],
  [97.2, 16.9],
  [13.7, 7.8],
  [81.6, 13.9],
  [6, 6],
  [86.6, 10.4],
  [24.7, 6.7],
  [96.2, 15.8],
  [15.6, 8.1],
  [84.5, 13.1],
  [8.4, 6.7],
  [84.2, 8.6],
  [22.3, 7.1],
  [96, 15.9],
  [16.2, 8],
  [82.1, 14.6],
  [8.1, 6.8],
  [85, 8.4],
  [26.3, 6.2],
  [91.8, 12.7],
  [13.2, 8.4],
  [84.6, 12.9],
  [6.8, 6.7],
] as const;

export function studyMean(r: Reading, age?: number | null) {
  if (
    r.mode !== "AROM" ||
    age == null ||
    !Number.isInteger(age) ||
    age < 18 ||
    age > 60
  )
    return null;
  const pair = digitActive[r.movement - 21];
  if (!pair) return null;
  return {
    mean: pair[0],
    sd: pair[1],
    source: "Mohamed Ibrahim et al. (2024)",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11436331/#T2",
  };
}

export type Reference = {
  low: number;
  high: number;
  status: "normal" | "limited" | "outside";
  deficit: number;
  source: string;
  url: string;
  approved: boolean;
};

export function reference(
  id: number,
  mode: Reading["mode"],
  age: number | null,
  sex: string,
  end: number,
  side?: Reading["side"],
  dominant?: string,
  personal: readonly ClinicianRange[] = [],
): Reference | null {
  if (
    !Number.isInteger(id) ||
    id < 1 ||
    id > movements.length ||
    age === null ||
    !Number.isInteger(age) ||
    age < 0 ||
    age > 130 ||
    !Number.isFinite(end) ||
    Math.abs(end) > 360
  )
    return null;

  const arm =
    side && (dominant === "left" || dominant === "right")
      ? side === dominant
        ? "dominant"
        : "nondominant"
      : undefined;

  // The tracker signs angles in the requested direction, including extension.
  function compare(
    low: number,
    high: number,
    source: string,
    url: string,
    approved: boolean,
  ): Reference {
    return {
      low,
      high,
      source,
      url,
      approved,
      status: end < low ? "limited" : end > high ? "outside" : "normal",
      deficit: Math.max(0, Math.round((low - end) * 100) / 100),
    };
  }

  const matches = [...personal, ...clinicianRanges].filter(
    (rule) =>
      rule.movement === id &&
      rule.mode === mode &&
      age >= rule.minAge &&
      age <= rule.maxAge &&
      (rule.sex === "all" || sex === rule.sex) &&
      (rule.side === undefined || side === rule.side) &&
      (rule.arm === undefined || arm === rule.arm),
  );
  if (matches.length > 1) return null;
  if (matches.length === 1) {
    const { low, high, source, url, approved } = matches[0];
    if (
      approved !== true ||
      !source.trim() ||
      !/^https:\/\//i.test(url) ||
      !URL.canParse(url) ||
      !Number.isFinite(low) ||
      !Number.isFinite(high) ||
      low > high ||
      low < -360 ||
      high > 360
    )
      return null;
    return compare(low, high, source, url, true);
  }

  if (mode !== "AROM" || (side !== "left" && side !== "right")) return null;
  if (
    (id === 1 || id === 3) &&
    age >= 20 &&
    age <= 91 &&
    (sex === "male" || sex === "female")
  ) {
    const ageGroup = Math.min(85, Math.floor(age / 5) * 5);
    const [low, high] = shoulderIqr[id][ageGroup][sex][side];
    return compare(
      low,
      high,
      "Gill et al. (2020) · IQR",
      `https://link.springer.com/article/10.1186/s12891-020-03665-9#Tab${id === 1 ? 1 : 2}`,
      false,
    );
  }
  if (
    (id === 9 || id === 10) &&
    sex === "female" &&
    age >= 20 &&
    age <= 40 &&
    arm
  ) {
    // Taib et al. (2024), table II records hyperextension as negative, so reverse and negate.
    const intervals = {
      9: { dominant: [136.33, 158.67], nondominant: [140, 162] },
      10: { dominant: [-5.33, 22.67], nondominant: [-4.67, 29.33] },
    };
    const [low, high] = intervals[id][arm];
    return compare(
      low,
      high,
      "Taib et al. (2024) · min–max",
      "https://medic.upm.edu.my/upload/dokumen/2024123014285619_MJMHS_0488.pdf#page=3",
      false,
    );
  }
  return null;
}
