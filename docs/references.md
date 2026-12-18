# مراجع مدى الحركة | ROM references

تعرض النسخة الحالية درجات القياس، وعند توافر بيانات مناسبة تعرض مقارنة وصفية مع عينة بحثية. لا تُعدّ النتيجة تشخيصًا. لا توجد حدود سريرية معتمدة مسبقًا. تعني عبارة «التصنيف غير متاح» أن القراءة لا تملك مرجعًا مناسبًا. أما فقدان التتبّع فيتطلّب إعادة القياس دون تسجيل صفر.

تستخدم المقارنة زاوية النهاية في اتجاه الحركة، ويُحسب المدى المتاح بين البداية والنهاية بصورة منفصلة. قيمة البسط السالبة تعني بقاء المفصل في الثني. هدف الاتفاق مع الجونيوميتر في الدراسة منفصل عن المقارنة.

## What the result means

[The movement catalog](../lib/catalog.ts) uses the IDs in [the requirements](../ROM-Requirements.md). It compares the accepted **signed end angle** in degrees. A larger value means farther along the selected direction, including extension. The distance travelled from the starting position is a separate measurement. The comparison uses age in completed years at the visit.

- For an approved clinical protocol, the interval includes both boundaries. A value below the lower bound is limited. The deficit is the lower bound minus the measured end angle. A value above the upper bound is reported separately with zero deficit.
- For a published study, the same calculations indicate **below, within or above the study band**. The numeric gap describes distance below that band. Values from healthy individuals can fall outside it. The internal status names `limited` and `normal` must only receive clinical labels when `approved` is true.
- A return value of `null` means there is no suitable comparison. Keep the valid measurement and indicate that classification is unavailable. Reject an invalid reading before saving it.
- The research target of less than 9° disagreement with a goniometer plays no part in either calculation.

## Research data included

| IDs | Matched cohort | Statistic and method |
| --- | --- | --- |
| 01 and 03, shoulder flexion and abduction | AROM, ages 20–91, matching sex and measured side | The published interquartile range, or middle 50%, for each five-year age group. The final study group covers 85 and older, capped here at the oldest participant, 91. |
| 09 and 10, elbow flexion and extension | AROM, female, study eligibility ages 20–40, known measured side and a single dominant hand | Observed minimum and maximum of participants’ average readings, separately for dominant and nondominant arms. Ambidextrous or unknown dominance has no matching stratum. |

[Gill et al., BMC Musculoskeletal Disorders (2020)](https://link.springer.com/article/10.1186/s12891-020-03665-9) measured standing forward and sideways elevation with an inclinometer in 2,404 Australian participants. See [table 1, page 4](https://researchnow-admin.flinders.edu.au/ws/portalfiles/portal/33113726/Gill_Shoulder_P2020.pdf#page=4) and [table 2, page 5](https://researchnow-admin.flinders.edu.au/ws/portalfiles/portal/33113726/Gill_Shoulder_P2020.pdf#page=5). The published lower and upper quartiles come directly from the median columns. The oldest group was small. Their external rotation was measured with the upper arm beside the trunk, which differs from movement 06 here.

[Taib et al., Malaysian Journal of Medicine and Health Sciences (2024), table II, page 141](https://medic.upm.edu.my/upload/dokumen/2024123014285619_MJMHS_0488.pdf#page=3) measured 81 women with a goniometer, seated or standing, averaging three measurements. The cohort was young, with a mean age of 22.46 years. The article records hyperextension as negative. Conversion to the app's extension convention maps the study interval `[a, b]` to `[-b, -a]`. For example, a dominant-arm extension endpoint of −20° means 20° of flexion remains. Its gap below the observed study minimum of −5.33° is 14.67°. This distinction matters for documenting a contracture.

The studies used different instruments from this single-camera prototype. No validation of equivalence, clinical diagnostic boundaries or transfer to other populations is implied. Camera views and bilingual positioning cues describe the projection used by the tracker. The treating clinician determines whether each position and movement is appropriate.

## Cases without a default band

No study band is applied to children, PROM or AAROM. The remaining movement IDs use either a descriptive mean where available or measured degrees alone unless an approved protocol applies.

- [Zwerus et al., elbow and forearm ROM, tables 2–4](https://pmc.ncbi.nlm.nih.gov/articles/PMC6555111/) report confidence intervals for group means. Those intervals cannot classify individual readings.
- [Chung et al., active wrist motion](https://jkoa.org/DOIx.php?id=10.4055/jkoa.1986.21.6.993) report pooled means and standard deviations in the abstract, together with differences by sex and side. No pooled threshold is inferred.
- [Jenkins et al., thumb joint flexion](https://doi.org/10.1016/S0266-7681%2898%2980100-9) give mean active thumb flexion values. They do not supply a lower and upper clinical cutoff for these measurements in the abstract.
- For IDs 21–44, [Mohamed Ibrahim et al., active finger ROM, table 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC11436331/) provide joint- and digit-specific means and standard deviations for adults aged 18–60. The report and spreadsheet show the pooled Indian sample's mean and SD for the exact finger, joint and movement. No clinical limit or deficit is derived from these figures.

## Activating a clinic protocol

In Account settings, open Clinical references and choose Add reference. The therapist can add, edit and remove account-specific rules. A source with version, an HTTPS link and confirmation that the rule has been reviewed are required. The service checks input and rejects overlapping rules. The clinician remains responsible for the validity of the source and thresholds. For shared site-wide standards only, an administrator can edit [clinic configuration](../lib/clinician-ranges.ts) and rebuild. This shared file is bundled in the client and must contain no private information.

| Field | Meaning |
| --- | --- |
| `movement`, `mode` | Exact movement ID from 1 to 44 and one of `AROM`, `PROM` or `AAROM` |
| `minAge`, `maxAge` | Inclusive lower and upper ages in completed years |
| `sex` | `male`, `female`, or `all` if the protocol does not distinguish sex |
| `side`, `arm` | Optional `left` or `right`, and optional `dominant` or `nondominant` |
| `low`, `high` | Inclusive bounds in signed degrees, in the selected movement's direction |
| `source`, `url` | A short citation with version or date and an HTTPS source link |
| `approved` | Set to `true` only after a clinician verifies the population, measurement method, sign convention and clinical decision rule |

A single matching approved protocol takes precedence over the research comparison. Conflicting matches or an invalid interval yield no classification. The server snapshots the matched range, source, deficit and classification for each new reading at save time. It preserves an absent classification too. Earlier visits without snapshots use shared rules only. Descriptive finger means are drawn from the fixed published table when displayed. The [backend tests](../tests/backend.test.ts) exercise edits, deletion, invalid inputs, historical interpretation and account boundaries with fictional values.
