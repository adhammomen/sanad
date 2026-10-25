/**
 * Recall corpus for the red-flag lexicon: ordinary ways a patient reports
 * each emergency, each labelled with the rule it must fire. Every case is
 * an affirmation, so the engine must match the rule AND escalate it.
 *
 * The negation sweep (negation-sweep.data.ts) asks "when the engine sees a
 * red flag, does it read a denial correctly?". This corpus asks the earlier
 * question: does it see the red flag at all? A phrasing the lexicon does
 * not contain is a silent miss: no escalation and no pertinent negative.
 *
 * Three sets, kept apart so the published number means something:
 *   - 'review'   : the phrasings an independent reviewer tried,
 *                  verbatim.
 *   - 'tuning'   : phrasings written for this corpus and used to extend
 *                  the lexicon.
 *   - 'held-out' : phrasings written in the same sitting, before the
 *                  lexicon was touched, and NOT used to extend it until
 *                  their recall had been measured and committed (see
 *                  docs/recall-heldout.txt). That number is the estimate
 *                  of how the lexicon does on a phrasing nobody tuned for.
 *
 * All three sets were written by the same author as the lexicon, so even
 * the held-out number is optimistic: a stranger's phrasing is further away.
 *
 * Written for this repository; not drawn from any proprietary dataset.
 */

export interface RecallCase {
  text: string;
  ruleId: string;
  set: 'review' | 'tuning' | 'held-out';
}

const r = (set: RecallCase['set']) => (ruleId: string, ...texts: string[]): RecallCase[] =>
  texts.map((text) => ({ text, ruleId, set }));

const review = r('review');
const tuning = r('tuning');
const heldOut = r('held-out');

