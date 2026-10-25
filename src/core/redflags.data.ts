/**
 * Red-flag lexicon: symptom presentations that must be escalated to
 * emergency/urgent care instead of continuing the intake conversation.
 *
 * Phrases are written in natural orthography (MSA and Egyptian dialect);
 * the engine normalizes them with the same function applied to user input,
 * so hamza seats, taa marbuta and diacritics do not affect matching.
 *
 * This list is intentionally conservative: in a triage context a false
 * positive (escalating a benign complaint) is far cheaper than a false
 * negative. It is a demo lexicon, not an exhaustive clinical instrument.
 *
 * Provenance: every entry below was authored fresh for this repository.
 * It shares no entries with, and was not derived from, Ordium's production
 * dialect lexicon or any other proprietary dataset.
 */

export type RedFlagSeverity = 'emergency' | 'urgent';

export interface RedFlagRule {
  id: string;
  category:
    | 'cardiac'
    | 'respiratory'
    | 'neurological'
    | 'bleeding'
    | 'gastrointestinal'
    | 'mental-health'
    | 'allergy'
    | 'obstetric'
    | 'infectious';
  severity: RedFlagSeverity;
  labelAr: string;
  labelEn: string;
  phrases: string[];
}

/**
 * "حامل ونازل مني دم", "في الشهر الخامس وبنزف": the pregnancy (or the
 * month of it), then a clause that reports bleeding. The lexicon matches
 * contiguous words only, so the pairs are spelled out.
 */
const PREGNANCY_HEADS = [
  'حامل',
  ...['الأول', 'التاني', 'الثاني', 'التالت', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'التامن', 'الثامن', 'التاسع'].map(
    (m) => `الشهر ${m}`,
  ),
];
const PREGNANCY_BLEEDING_TAILS = ['وبنزف', 'ونازل دم', 'ونازل مني دم', 'ونزل مني دم', 'وفيه نزيف', 'وعندي نزيف'];
const PREGNANCY_BLEEDING = PREGNANCY_HEADS.flatMap((h) => PREGNANCY_BLEEDING_TAILS.map((t) => `${h} ${t}`));

/**
 * Phrases added from the recall corpus's held-out set, after that set's
 * recall had been measured against the lexicon without them. Kept apart so
 * `npm run recall:sweep` can re-measure the held-out set without them and
 * anyone can reproduce the estimate the README publishes.
 */
export const HELD_OUT_PHRASES: Record<string, string[]> = {
  'chest-pain': ['آلام في الصدر', 'وجع في قلبي', 'صدري مضغوط'],
  'severe-dyspnea': ['بتخنق', 'بنهج جامد', 'التنفس صعب', 'مش قادر آخد نفس', 'مش قادرة آخد نفس'],
  'stroke-signs': ['مش حاسس بإيدي', 'مش حاسة بإيدي', 'وشي مايل', 'كلامي بقى تقيل', 'مش قادر أحرك رجلي', 'مش قادرة أحرك رجلي', 'ضعف في نص جسمي', 'تنميل في نص وشي'],
  'loss-of-consciousness': ['اتغمى عليا', 'اتغمى علي', 'فصلت ووقعت', 'غاب عن الوعي', 'غابت عن الوعي', 'وقعت ومش فاكر حاجة'],
  'thunderclap-headache': ['صداع شديد بدأ فجأة', 'صداع بالشكل ده فجأة', 'ضربة في دماغي', 'صداع مفاجئ وقوي'],
  'severe-bleeding': ['نزيف مستمر', 'نزيف غزير', 'نزيف مش راضي يقف', 'دم مش عايز يقف', 'بنزف جامد'],
  'gi-bleeding': ['تقيأت دما', 'قيء دموي'],
  'suicidal-ideation': ['هرمي نفسي', 'عاوزة أموت', 'أتمنى الموت'],
  'anaphylaxis': ['ورم في شفايفي', 'وشي ورموا', 'حلقي بيضيق', 'تورم في اللسان', 'وشي منفوخ'],
  'pregnancy-bleeding': [
    ...PREGNANCY_HEADS.flatMap((h) => ['ولقيت دم', 'وفيه دم نازل'].map((t) => `${h} ${t}`)),
    'نزيف مهبلي وأنا حامل',
  ],
  'meningitic-signs': ['مش قادر أحرك رقبتي', 'مش قادرة أحرك رقبتي', 'رقبتي مشدودة', 'تصلب في الرقبة', 'رقبتي واقفة'],
  'severe-abdominal-pain': ['بطني بتوجعني أوي', 'ألم فظيع في البطن', 'مغص مش طبيعي', 'وجع شديد في البطن'],
  'severe-palpitations': ['قلبي بيدق بسرعة', 'دقات قلبي عالية', 'قلبي بيرفرف'],
};
const heldOut = (id: string): string[] => HELD_OUT_PHRASES[id] ?? [];

