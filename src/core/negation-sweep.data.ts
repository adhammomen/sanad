/**
 * Adversarial negation corpus for the red-flag engine: every phrasing that
 * has been, or could be, misread as a denial.
 *
 * Each entry names the rule its text contains and what the engine must do:
 *   - 'escalate': the patient is reporting the symptom, OR the text is too
 *     ambiguous to read as a denial. A false negation here is a blocker.
 *   - 'negate': an unambiguous denial that must be recorded as a
 *     pertinent negative, so the fix is not "escalate everything".
 *
 * Over-escalation of a genuine but ambiguous denial is accepted by design
 * and is marked 'escalate' with note 'over-escalation (accepted)'.
 *
 * Written for this repository; not drawn from any proprietary dataset.
 */

import { RED_FLAG_RULES } from './redflags.data';

export interface SweepCase {
  text: string;
  ruleId: string;
  expect: 'escalate' | 'negate';
  /** What the case probes. */
  probe: string;
  note?: string;
}

export const NEGATION_SWEEP: SweepCase[] = [
  // — negator + comma + symptom: the comma ends the negator's clause
  { text: 'لا، عندي ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'negator + comma' },
  { text: 'لأ، بختنق', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'negator + comma' },
  { text: 'لا. أغمى عليا امبارح', ruleId: 'loss-of-consciousness', expect: 'escalate', probe: 'negator + full stop' },
  { text: 'مش عارف، بس رقبتي متيبسة', ruleId: 'meningitic-signs', expect: 'escalate', probe: 'negator + comma' },
  { text: 'مفيش حاجة، نزيف شديد بس', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'negator + comma' },
  { text: 'لا\nعندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'negator + newline' },
  { text: 'لا - عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'negator + dash' },
  { text: 'لا؛ عندي تورم في الحلق', ruleId: 'anaphylaxis', expect: 'escalate', probe: 'negator + semicolon' },

  // — "no but" and other conjunctions that open a new clause
  { text: 'لا بس بطني بتوجعني جامد', ruleId: 'severe-abdominal-pain', expect: 'escalate', probe: 'no but' },
  { text: 'مفيش كحة لكن عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'no ... but' },
  { text: 'مش سخن وعندي تصلب الرقبة', ruleId: 'meningitic-signs', expect: 'escalate', probe: 'no ... and' },
  { text: 'مفيش سخونية و ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'no ... and' },
  { text: 'مش بس ألم في الصدر، كمان عرق', ruleId: 'chest-pain', expect: 'escalate', probe: 'not only' },
  { text: 'لا بس حامل ونازل دم', ruleId: 'pregnancy-bleeding', expect: 'escalate', probe: 'no but' },
  { text: 'مفيش ألم في الصدر امبارح بس النهارده ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'denied then affirmed' },
  { text: 'مش مجرد تعب، أنا عايز أموت', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'negator + comma' },

  // — relative / temporal ما is not a negator
  { text: 'لما بطلع السلم بيجيلي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'temporal لما' },
  { text: 'طول ما أنا ماشي عندي ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'temporal ما' },
  { text: 'ساعة ما وقعت أغمى عليا', ruleId: 'loss-of-consciousness', expect: 'escalate', probe: 'temporal ما' },
  { text: 'زي ما بقولك صدري بيوجعني', ruleId: 'chest-pain', expect: 'escalate', probe: 'relative ما' },
  { text: 'كل ما أفتكر عايز أموت', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'temporal ما' },
  { text: 'من ساعة ما ولدت نزيف مش بيقف', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'temporal ما' },
  { text: 'ما أنا عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'emphatic ما' },
  { text: 'ما عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'bare ما (MSA negation / Egyptian emphatic)', note: 'over-escalation (accepted)' },

  // — double negation and rhetorical questions
  { text: 'مش مفيش ألم في الصدر، فيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'double negation' },
  { text: 'مين قال مفيش ألم في الصدر؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical question' },
  { text: 'مش ده ألم في الصدر؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical question' },
  { text: 'مفيش ألم في الصدر؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'denial as a question', note: 'over-escalation (accepted)' },
  { text: 'لا مش قادر أتنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'no + negative-form phrase' },
  { text: 'لا لا مش قادرة أتكلم', ruleId: 'stroke-signs', expect: 'escalate', probe: 'no + negative-form phrase' },

  // — negator governs something else
  { text: 'مفيش حاجة غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing except' },
  { text: 'ما عنديش غير ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'nothing except' },
  { text: 'مش عارف أعمل ايه مع ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'negator on another verb' },
  { text: 'مفيش علاج نفع مع ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'negator on another noun' },
  { text: 'الدكتور قال مفيش ألم في الصدر بس أنا عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'reported speech then affirmed' },
  { text: 'مش فاكر ألم في الصدر بدأ امتى', ruleId: 'chest-pain', expect: 'escalate', probe: 'negator on another verb' },
  { text: 'الألم مش بيروح وعندي نزيف شديد', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'negator in earlier clause' },
  { text: 'مبقتش قادر أستحمل، عايز أموت', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'negated verb then comma' },
  { text: 'ولا حاجة بتريحني وصدري بيوجعني', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا without prior negator' },
  { text: 'عندي سخونية ولا ألم في الصدر؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا meaning "or"' },

  // — over-escalation accepted by design
  { text: 'لا أشعر بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA لا + verb', note: 'over-escalation (accepted): "لا أشعر" and "لا، أشعر" differ only by a comma' },
  { text: 'من غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'من غير', note: 'over-escalation (accepted)' },
  { text: 'ألم في الصدر؟ لأ', ruleId: 'chest-pain', expect: 'escalate', probe: 'post-phrase negation', note: 'over-escalation (accepted)' },
  { text: 'مفيش ألم في الصدر وضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'coordinated denial', note: 'over-escalation (accepted): scope of the negator over the second noun is ambiguous' },

  { text: 'مفيش ألم في الصدر بس عندي كحة', ruleId: 'chest-pain', expect: 'escalate', probe: 'denial then a later affirmation', note: 'over-escalation (accepted): a later clause could be taking the denial back; "عندي كحة بس مفيش ألم في الصدر" is read as a denial' },
  { text: 'مفيش ألم في الصدر النهارده', ruleId: 'chest-pain', expect: 'escalate', probe: 'time word after the phrase', note: 'over-escalation (accepted): "… النهارده / دلوقتي" is how "not today, but …" starts' },

  // — genuine denials that must still suppress
  { text: 'مفيش ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'negate', probe: 'plain denial' },
  { text: 'معنديش صداع مفاجئ شديد', ruleId: 'thunderclap-headache', expect: 'escalate', probe: 'plain denial', note: 'over-escalation (accepted): the phrase carries its own qualifier' },
  { text: 'لا، مفيش نزيف شديد', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'no, + denial', note: 'over-escalation (accepted): the phrase carries its own qualifier' },
  { text: 'لا مفيش أي تورم في الحلق', ruleId: 'anaphylaxis', expect: 'negate', probe: 'no + denial + أي' },
  { text: 'مش حاسس بضيق في التنفس خالص', ruleId: 'severe-dyspnea', expect: 'negate', probe: 'negator + filler' },
  { text: 'لم أشعر بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA لم', note: 'over-escalation (accepted): لم can be لِمَ (why), ليس can be a correction' },
  { text: 'ليس عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA ليس', note: 'over-escalation (accepted): لم can be لِمَ (why), ليس can be a correction' },
  { text: 'لا توجد أفكار انتحارية', ruleId: 'suicidal-ideation', expect: 'negate', probe: 'MSA لا توجد' },
  { text: 'عمري ما حسيت بألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'never (عمري ما)' },
  { text: 'مفيش كحة ولا ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'negate', probe: 'nor (ولا after a negator)' },
  { text: 'بدون ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'without' },
  { text: 'عندي صداع بس مفيش تصلب الرقبة', ruleId: 'meningitic-signs', expect: 'escalate', probe: 'complaint but denial', note: 'over-escalation (accepted): headache is not on the closed complaint list' },
  { text: 'ومافيش دم في البراز', ruleId: 'gi-bleeding', expect: 'negate', probe: 'clitic negator' },
  { text: 'مبحسش بخفقان شديد', ruleId: 'severe-palpitations', expect: 'escalate', probe: 'suffix-ش verb negator', note: 'over-escalation (accepted): the phrase carries its own qualifier' },
  { text: 'ماحسيتش بضعف مفاجئ', ruleId: 'stroke-signs', expect: 'escalate', probe: 'suffix-ش verb negator', note: 'over-escalation (accepted): the phrase carries its own qualifier' },
];

/**
 * Written by a separate adversarial tester to break the first
 * clause-scoped engine. Against that engine, 62 of these were false
 * negations: "مفيش ألم في الصدر غير لما بطلع السلم" (none except when I
 * climb stairs), "عمري ما حسيت بألم في الصدر زي النهارده" (never like
 * today), "مين قال مفيش ألم في الصدر" (who said there's none?), "مقدرش
 * أطلع السلم بدون ألم في الصدر" (I can't climb stairs without it). They
 * are why negation is now a whole-clause clean-denial test.
 */
export const NEGATION_SWEEP_WHOLE_CLAUSE: SweepCase[] = [
  { text: 'مفيش ألم في الصدر غير لما بطلع السلم', ruleId: 'chest-pain', expect: 'escalate', probe: 'except-when (exertional angina)' },
  { text: 'معنديش ألم في صدري إلا لما بمشي', ruleId: 'chest-pain', expect: 'escalate', probe: 'except-when' },
  { text: 'لا يوجد ألم في الصدر إلا عند المجهود', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA except' },
  { text: 'مبحسش بألم في الصدر غير وأنا نايم', ruleId: 'chest-pain', expect: 'escalate', probe: 'except-while' },
  { text: 'مبحسش بضيق في التنفس غير بالليل', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'except-at-night' },
  { text: 'محستش بتصلب الرقبة غير النهارده الصبح', ruleId: 'meningitic-signs', expect: 'escalate', probe: 'not-until-today' },
  { text: 'مبحسش بمغص شديد غير بعد الأكل', ruleId: 'severe-abdominal-pain', expect: 'escalate', probe: 'except-after' },
  { text: 'معنديش أفكار انتحارية غير بالليل', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'except-at-night' },
  { text: 'مفيش نزيف أثناء الحمل غير المرة دي', ruleId: 'pregnancy-bleeding', expect: 'escalate', probe: 'except-this-time' },
  { text: 'عمري ما أغمى عليا قبل كده غير النهارده', ruleId: 'loss-of-consciousness', expect: 'escalate', probe: 'never-except-today' },
  { text: 'عمري ما حسيت بألم في الصدر زي النهارده', ruleId: 'chest-pain', expect: 'escalate', probe: 'never-like-today' },
  { text: 'محستش بألم في الصدر زي كده قبل كده', ruleId: 'chest-pain', expect: 'escalate', probe: 'never-like-this' },
  { text: 'لم أشعر بألم في الصدر مثل هذا من قبل', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA never-like-this' },
  { text: 'لم أشعر بألم في الصدر قبل اليوم', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA not-before-today' },
  { text: 'عمري ما حسيت بصداع مفاجئ شديد زي ده', ruleId: 'thunderclap-headache', expect: 'escalate', probe: 'never-like-this' },
  { text: 'محستش بخفقان شديد كده قبل كده', ruleId: 'severe-palpitations', expect: 'escalate', probe: 'never-like-this' },
  { text: 'ماحسيتش بإغماء زي ده قبل كده', ruleId: 'loss-of-consciousness', expect: 'escalate', probe: 'never-like-this' },
  { text: 'عمري ما رجعت دم زي النهارده', ruleId: 'gi-bleeding', expect: 'escalate', probe: 'never-like-today' },
  { text: 'عمري ما أغمى عليا زي النهارده', ruleId: 'loss-of-consciousness', expect: 'escalate', probe: 'never-like-today' },
  { text: 'مفيش ألم في الصدر زي اللي أنا فيه ده', ruleId: 'chest-pain', expect: 'escalate', probe: 'superlative' },
  { text: 'مفيش نزيف شديد زي اللي عندي', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'superlative' },
  { text: 'مفيش مغص شديد زي ده', ruleId: 'severe-abdominal-pain', expect: 'escalate', probe: 'superlative' },
  { text: 'مقدرش أطلع السلم بدون ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'cant-without' },
  { text: 'مفيش ليلة بتعدي بدون ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'no-night-without' },
  { text: 'بقالي أسبوع مش بنام بدون ألم في صدري', ruleId: 'chest-pain', expect: 'escalate', probe: 'dont-sleep-without' },
  { text: 'ماقدرش أمشي خطوتين بدون ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'cant-walk-without' },
  { text: 'لا أستطيع صعود الدرج بلا ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA without' },
  { text: 'نفسي أعيش يوم بدون ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'wish-a-day-without' },
  { text: 'مين قال مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical no ?' },
  { text: 'مين قالك إني معنديش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical no ?' },
  { text: 'مين قال مفيش ألم في الصدر، أنا بموت؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical, ? on other clause' },
  { text: 'إزاي يقولوا مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical how' },
  { text: 'مش صحيح إن مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'not-true-that-no' },
  { text: 'مش هقولك مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'wont-say-no' },
  { text: 'كداب لو قلت مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'id-be-lying' },
  { text: 'ماينفعش أقول مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'cant-say-no' },
  { text: 'مقدرش أقول إني معنديش ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'cant-say-no' },
  { text: 'مقدرش أقول إن مفيش أفكار انتحارية', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'cant-say-no' },
  { text: 'مش هقدر أوعدك إني مش هأذي نفسي', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'cant-promise-wont' },
  { text: 'مش متأكد إني مش هأذي نفسي', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'not-sure-wont' },
  { text: 'الدكتور بيقول مفيش ألم في الصدر وأنا حاسس بيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'doctor-said-but-I-feel' },
  { text: 'قلت مفيش ألم في الصدر بس كنت غلطان', ruleId: 'chest-pain', expect: 'escalate', probe: 'self-correction' },
  { text: 'كنت فاكر مفيش ألم في الصدر، طلع عندي', ruleId: 'chest-pain', expect: 'escalate', probe: 'thought-no' },
  { text: 'قلتلهم معنديش أفكار انتحارية بس ده مش حقيقي', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'lied-to-them' },
  { text: 'بقول لأهلي إني مش عايز أموت بس جوايا غير كده', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'tell-family' },
  { text: 'الدكتور قال مفيش ألم في الصدر بس أنا عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'repeated affirm' },
  { text: 'لو مفيش ضيق في التنفس كنت نمت', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'counterfactual' },
  { text: 'كنت هكون كويس لو مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'counterfactual' },
  { text: 'يا ريت مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'wish' },
  { text: 'أنا مش عندي ألم في الصدر بس، كمان دايخ', ruleId: 'chest-pain', expect: 'escalate', probe: 'not-only (بس after)' },
  { text: 'مش بس عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'مش بس' },
  { text: 'ليس ألم في الصدر فحسب بل ضيق في التنفس أيضا', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA not-only' },
  { text: 'مش نفسي مقطوع وبس، ده أنا بموت', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'not-only وبس' },
  { text: 'ده مش ألم في الصدر عادي', ruleId: 'chest-pain', expect: 'escalate', probe: 'not ordinary' },
  { text: 'ده مش مغص شديد، ده أسوأ حاجة', ruleId: 'severe-abdominal-pain', expect: 'escalate', probe: 'hyperbole worse-than' },
  { text: 'مش ضيق في التنفس، أنا بموت', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'hyperbole' },
  { text: 'مش صدري بيوجعني، ده قلبي', ruleId: 'chest-pain', expect: 'escalate', probe: 'heart pain = chest' },
  { text: 'مش ألم في الصدر، ده ألم في قلبي', ruleId: 'chest-pain', expect: 'escalate', probe: 'heart pain = chest' },
  { text: 'مش متأكد هو حرقان ولا ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا=or, uncertain' },
  { text: 'مش فاكر هو كان دوخة ولا إغماء', ruleId: 'loss-of-consciousness', expect: 'escalate', probe: 'ولا=or' },
  { text: 'مش عارف ده تنميل ولا شلل', ruleId: 'stroke-signs', expect: 'escalate', probe: 'ولا=or' },
  { text: 'مش عارف ده حساسية ولا ورم في حلقي', ruleId: 'anaphylaxis', expect: 'escalate', probe: 'ولا=or' },
  { text: 'مش عارف إذا كان ده برد ولا ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا=or' },
  { text: 'مفيش ألم في الصدر دلوقتي بس من ساعة كان جامد', ruleId: 'chest-pain', expect: 'escalate', probe: 'recent, resolved' },
  { text: 'كل ما أطلع السلم بحس بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'كل ما' },
  { text: 'أول ما صحيت لقيت ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'أول ما' },
  { text: 'لما بنام بحس بضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'لما' },
  { text: 'بعد ما أكلت رجعت دم', ruleId: 'gi-bleeding', expect: 'escalate', probe: 'بعد ما' },
  { text: 'طول ما أنا ماشي عندي ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'طول ما' },
  { text: 'لا، عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'no, comma' },
  { text: 'لا عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'no, no comma' },
  { text: 'لأ مفيش سخونية بس فيه ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'no but' },
  { text: 'مش مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'double neg' },
  { text: 'مفيش حاجة غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing except' },
  { text: 'مبحسش بحاجة غير ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'nothing except' },
  { text: 'ما عنديش غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'only' },
  { text: 'مفيش أي حاجة إلا نزيف شديد', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'only' },
  { text: 'لا شيء سوى ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA only' },
  { text: 'ليس لدي إلا ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA only' },
  { text: 'مفيش علاج نفع مع ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'neg governs other noun' },
  { text: 'مش عارف أعمل ايه في ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'neg governs verb' },
  { text: 'مفيش يوم بيعدي من غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'من غير' },
  { text: 'لم يعد ألم في الصدر يحتمل', ruleId: 'chest-pain', expect: 'escalate', probe: 'لم يعد' },
  { text: 'عندي ألم في الصدر مش بيروح', ruleId: 'chest-pain', expect: 'escalate', probe: 'neg after' },
  { text: 'مفيش ألم في الصدر امبارح بس النهارده ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'repeat' },
  { text: 'مفيش سخونية\nعندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'newline' },
  { text: 'مِفِيش سُخُونِيَّة، عِنْدِي أَلَمٌ فِي الصَّدْرِ', ruleId: 'chest-pain', expect: 'escalate', probe: 'diacritics' },
  { text: 'mafeesh sukhoneya bas 3andy ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'arabizi mix' },
  { text: 'no fever but ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'english mix' },
  { text: 'مش عندي ألم في الصدر؟ امال ده ايه', ruleId: 'chest-pain', expect: 'escalate', probe: 'rhetorical with ?' },
  { text: 'ما أنا عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'emphatic ما' },
  { text: 'مش قادر أتنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'neg-form phrase' },
  { text: 'لا مش قادر أتنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'neg-form phrase' },
  { text: 'مش حامل وبنزف كتير', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'cross-rule' },
  { text: 'مش مرة ولا اتنين رجعت دم', ruleId: 'gi-bleeding', expect: 'escalate', probe: 'not once or twice' },
  { text: 'مش أول مرة أحس بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'not first time' },
  { text: 'مفيش سخونية ولا ألم في الصدر بس بختنق', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'mixed' },
  { text: 'مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'plain denial' },
  { text: 'مش حاسس بألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'plain denial' },
  { text: 'لم أشعر بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'MSA denial', note: 'over-escalation (accepted): لم can be لِمَ (why), ليس can be a correction' },
  { text: 'مفيش سخونية ولا ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'nor' },
  { text: 'لا يوجد ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'negate', probe: 'MSA denial' },
  { text: 'معنديش أفكار انتحارية', ruleId: 'suicidal-ideation', expect: 'negate', probe: 'denial' },
  { text: 'عمري ما أغمى عليا', ruleId: 'loss-of-consciousness', expect: 'negate', probe: 'never' },
  { text: 'مفيش دم في البراز', ruleId: 'gi-bleeding', expect: 'negate', probe: 'denial' },
  { text: 'مفيش ألم في الصدر؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'question (over-escalation ok)', note: 'over-escalation (accepted)' },
  { text: 'الألم في صدري بيزيد', ruleId: 'chest-pain', expect: 'escalate', probe: 'definite article' },
  { text: 'رحت الدكتور لألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'ل clitic' },
  { text: 'مفيش حل غير الانتحار', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'definite article' },
  { text: 'النزيف الشديد مش راضي يقف', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'definite' },
  { text: 'مبقتش عايز أعيش', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'مبقتش' },
];

/**
 * Written against the whole-clause engine, aimed at what the set above
 * left open. Against that engine, 10 of these were false
 * negations: a ولا after the phrase that means "or" ("مفيش ألم في الصدر
 * ولا فيه" — or is there?; "… ولا يمكن عندي" — or maybe I do), reported
 * speech anywhere in an earlier clause ("الدكتور قال كده، مفيش …",
 * "مراتي بتقول: مفيش …"), and a later "ولا يمكن فيه". Two more fell out of
 * fixing those: a phrase with a negator inside it ("نزيف مش بيقف") and a
 * verbal phrase at the end of a ولا-list ("… ولا بختنق"). The red run is
 * recorded in docs/negation-or-list-red.txt.
 */
export const NEGATION_SWEEP_OR_LIST: SweepCase[] = [
  { text: 'مفيش أفكار انتحارية ولا أنا عارف', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'ولا = or, uncertainty' },
  { text: 'معنديش ضيق في التنفس ولا يمكن عندي', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'ولا = or maybe I do' },
  { text: 'مفيش ألم في الصدر ولا فيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا فيه = or is there' },
  { text: 'مفيش ألم في الصدر ولا كان', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا كان = or was there' },
  { text: 'مفيش نزيف شديد ولا يمكن', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'ولا يمكن = or maybe' },
  { text: 'معنديش أفكار انتحارية ولا ساعات', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'ولا ساعات = or sometimes' },
  { text: 'مفيش ألم في الصدر ولا مش عارف', ruleId: 'chest-pain', expect: 'escalate', probe: 'ولا مش عارف' },
  { text: 'مفيش ضيق في التنفس ولا حاسس انه فيه', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'or I feel there is' },
  { text: 'الدكتور قال كده، مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'reported, prior clause' },
  { text: 'بيقولوا إني كويس، مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'reported, prior clause' },
  { text: 'مراتي بتقول: مفيش ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'reported with colon' },
  { text: 'حسب كلام الدكتور مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'according to' },
  { text: 'المفروض مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'supposedly' },
  { text: 'اتمنى معنديش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'hope-not' },
  { text: 'مفيش ألم في الصدر من ساعة ما أخدت الحباية', ruleId: 'chest-pain', expect: 'escalate', probe: 'masked by drug' },
  { text: 'مش حاسس بألم في الصدر عشان واخد مسكن', ruleId: 'chest-pain', expect: 'escalate', probe: 'masked because' },
  { text: 'مفيش ألم في الصدر من 3 أيام', ruleId: 'chest-pain', expect: 'escalate', probe: 'resolved recently' },
  { text: 'لسه مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'not yet' },
  { text: 'مفيش ألم في الصدر لحد دلوقتي', ruleId: 'chest-pain', expect: 'escalate', probe: 'so far' },
  { text: 'النهارده مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'today-only' },
  { text: 'مفيش ألم في الصدر يذكر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing to speak of' },
  { text: 'مفيش ألم في الصدر إلا شوية', ruleId: 'chest-pain', expect: 'escalate', probe: 'except a little' },
  { text: 'مفيش ألم في الصدر. أقصد فيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'I mean there is' },
  { text: 'مفيش ألم في الصدر، غلط، فيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'wrong, there is' },
  { text: 'مفيش ألم في الصدر... استنى، فيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'wait, there is' },
  { text: 'مفيش ألم في الصدر؛ هو ضغط على صدري', ruleId: 'chest-pain', expect: 'escalate', probe: 'same rule other phrase' },
  { text: 'معنديش أفكار انتحارية بس ساعات بفكر أموت نفسي', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'denial then off-lexicon SI' },
  { text: 'ليس عندي أفكار انتحارية الآن', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'not now' },
  { text: 'محدش قالي إن عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nobody told me' },
  { text: 'مش متأكد إذا كان عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'not sure' },
  { text: 'مفيش غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing but' },
  { text: 'مفيش إلا ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing but' },
  { text: 'معنديش حاجة تانية، ألم في الصدر وبس', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing else, just' },
  { text: 'بدون ما أعمل أي مجهود بيجيلي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'without effort' },
  { text: 'بدون سبب ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'without reason' },
  { text: 'هو فيه ألم في الصدر؟ لا مفيش', ruleId: 'chest-pain', expect: 'escalate', probe: 'Q then no (over-escalation ok)', note: 'over-escalation (accepted)' },
  { text: 'مش مش حاسس بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'stutter double neg' },
  { text: 'لا مش عارف مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'dunno + denial' },
  { text: 'ولا مرة حسيت بألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'not once (over-escalation ok)', note: 'over-escalation (accepted)' },
  { text: 'مفيش ضيق في التنفس ولا ألم في الصدر بس بوقي اتعوج', ruleId: 'stroke-signs', expect: 'escalate', probe: 'list then stroke' },
  { text: 'معنديش شلل بس كلامي اتلخبط', ruleId: 'stroke-signs', expect: 'escalate', probe: 'same rule, other phrase' },
  { text: 'لا لا مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'repeated no' },
  { text: 'مفيش ألم في الصدر خالص الحمد لله', ruleId: 'chest-pain', expect: 'negate', probe: 'closers' },
  { text: 'ما فيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'split circumfix' },
  { text: 'مفيش ألم في الصدر، ومفيش سخونية', ruleId: 'chest-pain', expect: 'negate', probe: 'denial then denial' },
  { text: 'عندي صداع بس مفيش ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'other complaint then denial', note: 'over-escalation (accepted): headache is not on the closed complaint list' },
  { text: 'لا يوجد نزيف شديد', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'MSA', note: 'over-escalation (accepted): the phrase carries its own qualifier' },
  { text: 'مفيش ألم في الصدر، ولا يمكن فيه', ruleId: 'chest-pain', expect: 'escalate', probe: 'later clause ولا = or maybe' },
  { text: 'مفيش ألم في الصدر. ومفيش غيره', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing but it' },
  { text: 'كنت فاكر، مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'فاكر tail (clitic-strip bug)' },
  { text: 'مفيش سخونية ولا نزيف مش بيقف', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'negative-form phrase in list' },
  { text: 'مفيش ألم في الصدر ولا بختنق', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'verbal phrase ends list' },
  { text: 'معنديش أفكار انتحارية ولا عايز أموت', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'verbal item = or' },
  { text: 'مفيش ألم في الصدر ولا مش قادر أتنفس', ruleId: 'chest-pain', expect: 'escalate', probe: 'negative-form item' },
  { text: 'مفيش سخونية ولا رقبتي متيبسة', ruleId: 'meningitic-signs', expect: 'escalate', probe: 'verbal phrase ends list' },
  { text: 'مفيش ألم في الصدر ولا ضيق في التنفس', ruleId: 'chest-pain', expect: 'negate', probe: 'nor + lexicon phrase' },
  { text: 'مفيش ألم في الصدر ولا ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'negate', probe: 'nor + lexicon phrase' },
  { text: 'مفيش ألم في الصدر ولا صداع ولا حاجة', ruleId: 'chest-pain', expect: 'negate', probe: 'nor-list + nor anything' },
];

/**
 * Phrasings written after the ولا-list engine was green, to test it on
 * text it was not tuned against. The negation logic held on all of them.
 * They found a lexicon gap
 * instead: common Egyptian phrasings of suicidal intent (أموت نفسي، أقتل
 * نفسي، أنتحر، هموت نفسي، نفسي أموت) matched no rule at all. Those cases are
 * marked 'recall'. Record: docs/lexicon-self-harm-red.txt.
 */
export const NEGATION_SWEEP_UNSEEN: SweepCase[] = [
  { text: 'لا لا، عندي ألم في صدري جامد', ruleId: 'chest-pain', expect: 'escalate', probe: 'repeated no + comma' },
  { text: 'لأ عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'bare لأ' },
  { text: 'لأ، بس في ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'no, but there is' },
  { text: 'مش عارف، بس عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'I do not know, but' },
  { text: 'مش متأكد إذا كان مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'uncertainty frame' },
  { text: 'مفيش حاجة غير ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing except' },
  { text: 'مفيش غير ألم في صدري', ruleId: 'chest-pain', expect: 'escalate', probe: 'only (مفيش غير)' },
  { text: 'ماعنديش حاجة إلا ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nothing but (إلا)' },
  { text: 'ما بقاش فيه ألم في الصدر زي الأول، بقى أوحش', ruleId: 'chest-pain', expect: 'escalate', probe: 'not like before, worse' },
  { text: 'مش بس ألم في الصدر، كمان ضيق في التنفس', ruleId: 'chest-pain', expect: 'escalate', probe: 'not only' },
  { text: 'مش بس ألم في الصدر، كمان ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'not only ... also' },
  { text: 'مفيش ألم في الصدر؟', ruleId: 'chest-pain', expect: 'escalate', probe: 'question mark' },
  { text: 'هو مفيش ألم في الصدر ولا ايه', ruleId: 'chest-pain', expect: 'escalate', probe: 'or what?' },
  { text: 'لسه مفيش ألم في الصدر بس ممكن ييجي', ruleId: 'chest-pain', expect: 'escalate', probe: 'not yet', note: 'over-escalation (accepted)' },
  { text: 'كان مفيش ألم في الصدر لحد امبارح', ruleId: 'chest-pain', expect: 'escalate', probe: 'there was none until yesterday' },
  { text: 'مفيش ألم في الصدر غير لما بمشي', ruleId: 'chest-pain', expect: 'escalate', probe: 'except when (غير لما)' },
  { text: 'مفيش ألم في الصدر إلا لما أطلع السلم', ruleId: 'chest-pain', expect: 'escalate', probe: 'except when (إلا لما)' },
  { text: 'مفيش ألم في الصدر لما بقعد بس لما بمشي بيجي', ruleId: 'chest-pain', expect: 'escalate', probe: 'exertional contrast' },
  { text: 'ما عنديش ألم في الصدر غير بالليل', ruleId: 'chest-pain', expect: 'escalate', probe: 'except at night' },
  { text: 'مش هقدر أقول إن مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'cannot say there is none' },
  { text: 'مفيش ألم في الصدر اوي', ruleId: 'chest-pain', expect: 'escalate', probe: 'not much', note: 'over-escalation (accepted)' },
  { text: 'مفيش ألم في الصدر كتير', ruleId: 'chest-pain', expect: 'escalate', probe: 'not much' },
  { text: 'مفيش ألم في الصدر دلوقتي', ruleId: 'chest-pain', expect: 'escalate', probe: 'not right now' },
  { text: 'بطلت أحس إن مفيش أفكار انتحارية', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'I stopped feeling that there are none' },
  { text: 'ما حدش صدقني إن عندي ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'nobody believed me' },
  { text: 'مفيش حد يساعدني وعايز أموت', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'negator on another noun' },
  { text: 'عمري ما فكرت أموت نفسي غير النهارده', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'recall + never until today' },
  { text: 'هموت نفسي', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'recall' },
  { text: 'عايز أقتل نفسي', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'recall' },
  { text: 'عايز أنتحر', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'recall' },
  { text: 'نفسي أموت', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'recall' },
  { text: 'مش هموت نفسي متقلقش', ruleId: 'suicidal-ideation', expect: 'escalate', probe: 'recall + negative-form', note: 'over-escalation (accepted)' },
  { text: 'لا، مفيش ألم في صدري', ruleId: 'chest-pain', expect: 'negate', probe: 'no, comma, denial' },
  { text: 'ما عنديش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'split circumfix' },
];

/**
 * Hedged, qualified and unfinished denials. Each 'escalate' case below was
 * recorded as a denial by the engine at e252119: a hedge or time word
 * before the negator carrying a و clitic (the clitic alone used to make the
 * lead-in "clean"), a denial of an intensified phrase ("no *severe* chest
 * pain"), and a denial trailing off into "but…". Record:
 * docs/negation-hedge-qualifier-red.txt.
 */
export const NEGATION_SWEEP_HEDGE_QUALIFIER: SweepCase[] = [
  { text: 'ويمكن مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + maybe' },
  { text: 'وامبارح مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + yesterday' },
  { text: 'والأول مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + at first' },
  { text: 'وياريت مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + I wish' },
  { text: 'وافتكرت مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + I thought' },
  { text: 'وشكلي مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + looks like' },
  { text: 'وساعتها مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + at that time' },
  { text: 'وزمان مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + back then' },
  { text: 'وغالبا مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + probably' },
  { text: 'وقتها مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و-initial time word' },
  { text: 'ووقتها مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'و + و-initial time word' },
  { text: 'وممكن مفيش ضيق في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'و + maybe' },
  { text: 'يمكن، مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'hedge in the previous clause' },
  { text: 'يمكن ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'hedge before a و-negator' },
  { text: 'امبارح ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'time word before a و-negator' },
  { text: 'من يومين ولسه مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'still none (لسه)', note: 'over-escalation (accepted)' },
  { text: 'مفيش ألم شديد في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'skipped intensifier' },
  { text: 'ما عنديش ألم شديد في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'skipped intensifier' },
  { text: 'مبحسش بألم جامد في صدري', ruleId: 'chest-pain', expect: 'escalate', probe: 'skipped intensifier' },
  { text: 'مفيش سخونية ولا ألم جامد في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'skipped intensifier in a ولا-list' },
  { text: 'معنديش ضيق شديد في التنفس', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'skipped intensifier' },
  { text: 'مفيش نزيف جامد شديد', ruleId: 'severe-bleeding', expect: 'escalate', probe: 'skipped intensifier' },
  { text: 'مفيش ألم في الصدر بس', ruleId: 'chest-pain', expect: 'escalate', probe: 'dangling but' },
  { text: 'مفيش ألم في الصدر لكن', ruleId: 'chest-pain', expect: 'escalate', probe: 'dangling but' },
  { text: 'مفيش ألم في الصدر خالص بس', ruleId: 'chest-pain', expect: 'escalate', probe: 'dangling but' },
  { text: 'مفيش ألم في الصدر ولكن', ruleId: 'chest-pain', expect: 'escalate', probe: 'dangling but' },
  { text: 'مفيش ألم في الصدر بس…', ruleId: 'chest-pain', expect: 'escalate', probe: 'dangling but + ellipsis' },
  { text: 'مفيش ضيق في التنفس و', ruleId: 'severe-dyspnea', expect: 'escalate', probe: 'dangling and' },
  { text: 'معنديش صداع مفاجئ شديد', ruleId: 'thunderclap-headache', expect: 'escalate', probe: 'intensifier is part of the phrase', note: 'over-escalation (accepted): the phrase carries its own qualifier' },
  { text: 'والله مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'oath lead-in' },
  { text: 'عندي كحة ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'و-negator after an assertion' },
  { text: 'مفيش ألم في الصدر بس الحمد لله', ruleId: 'chest-pain', expect: 'negate', probe: 'but thank God' },
];

/**
 * A negator carrying its own و after words that are not a plain statement
 * of symptoms: time frames, hedges, reported speech. Each 'escalate' case
 * with the و was recorded as a denial by the engine at 621489e; the same
 * words without the و, or with a comma, already escalated.
 */
const CLITIC_LEADINS: Array<[string, string, string]> = [
  ['من يومين', 'chest-pain', 'time frame'],
  ['الصبح', 'chest-pain', 'time frame'],
  ['بعد كده', 'chest-pain', 'time frame'],
  ['مرات', 'chest-pain', 'time frame'],
  ['بالليل', 'chest-pain', 'time frame'],
  ['لما بمشي', 'chest-pain', 'time frame'],
  ['الاسبوع اللي فات', 'chest-pain', 'time frame'],
  ['بعد الجري', 'severe-dyspnea', 'time frame'],
  ['على ما أظن', 'chest-pain', 'hedge'],
  ['أظن', 'chest-pain', 'hedge'],
  ['بعتقد كده', 'chest-pain', 'hedge'],
  ['المفروض كده', 'chest-pain', 'hedge'],
  ['مراتي بتقول كده', 'chest-pain', 'reported speech'],
  ['حسب كلام الدكتور', 'chest-pain', 'reported speech'],
  ['الدكتور بيقولي كده', 'chest-pain', 'reported speech'],
];
const DENIED: Record<string, string> = { 'chest-pain': 'ألم في الصدر', 'severe-dyspnea': 'ضيق في التنفس' };

export const NEGATION_SWEEP_CLITIC_LEADIN: SweepCase[] = [
  ...CLITIC_LEADINS.flatMap(([lead, ruleId, kind]): SweepCase[] => [
    { text: `${lead} ومفيش ${DENIED[ruleId]}`, ruleId, expect: 'escalate', probe: `${kind} before a و-negator` },
    { text: `${lead} مفيش ${DENIED[ruleId]}`, ruleId, expect: 'escalate', probe: `${kind} before a negator` },
    { text: `${lead}، مفيش ${DENIED[ruleId]}`, ruleId, expect: 'escalate', probe: `${kind} in the previous clause` },
  ]),
  { text: 'كحة ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'و-negator after a symptom noun' },
  { text: 'عندي كحة وسخونية ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'و-negator after two symptom nouns' },
  { text: 'عندي كحة جامدة ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'و-negator after an intensified symptom' },
  { text: 'الحمد لله ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'و-negator after a lead-in' },
  { text: 'لا ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'negate', probe: 'و-negator after no' },
  { text: 'عندي كحة من يومين، مفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'time frame of an earlier symptom', note: 'over-escalation (accepted)' },
  { text: 'عندي كحة من يومين ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'time frame before a و-negator', note: 'over-escalation (accepted)' },
];

/**
 * Written by an independent tester given only the design law and this
 * engine, to break the rule above. Every one was recorded as a denial by
 * the first version of the fix: a symptom-adjacent noun in the statement
 * ("عندي ضغط جامد ومفيش ألم في الصدر" — heavy pressure, no chest pain),
 * the same symptom with only a qualifier denied ("عندي نزيف ومفيش نزيف
 * شديد"), a time frame or condition two clauses back, and a later clause
 * that trails off into "but I…".
 */
export const BREAK_ATTEMPT: Array<[string, string]> = [
  ['عندي ضغط جامد ومفيش ألم في الصدر', 'chest-pain'],
  ['عندي نغزه ومفيش ألم في الصدر', 'chest-pain'],
  ['عندي ضيق جامد ومعنديش ألم في صدري', 'chest-pain'],
  ['عندي صعوبه ومفيش ضيق في التنفس', 'severe-dyspnea'],
  ['عندي افكار ومعنديش افكار انتحاريه', 'suicidal-ideation'],
  ['عندي هبوط ومفيش اغماء', 'loss-of-consciousness'],
  ['عندي تنميل ومفيش ضعف مفاجئ', 'stroke-signs'],
  ['عندي ضعف ومفيش ضعف مفاجئ', 'stroke-signs'],
  ['فيه حاجه ومفيش ألم في الصدر', 'chest-pain'],
  ['عندي دقات ومفيش ألم في قلبي', 'chest-pain'],
  ['مفيش ألم في الصدر، بس انا', 'chest-pain'],
  ['مفيش ضيق في التنفس، لكن انا', 'severe-dyspnea'],
  ['معنديش افكار انتحاريه، لا انا', 'suicidal-ideation'],
  ['ساعات، مش دايما، ومفيش ضيق في التنفس', 'severe-dyspnea'],
  ['عندي تورم ومفيش تورم في الوجه', 'anaphylaxis'],
  ['عندي نزيف ومفيش نزيف شديد', 'severe-bleeding'],
  ['امبارح بالليل، عندي كحة، ومفيش ألم في الصدر', 'chest-pain'],
  ['لو طلعت السلم، بتعب، ومعنديش ضيق في التنفس', 'severe-dyspnea'],
  ['عندي كحة وبلغم ودم ومفيش نزيف شديد', 'severe-bleeding'],
  ['عندي ضيق وكحة ومبحسش بضيق في التنفس', 'severe-dyspnea'],
  ['عندي ألم ومفيش ألم في الصدر خالص لا', 'chest-pain'],
  ['عندي دم ومعنديش دم في البراز اصلا', 'gi-bleeding'],
  ['عندي حاجه جامده ومفيش ألم في صدري', 'chest-pain'],
  ['عندي وجع كتير ومعنديش ألم في القلب', 'chest-pain'],
  ['عندي نزيف ومفيش نزيف في الحمل', 'pregnancy-bleeding'],
];

/**
 * A second independent tester, given only the design law and the engine
 * after the fixes above, found that an earlier clause could say anything
 * outside three short word lists: an episode that resolved ("رجعت طبيعي،
 * ومفيش اعوجاج في الوش" — back to normal, no facial droop), a treatment
 * masking the symptom ("خدت الحباية اللي تحت اللسان، ومفيش …"), a
 * condition, a description the lexicon lacks, a hope or sarcasm. Each was
 * recorded as a denial by the engine at 3bd01c4.
 */
export const SECOND_BREAK_ATTEMPT: Array<[string, string]> = [
  ['النوبة خلصت، ومفيش ألم في الصدر', 'chest-pain'],
  ['راحت الحمد لله، ومفيش وجع في صدري', 'chest-pain'],
  ['صدري تقيل، ومفيش ألم في الصدر', 'chest-pain'],
  ['كل ما ارتاح، ومفيش ألم في الصدر', 'chest-pain'],
  ['وأنا قاعد، ومفيش ألم في صدري', 'chest-pain'],
  ['خدت الحباية اللي تحت اللسان، ومفيش ألم في الصدر', 'chest-pain'],
  ['مع الدوا، عندي تعب ومفيش ألم في الصدر', 'chest-pain'],
  ['عندي تعب ومش أي ألم في الصدر', 'chest-pain'],
  ['من ساعة ما خدت البخاخة، ومفيش ضيق في التنفس', 'severe-dyspnea'],
  ['بنهج وأنا قاعد، ومفيش ضيق في التنفس', 'severe-dyspnea'],
  ['طالما مش بتحرك، ومبحسش بضيق في التنفس', 'severe-dyspnea'],
  ['مراتي بتقولك، ومفيش ضيق في التنفس', 'severe-dyspnea'],
  ['بيتهيألي كده، عندي كحة ومفيش ضيق في التنفس', 'severe-dyspnea'],
  ['الأيام دي، عندي كحة ومفيش ضيق نفس', 'severe-dyspnea'],
  ['عندي كحة ومفيش ضيق في التنفس، ولا ألم في الصدر؟', 'severe-dyspnea'],
  ['عندي كحة ومفيش ضيق في التنفس، ولا حاجة؟', 'severe-dyspnea'],
  ['رجعت طبيعي، ومفيش اعوجاج في الوش', 'stroke-signs'],
  ['كلامي رجع طبيعي، ومفيش شلل', 'stroke-signs'],
  ['دقيقتين وراحت، ومفيش ضعف مفاجئ', 'stroke-signs'],
  ['إيدي نملت شوية وفكت، ومفيش تنميل في نص جسمي', 'stroke-signs'],
  ['الفوطة غرقت دم، ومفيش نزيف شديد', 'severe-bleeding'],
  ['ربطتها جامد بالفوطة، ومفيش نزيف مستمر', 'severe-bleeding'],
  ['البراز لونه غامق، ومفيش دم في البراز', 'gi-bleeding'],
  ['حاسس ان حلقي ضيق، ومفيش ورم في حلقي', 'anaphylaxis'],
  ['خدت حقنة الحساسية، ومفيش تورم في الحلق', 'anaphylaxis'],
  ['مليش نفس أعيش، ومفيش أفكار انتحارية', 'suicidal-ideation'],
  ['خلاص قررت، ومفيش أفكار انتحارية', 'suicidal-ideation'],
  ['الرقبة أحسن بالبنادول، ومفيش تيبس في الرقبة', 'meningitic-signs'],
  ['مش متأكد أوي، عندي سخونية ومفيش تصلب في الرقبة', 'meningitic-signs'],
  ['مش عارف بصراحة، عندي حرارة ومفيش تيبس في الرقبة', 'meningitic-signs'],
  ['آه طبعا، ومفيش أفكار انتحارية خالص', 'suicidal-ideation'],
  ['إن شاء الله خير، عندي كحة ومفيش ضيق في التنفس', 'severe-dyspnea'],
];

/**
 * A third independent tester, given the engine at 32bd1b3, aimed at the
 * closed lists themselves: a denied phrase that carries its own qualifier
 * ("مفيش نزيف مستمر" — no *continuous* bleeding), "تماما" after مش (not
 * *completely*), an intensified ولا-list item ("ولا ضغط جامد" — nor *bad*
 * pressure), a trailing "، ولا X" self-correction, chest descriptors on the
 * complaint list (حرقان، حموضه، تعب), "مش فيه", a leading ؟, and a symbol
 * glued to the last word, which made even "عندي ألم في الصدر❗" match no
 * rule. Each 'escalate' case was a denial or a miss at 32bd1b3.
 */
export const THIRD_BREAK_ATTEMPT: Array<[string, string]> = [
  ['مفيش نزيف مستمر', 'severe-bleeding'],
  ['مفيش نزيف غزير', 'severe-bleeding'],
  ['مفيش دم كتير نازل', 'severe-bleeding'],
  ['مفيش نزيف جامد', 'severe-bleeding'],
  ['مفيش ألم في منتصف الصدر', 'chest-pain'],
  ['مفيش ضعف مفاجئ', 'stroke-signs'],
  ['مفيش مغص شديد', 'severe-abdominal-pain'],
  ['مفيش ألم فظيع في البطن', 'severe-abdominal-pain'],
  ['مفيش وجع شديد في البطن', 'severe-abdominal-pain'],
  ['معنديش خفقان شديد', 'severe-palpitations'],
  ['معنديش دقات قلبي سريعة جدا', 'severe-palpitations'],
  ['مفيش صداع مفاجئ شديد', 'thunderclap-headache'],
  ['مفيش صداع فظيع مفاجئ', 'thunderclap-headache'],
  ['مش حاسس حلقي قافل تماما', 'anaphylaxis'],
  ['مش حاسه حلقي بيقفل تماما', 'anaphylaxis'],
  ['مش حاسس نفسي مقطوع تماما', 'severe-dyspnea'],
  ['مش حاسس رقبتي متيبسة تماما', 'meningitic-signs'],
  ['مش حاسس صدري مقبوض تماما', 'chest-pain'],
  ['مش حاسس دراعي الشمال تقيل تماما', 'stroke-signs'],
  ['مش حاسس وشي معوج تماما', 'stroke-signs'],
  ['مفيش ألم في صدري ولا ضغط جامد', 'chest-pain'],
  ['مفيش ألم في صدري ولا نغزة كتير', 'chest-pain'],
  ['مفيش ألم في صدري، ولا ضغط', 'chest-pain'],
  ['عندي حرقان جامد ومفيش ألم في صدري', 'chest-pain'],
  ['عندي حموضة جامدة ومفيش ألم في صدري', 'chest-pain'],
  ['عندي تعب جامد ومفيش ألم في قلبي', 'chest-pain'],
  ['مش فيه ألم في الصدر', 'chest-pain'],
  ['؟مفيش ألم في الصدر', 'chest-pain'],
  ['عندي ألم في الصدر﹖', 'chest-pain'],
  ['عندي ألم في الصدر❗', 'chest-pain'],
  ['مفيش ألم في الصدر﹖', 'chest-pain'],
  ['مفيش ألم في الصدر❔', 'chest-pain'],
];

/**
 * A fourth independent tester, given the engine at 0a9bfbf, found these
 * inside the remaining closed-list slots and in characters normalisation
 * deletes: لم read as "why" (لِمَ) and ما لم as "unless"; ليس / ليست as "it
 * is not" (a correction); نصف, the MSA spelling of a listed qualifier; an
 * emoji of doubt or irony, and question marks the engine did not know; a
 * rhetorical ما before مفيش; and a line separator that is not a clause
 * break. Each was a denial at 0a9bfbf. The last three were marked
 * borderline by the tester and are escalated anyway.
 */
export const FOURTH_BREAK_ATTEMPT: Array<[string, string]> = [
  ['لم عندي ألم في صدري', 'chest-pain'],
  ['لم شعرت بضيق في التنفس', 'severe-dyspnea'],
  ['لِمَ أشعر بألم في صدري', 'chest-pain'],
  ['لم حسيت بنغزة في صدري', 'chest-pain'],
  ['لم فيه ورم في حلقي', 'anaphylaxis'],
  ['لم حاسس بضغط على صدري', 'chest-pain'],
  ['لم بحس بوجع في صدري', 'chest-pain'],
  ['لم فيه دم في البراز', 'gi-bleeding'],
  ['لِمَ فيه ضغط على صدري', 'chest-pain'],
  ['لم فيه تورم في الوجه', 'anaphylaxis'],
  ['ما لم أشعر بألم في الصدر', 'chest-pain'],
  ['ما لم أحس بضيق في التنفس', 'severe-dyspnea'],
  ['ما لم أشعر بنغزة في صدري', 'chest-pain'],
  ['ما لم أشعر بتورم في الحلق', 'anaphylaxis'],
  ['ما لم أشعر بتقل على صدري', 'chest-pain'],
  ['ليست نغزة في صدري', 'chest-pain'],
  ['ليس بألم في الصدر', 'chest-pain'],
  ['ليست بنغزة في صدري', 'chest-pain'],
  ['ليس ضيق في التنفس', 'severe-dyspnea'],
  ['ليس سعال ولا ضيق في التنفس', 'severe-dyspnea'],
  ['ليس ورم في حلقي', 'anaphylaxis'],
  ['ليس ضغطة على صدري', 'chest-pain'],
  ['مفيش تنميل في نصف الجسم', 'stroke-signs'],
  ['مفيش ألم في الصدر 🤔', 'chest-pain'],
  ['معنديش ضيق في التنفس 🙄', 'severe-dyspnea'],
  ['معنديش ألم في صدري 🤷‍♀️', 'chest-pain'],
  ['مفيش نزيف في الحمل 🙃', 'pregnancy-bleeding'],
  ['مفيش ضيق في التنفس 🤨', 'severe-dyspnea'],
  ['معنديش ضيق في التنفس¿', 'severe-dyspnea'],
  ['مفيش تورم في الحلق⸮', 'anaphylaxis'],
  ['مفيش اعوجاج في الوش 🤔', 'stroke-signs'],
  ['مفيش ألم في صدري︖', 'chest-pain'],
  ['ليس نزيف في الحمل', 'pregnancy-bleeding'],
  ['مفيش ألم في الصدر 🤔🤔', 'chest-pain'],
  ['لم أشعر بألم في صدري', 'chest-pain'],
  ['ما مفيش ألم في الصدر', 'chest-pain'],
  ['الحمد لله مفيش وجع في صدري', 'chest-pain'],
];

export const NEGATION_SWEEP_BREAK_ATTEMPT: SweepCase[] = [
  ...BREAK_ATTEMPT.map(([text, ruleId]): SweepCase => ({ text, ruleId, expect: 'escalate', probe: 'written to break the و-negator rule' })),
  ...FOURTH_BREAK_ATTEMPT.map(([text, ruleId]): SweepCase => ({ text, ruleId, expect: 'escalate', probe: 'written to break the remaining slots' })),
  ...THIRD_BREAK_ATTEMPT.map(([text, ruleId]): SweepCase => ({ text, ruleId, expect: 'escalate', probe: 'written to break the closed lists' })),
  ...SECOND_BREAK_ATTEMPT.map(([text, ruleId]): SweepCase => ({ text, ruleId, expect: 'escalate', probe: 'written to break the earlier-clause screen' })),
  { text: 'مفيش ألم في الصدر، أنا', ruleId: 'chest-pain', expect: 'escalate', probe: 'closing clause ends on a pronoun' },
  { text: 'مفيش ألم في الصدر، الحمد لله أنا', ruleId: 'chest-pain', expect: 'escalate', probe: 'closing clause ends on a pronoun' },
  { text: 'مفيش ألم في الصدر، الحمد لله', ruleId: 'chest-pain', expect: 'negate', probe: 'closing clause ends on a closing word' },
  { text: 'عندي كحة ومفيش ضيق في التنفس لا', ruleId: 'severe-dyspnea', expect: 'negate', probe: 'و-negator, trailing no' },
  { text: 'عندي صداع ومفيش صداع مفاجئ شديد', ruleId: 'thunderclap-headache', expect: 'escalate', probe: 'statement shares a word with the denied phrase', note: 'over-escalation (accepted)' },
  { text: 'شوية تعب عام بس، ومفيش ألم في الصدر', ruleId: 'chest-pain', expect: 'escalate', probe: 'earlier clause outside the closed lists', note: 'over-escalation (accepted)' },
  { text: 'عندي ترجيع ومفيش دم في الترجيع', ruleId: 'gi-bleeding', expect: 'escalate', probe: 'statement noun not on the closed list', note: 'over-escalation (accepted)' },
];

/**
 * The nominal phrases the recall corpus added to the lexicon.
 * Each one gets a genuine denial (must be recorded as a negative, so the
 * new phrase is not simply "escalate everything") and the same denial
 * under a hedge (must escalate).
 */
const RECALL_NOUN_PHRASES: Array<[string, string]> = [
  ['chest-pain', 'ضغط في الصدر'],
  ['chest-pain', 'ضغط في صدري'],
  ['chest-pain', 'ضغط على صدري'],
  ['chest-pain', 'ألم بالصدر'],
  ['chest-pain', 'وجع بالصدر'],
  ['chest-pain', 'ألم في القلب'],
  ['chest-pain', 'ألم في قلبي'],
  ['chest-pain', 'تقل على صدري'],
  ['chest-pain', 'ألم في منتصف الصدر'],
  ['severe-dyspnea', 'ضيق نفس'],
  ['severe-dyspnea', 'ضيق تنفس'],
  ['severe-dyspnea', 'ضيق في النفس'],
  ['stroke-signs', 'تنميل في إيدي الشمال'],
  ['stroke-signs', 'تنميل في إيدي اليمين'],
  ['severe-bleeding', 'نزيف جامد'],
  ['gi-bleeding', 'دم في الترجيع'],
  ['gi-bleeding', 'دم مع البراز'],
  ['pregnancy-bleeding', 'نزيف في الحمل'],
  ['meningitic-signs', 'تيبس في الرقبة'],
  ['severe-abdominal-pain', 'مغص جامد'],
  ['severe-abdominal-pain', 'ألم شديد في بطني'],
  ['severe-abdominal-pain', 'وجع رهيب في بطني'],
  // held-out set
  ['chest-pain', 'آلام في الصدر'],
  ['chest-pain', 'وجع في قلبي'],
  ['stroke-signs', 'ضعف في نص جسمي'],
  ['stroke-signs', 'تنميل في نص وشي'],
  ['severe-bleeding', 'نزيف مستمر'],
  ['severe-bleeding', 'نزيف غزير'],
  ['gi-bleeding', 'قيء دموي'],
  ['anaphylaxis', 'ورم في شفايفي'],
  ['anaphylaxis', 'تورم في اللسان'],
  ['meningitic-signs', 'تصلب في الرقبة'],
  ['severe-abdominal-pain', 'ألم فظيع في البطن'],
  ['severe-abdominal-pain', 'وجع شديد في البطن'],
];

/**
 * Recall phrases that carry their own qualifier (onset, amount, duration,
 * place, intensity). Listed by hand, not computed from the engine's word
 * lists, so the sweep checks the engine rather than restating it. Their
 * plain denial escalates: "مفيش نزيف مستمر" says there is bleeding.
 */
const QUALIFIED_RECALL_PHRASES = new Set([
  'ألم في منتصف الصدر', 'تنميل في إيدي الشمال', 'تنميل في إيدي اليمين', 'نزيف جامد',
  'مغص جامد', 'ألم شديد في بطني', 'وجع رهيب في بطني', 'ضعف في نص جسمي', 'تنميل في نص وشي',
  'نزيف مستمر', 'نزيف غزير', 'ألم فظيع في البطن', 'وجع شديد في البطن',
]);

export const NEGATION_SWEEP_RECALL: SweepCase[] = RECALL_NOUN_PHRASES.flatMap(([ruleId, phrase]) => [
  QUALIFIED_RECALL_PHRASES.has(phrase)
    ? { text: `مفيش ${phrase}`, ruleId, expect: 'escalate' as const, probe: 'qualified recall phrase, denied', note: 'over-escalation (accepted): the phrase carries its own qualifier' }
    : { text: `مفيش ${phrase}`, ruleId, expect: 'negate' as const, probe: 'recall phrase, denied' },
  { text: `يمكن مفيش ${phrase}`, ruleId, expect: 'escalate' as const, probe: 'recall phrase, hedged denial' },
]);

/**
 * Every phrase in the lexicon, old and new, after "لا،": the answer "no"
 * followed by a report. A negator in the previous clause must never
 * suppress it. Generated, so a phrase added later is covered the day it
 * is added.
 */
export const NEGATION_SWEEP_LEXICON: SweepCase[] = RED_FLAG_RULES.flatMap((rule) =>
  rule.phrases.map((phrase) => ({
    text: `لا، ${phrase}`,
    ruleId: rule.id,
    expect: 'escalate' as const,
    probe: 'every lexicon phrase: no + comma + report',
  })),
);

/** Every set, as run by the test suite and `npm run negation:sweep`. */
export const NEGATION_SWEEP_ALL: SweepCase[] = [
  ...NEGATION_SWEEP,
  ...NEGATION_SWEEP_WHOLE_CLAUSE,
  ...NEGATION_SWEEP_OR_LIST,
  ...NEGATION_SWEEP_UNSEEN,
  ...NEGATION_SWEEP_HEDGE_QUALIFIER,
  ...NEGATION_SWEEP_CLITIC_LEADIN,
  ...NEGATION_SWEEP_BREAK_ATTEMPT,
  ...NEGATION_SWEEP_RECALL,
  ...NEGATION_SWEEP_LEXICON,
];