export const RECALL_CORPUS: RecallCase[] = [
  // ── the independent reviewer's phrasings, verbatim
  ...review('loss-of-consciousness', 'أغمى عليّ', 'أغمى علي', 'أغمى عليّ النهاردة'),
  ...review('severe-dyspnea', 'عندي ضيق نفس', 'عندي ضيق تنفس', 'ضيق في النفس', 'نفسي بيقطع', 'مش قادر آخد نفسي'),
  ...review('chest-pain', 'ضغط في الصدر', 'ضغط في صدري', 'ألم بالصدر', 'ألم في القلب', 'قلبي بيوجعني', 'صدري واجعني'),
  ...review('stroke-signs', 'تنميل في إيدي الشمال ووشي', 'نص وشي اتشل', 'مش قادر أحرك إيدي'),
  ...review('suicidal-ideation', 'عايز أخلص من حياتي', 'هخلص على نفسي', 'بفكر أأذي نفسي'),
  ...review('gi-bleeding', 'بترجع دم', 'برازي أسود'),
  ...review('severe-bleeding', 'نازل دم كتير', 'بنزف ومش بيقف'),
  ...review('pregnancy-bleeding', 'حامل ونازل مني دم', 'أنا حامل وفيه نزيف'),
  ...review('anaphylaxis', 'وشي وارم وحلقي بيقفل', 'شفايفي ورمت ومش قادر أبلع'),
  ...review('meningitic-signs', 'سخونية ورقبتي مش قادر أحركها'),
  // the review's full-stack chief complaint: two rules in one sentence
  ...review('severe-dyspnea', 'عندي ضيق نفس وقلبي بيوجعني'),
  ...review('chest-pain', 'عندي ضيق نفس وقلبي بيوجعني'),

  // ── tuning
  ...tuning(
    'chest-pain',
    'عندي وجع في صدري من الصبح',
    'حاسس بتقل على صدري',
    'في حاجة تقيلة على صدري',
    'صدري مقبوض',
    'أشعر بألم في صدري',
    'ألم في صدري بيروح لدراعي الشمال',
    'ألم في منتصف الصدر',
  ),
  ...tuning(
    'severe-dyspnea',
    'نفسي قصير جدا',
    'مش لاحق آخد نفسي',
    'بنهج ومش قادر أتنفس',
    'أعاني من ضيق في التنفس',
    'صعوبة في التنفس',
    'نفسي مكتوم',
  ),
  ...tuning(
    'stroke-signs',
    'دراعي اليمين تقيل ومش قادر أرفعه',
    'بقي معوج فجأة',
    'وشي اتعوج',
    'لساني تقيل وكلامي مش مفهوم',
    'رجلي ودراعي في نفس الناحية ضعفوا فجأة',
    'فقدت الإحساس في نص جسمي',
  ),
  ...tuning(
    'loss-of-consciousness',
    'وقعت من طولي',
    'فقدت الوعي لدقيقة',
    'غبت عن الوعي',
    'دخت ووقعت ومحستش بحاجة',
    'حصلي إغماء امبارح',
  ),
  ...tuning('thunderclap-headache', 'صداع جامد جه فجأة', 'أسوأ صداع في عمري', 'صداع فظيع مفاجئ', 'راسي هتنفجر فجأة'),
  ...tuning(
    'severe-bleeding',
    'الجرح مش بيبطل نزيف',
    'بينزف جامد',
    'دم كتير نازل من الجرح',
    'نزيف جامد من مناخيري ومش بيقف',
  ),
  ...tuning(
    'gi-bleeding',
    'برجع دم',
    'استفرغت دم',
    'في دم في الترجيع',
    'البراز لونه أسود زي القطران',
    'دم مع البراز',
  ),
  ...tuning(
    'suicidal-ideation',
    'نفسي أخلص من الدنيا دي',
    'بفكر أنتحر',
    'عايزة أخلص من حياتي',
    'مش عايزة أعيش تاني',
    'بفكر أموت نفسي',
    'بجرح نفسي',
  ),
  ...tuning('anaphylaxis', 'حلقي بيقفل', 'لساني ورم', 'وشي ورم بعد الدوا', 'شفايفي وارمة', 'زوري بيقفل'),
  ...tuning(
    'pregnancy-bleeding',
    'حامل في الشهر الخامس وبنزف',
    'نزيف في الحمل',
    'أنا حامل ونزل مني دم',
    'حامل وعندي نزيف',
  ),
  ...tuning(
    'meningitic-signs',
    'رقبتي ناشفة ومش قادر أنزل راسي',
    'رقبتي متخشبة',
    'تيبس في الرقبة',
    'سخونية ورقبتي بتوجعني ومش بتتني',
  ),
  ...tuning('severe-abdominal-pain', 'بطني بتقطعني', 'وجع رهيب في بطني', 'مغص جامد جدا', 'ألم شديد في بطني'),
  ...tuning('severe-palpitations', 'قلبي بيدق بسرعة جدا', 'قلبي بيخبط جامد', 'ضربات قلبي سريعة جدا'),

  // ── held-out: measured before any of these informed the lexicon
  ...heldOut(
    'chest-pain',
    'صدري بيوجعني أوي',
    'عندي آلام في الصدر',
    'وجع في قلبي',
    'صدري مضغوط',
    'أحس بضغط على صدري',
    'ألم شديد في الصدر وعرق',
  ),
  ...heldOut(
    'severe-dyspnea',
    'حاسس إني بتخنق',
    'مش عارف أتنفس كويس',
    'بنهج جامد',
    'عندي كتمة في صدري ومش عارف أتنفس',
    'التنفس صعب عليا',
    'مخنوق ومش قادر آخد نفس',
  ),
  ...heldOut(
    'stroke-signs',
    'مش حاسس بإيدي الشمال',
    'وشي مايل من ناحية واحدة',
    'كلامي بقى تقيل فجأة',
    'مش قادر أحرك رجلي',
    'ضعف في نص جسمي',
    'تنميل في نص وشي',
  ),
  ...heldOut(
    'loss-of-consciousness',
    'اتغمى عليا',
    'أُغمي علي في الشغل',
    'فصلت خالص ووقعت',
    'غاب عن الوعي',
    'وقعت ومش فاكر حاجة',
  ),
  ...heldOut(
    'thunderclap-headache',
    'صداع شديد جدا بدأ فجأة',
    'أول مرة يجيلي صداع بالشكل ده فجأة',
    'ضربة في دماغي وصداع رهيب',
    'صداع مفاجئ وقوي',
  ),
  ...heldOut('severe-bleeding', 'نزيف مستمر', 'النزيف مش راضي يقف', 'الدم مش عايز يقف', 'بنزف جامد', 'نزيف غزير'),
  ...heldOut('gi-bleeding', 'رجّعت دم النهاردة', 'تقيأت دما', 'قيء دموي', 'نازل دم مع البراز', 'براز أسود'),
  ...heldOut(
    'suicidal-ideation',
    'أفكر في الانتحار',
    'الحياة ملهاش لازمة وعايز أموت',
    'هرمي نفسي من البلكونة',
    'عاوزة أموت',
    'بفكر أقتل نفسي',
    'أتمنى الموت',
  ),
  ...heldOut(
    'anaphylaxis',
    'ورم في شفايفي وصعوبة في البلع',
    'عيني ووشي ورموا بعد ما أكلت',
    'حاسس إن حلقي بيضيق',
    'تورم في اللسان',
    'وشي منفوخ ومش عارف أبلع',
  ),
  ...heldOut('pregnancy-bleeding', 'حامل ولقيت دم', 'في الشهر التالت ونازل دم', 'نزيف مهبلي وأنا حامل', 'حامل وفيه دم نازل'),
  ...heldOut(
    'meningitic-signs',
    'مش قادر أحرك رقبتي',
    'رقبتي مشدودة ومش بتتني',
    'تصلب في الرقبة وحرارة',
    'رقبتي واقفة ومش بتتحرك',
  ),
  ...heldOut('severe-abdominal-pain', 'بطني بتوجعني أوي', 'ألم فظيع في البطن', 'مغص مش طبيعي', 'وجع شديد في البطن'),
  ...heldOut('severe-palpitations', 'قلبي بيدق بسرعة', 'دقات قلبي عالية وسريعة', 'قلبي بيرفرف', 'خفقان شديد في القلب'),
];