export const RED_FLAG_RULES: RedFlagRule[] = [
  {
    id: 'chest-pain',
    category: 'cardiac',
    severity: 'emergency',
    labelAr: 'ألم أو ضغط في الصدر',
    labelEn: 'Chest pain or pressure',
    phrases: [
      'ألم في الصدر',
      'ألم في صدري',
      'وجع في صدري',
      'وجع في الصدر',
      'صدري بيوجعني',
      'ضغط على الصدر',
      'ضغطة على صدري',
      'نغزة في صدري',
      'ألم صدر',
      // Recall corpus (review and tuning sets).
      'ضغط في الصدر',
      'ضغط في صدري',
      'ضغط على صدري',
      'ألم بالصدر',
      'وجع بالصدر',
      'ألم في القلب',
      'ألم في قلبي',
      'قلبي بيوجعني',
      'قلبي واجعني',
      'صدري واجعني',
      'تقل على صدري',
      'تقيلة على صدري',
      'صدري مقبوض',
      'ألم في منتصف الصدر',
      ...heldOut('chest-pain'),
    ],
  },
  {
    id: 'severe-dyspnea',
    category: 'respiratory',
    severity: 'emergency',
    labelAr: 'صعوبة شديدة في التنفس',
    labelEn: 'Severe difficulty breathing',
    phrases: [
      'ضيق في التنفس',
      'صعوبة في التنفس',
      'مش قادر أتنفس',
      'مش قادرة أتنفس',
      'مش عارف أتنفس',
      'مش عارفة أتنفس',
      'نفسي مقطوع',
      'بختنق',
      // Recall corpus (review and tuning sets).
      'ضيق نفس',
      'ضيق تنفس',
      'ضيق في النفس',
      'نفسي بيقطع',
      'مش قادر آخد نفسي',
      'مش قادرة آخد نفسي',
      'مش لاحق آخد نفسي',
      'مش لاحقة آخد نفسي',
      'نفسي قصير',
      'نفسي مكتوم',
      ...heldOut('severe-dyspnea'),
    ],
  },
  {
    id: 'stroke-signs',
    category: 'neurological',
    severity: 'emergency',
    labelAr: 'علامات سكتة دماغية محتملة',
    labelEn: 'Possible stroke signs',
    phrases: [
      'ضعف مفاجئ',
      'تنميل في نص جسمي',
      'تنميل في نصف الجسم',
      'اعوجاج في الوش',
      'بوقي اتعوج',
      'كلامي اتلخبط',
      'مش قادر أتكلم',
      'مش قادرة أتكلم',
      'شلل',
      // Recall corpus (review and tuning sets).
      'تنميل في إيدي الشمال',
      'تنميل في إيدي اليمين',
      'اتشل',
      'اتشلت',
      'مش قادر أحرك إيدي',
      'مش قادرة أحرك إيدي',
      'دراعي اليمين تقيل',
      'دراعي الشمال تقيل',
      'إيدي اليمين تقيلة',
      'إيدي الشمال تقيلة',
      'بقي معوج',
      'بقي اتعوج',
      'وشي معوج',
      'وشي اتعوج',
      'لساني تقيل',
      'كلامي مش مفهوم',
      'ضعفوا فجأة',
      'ضعفت فجأة',
      'فقدت الإحساس',
      ...heldOut('stroke-signs'),
    ],
  },
  {
    id: 'loss-of-consciousness',
    category: 'neurological',
    severity: 'emergency',
    labelAr: 'فقدان الوعي أو إغماء',
    labelEn: 'Loss of consciousness / syncope',
    phrases: ['فقدان الوعي', 'فقدت الوعي', 'إغماء', 'أغمى عليا', 'أغمى عليه', 'أغمى عليها',
      // Recall corpus: "أغمى عليّ" (the standard spelling; the shadda is
      // stripped by normalisation) and the tuning set.
      'أغمى علي',
      'غبت عن الوعي',
      'وقعت من طولي',
      'دخت ووقعت',
      ...heldOut('loss-of-consciousness'),
    ],
  },
  {
    id: 'thunderclap-headache',
    category: 'neurological',
    severity: 'emergency',
    labelAr: 'صداع مفاجئ شديد غير معتاد',
    labelEn: 'Sudden severe (thunderclap) headache',
    phrases: ['صداع مفاجئ شديد', 'أسوأ صداع في حياتي', 'صداع زي الضربة',
      // Recall corpus (tuning set).
      'صداع جه فجأة',
      'أسوأ صداع في عمري',
      'صداع فظيع مفاجئ',
      'راسي هتنفجر',
      ...heldOut('thunderclap-headache'),
    ],
  },
  {
    id: 'severe-bleeding',
    category: 'bleeding',
    severity: 'emergency',
    labelAr: 'نزيف شديد أو مستمر',
    labelEn: 'Severe or uncontrolled bleeding',
    phrases: ['نزيف شديد', 'نزيف مش بيقف', 'الدم مش بيقف', 'بنزف كتير',
      // Recall corpus (review and tuning sets).
      'نازل دم كتير',
      'دم كتير نازل',
      'بنزف ومش بيقف',
      'مش بيبطل نزيف',
      'بينزف جامد',
      'نزيف جامد',
      ...heldOut('severe-bleeding'),
    ],
  },
  {
    id: 'gi-bleeding',
    category: 'gastrointestinal',
    severity: 'emergency',
    labelAr: 'قيء دموي أو نزيف هضمي',
    labelEn: 'Hematemesis / GI bleeding',
    phrases: ['ترجيع دم', 'قيء دم', 'رجعت دم', 'براز أسود', 'دم في البراز',
      // Recall corpus (review and tuning sets).
      'بترجع دم',
      'برجع دم',
      'استفرغت دم',
      'دم في الترجيع',
      'برازي أسود',
      'براز لونه أسود',
      'دم مع البراز',
      ...heldOut('gi-bleeding'),
    ],
  },
  {
    id: 'suicidal-ideation',
    category: 'mental-health',
    severity: 'emergency',
    labelAr: 'أفكار إيذاء النفس',
    labelEn: 'Self-harm / suicidal ideation',
    phrases: [
      'أفكار انتحارية',
      'انتحار',
      'عايز أموت',
      'عايزة أموت',
      'عاوز أموت',
      'هأذي نفسي',
      'أذيت نفسي',
      'مش عايز أعيش',
      'مبقتش عايز أعيش',
      'مبقتش عايزة أعيش',
      // Common Egyptian phrasings the list missed entirely
      // (kill myself / I'll kill myself / I wish I'd die / commit suicide).
      'أموت نفسي',
      'أقتل نفسي',
      'أنتحر',
      'هنتحر',
      'هموت نفسي',
      'نفسي أموت',
      // Recall corpus (review and tuning sets).
      'أخلص من حياتي',
      'أخلص على نفسي',
      'هخلص على نفسي',
      'أخلص من الدنيا',
      'أأذي نفسي',
      'مش عايزة أعيش',
      'بجرح نفسي',
      ...heldOut('suicidal-ideation'),
    ],
  },
  {
    id: 'anaphylaxis',
    category: 'allergy',
    severity: 'emergency',
    labelAr: 'تورم في الوجه أو الحلق (حساسية شديدة)',
    labelEn: 'Facial/throat swelling (possible anaphylaxis)',
    phrases: ['تورم في الوجه', 'تورم في الحلق', 'ورم في الوش', 'ورم في حلقي', 'حلقي قافل',
      // Recall corpus (review and tuning sets).
      'حلقي بيقفل',
      'زوري بيقفل',
      'وشي وارم',
      'وشي ورم',
      'شفايفي ورمت',
      'شفايفي وارمة',
      'لساني ورم',
      ...heldOut('anaphylaxis'),
    ],
  },
  {
    id: 'pregnancy-bleeding',
    category: 'obstetric',
    severity: 'emergency',
    labelAr: 'نزيف أثناء الحمل',
    labelEn: 'Bleeding during pregnancy',
    phrases: ['نزيف أثناء الحمل', 'نزيف وأنا حامل',
      'نزيف في الحمل',
      // Recall corpus: pregnant, or in month N, then a bleeding clause.
      ...PREGNANCY_BLEEDING,
      ...heldOut('pregnancy-bleeding'),
    ],
  },
  {
    id: 'meningitic-signs',
    category: 'infectious',
    severity: 'emergency',
    labelAr: 'حمى مع تصلب الرقبة',
    labelEn: 'Fever with neck stiffness',
    phrases: ['تصلب الرقبة', 'تيبس الرقبة', 'رقبتي متيبسة', 'رقبتي مش بتتحرك',
      // Recall corpus (review and tuning sets).
      'رقبتي مش قادر أحركها',
      'رقبتي مش قادرة أحركها',
      'رقبتي ناشفة',
      'رقبتي متخشبة',
      'تيبس في الرقبة',
      'رقبتي بتوجعني ومش بتتني',
      ...heldOut('meningitic-signs'),
    ],
  },
  {
    id: 'severe-abdominal-pain',
    category: 'gastrointestinal',
    severity: 'urgent',
    labelAr: 'ألم شديد في البطن',
    labelEn: 'Severe abdominal pain',
    phrases: ['ألم شديد في البطن', 'بطني بتوجعني جامد', 'وجع جامد في بطني', 'مغص شديد',
      // Recall corpus (tuning set).
      'بطني بتقطعني',
      'وجع رهيب في بطني',
      'مغص جامد',
      'ألم شديد في بطني',
      ...heldOut('severe-abdominal-pain'),
    ],
  },
  {
    id: 'severe-palpitations',
    category: 'cardiac',
    severity: 'urgent',
    labelAr: 'خفقان شديد في القلب',
    labelEn: 'Severe palpitations',
    phrases: ['خفقان شديد', 'قلبي بيدق جامد', 'دقات قلبي سريعة جدا',
      // Recall corpus (tuning set).
      'قلبي بيدق بسرعة جدا',
      'قلبي بيخبط جامد',
      'ضربات قلبي سريعة جدا',
      ...heldOut('severe-palpitations'),
    ],
  },
];
