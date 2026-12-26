import { getHud } from './store';

export type L10n = { ar: string; en: string };

const UI: Record<string, L10n> = {
  title: { ar: 'ميناء الحديد', en: 'IRON HARBOR' },
  subtitle: { ar: 'العائلة', en: 'THE FAMILY' },
  tagline: { ar: 'قصة جريمة في مدينة لا تنام — ١٩٣٢', en: 'A crime story in the city that never sleeps — 1932' },
  newGame: { ar: 'قصة جديدة', en: 'New Story' },
  continue: { ar: 'متابعة', en: 'Continue' },
  freeRide: { ar: 'تجوّل حر', en: 'Free Ride' },
  settings: { ar: 'الإعدادات', en: 'Settings' },
  controls: { ar: 'التحكم', en: 'Controls' },
  credits: { ar: 'عن اللعبة', en: 'About' },
  back: { ar: 'رجوع', en: 'Back' },
  resume: { ar: 'متابعة اللعب', en: 'Resume' },
  restartMission: { ar: 'إعادة المهمة', en: 'Restart Mission' },
  toMenu: { ar: 'القائمة الرئيسية', en: 'Main Menu' },
  paused: { ar: 'إيقاف مؤقت', en: 'PAUSED' },
  wasted: { ar: 'سقطت', en: 'WASTED' },
  busted: { ar: 'انتهى أمرك', en: 'YOU DIED' },
  retry: { ar: 'حاول مجدداً', en: 'Try Again' },
  respawn: { ar: 'العودة للحياة', en: 'Respawn' },
  language: { ar: 'اللغة', en: 'Language' },
  quality: { ar: 'جودة الرسوميات', en: 'Graphics Quality' },
  low: { ar: 'منخفضة', en: 'Low' },
  medium: { ar: 'متوسطة', en: 'Medium' },
  high: { ar: 'عالية', en: 'High' },
  volume: { ar: 'مستوى الصوت', en: 'Master Volume' },
  music: { ar: 'الموسيقى', en: 'Music' },
  sens: { ar: 'حساسية الماوس', en: 'Mouse Sensitivity' },
  fov: { ar: 'زاوية الرؤية', en: 'Field of View' },
  showFps: { ar: 'إظهار الإطارات', en: 'Show FPS' },
  on: { ar: 'تشغيل', en: 'On' },
  off: { ar: 'إيقاف', en: 'Off' },
  clickToPlay: { ar: 'انقر على الشاشة لالتقاط الماوس', en: 'Click the screen to capture the mouse' },
  loading: { ar: 'جارٍ بناء المدينة…', en: 'Building the city…' },
  health: { ar: 'الصحة', en: 'HEALTH' },
  wantedLbl: { ar: 'مطلوب', en: 'WANTED' },
  searching: { ar: 'الشرطة تبحث عنك…', en: 'Police are searching…' },
  carHp: { ar: 'السيارة', en: 'VEHICLE' },
  kmh: { ar: 'كم/س', en: 'KM/H' },
  mission: { ar: 'المهمة', en: 'MISSION' },
  freeRoamObj: { ar: 'تجوّل بحرية في المدينة. اكتشف، اقتحم، واصنع اسمك.', en: 'Roam the city freely. Explore, fight and make a name.' },
  missionPassed: { ar: 'نجحت المهمة', en: 'MISSION PASSED' },
  missionFailed: { ar: 'فشلت المهمة', en: 'MISSION FAILED' },
  chapter: { ar: 'الفصل', en: 'CHAPTER' },
  press: { ar: 'اضغط', en: 'Press' },
  enterCar: { ar: 'ركوب السيارة', en: 'Enter vehicle' },
  carjack: { ar: 'سرقة السيارة', en: 'Hijack vehicle' },
  exitCar: { ar: 'النزول من السيارة', en: 'Exit vehicle' },
  shop: { ar: 'متجر السلاح: ذخيرة + إسعاف ($60)', en: "Pawn & Arms: ammo + medkit ($60)" },
  shopNoMoney: { ar: 'لا تملك مالاً كافياً ($60)', en: 'Not enough cash ($60)' },
  shopDone: { ar: 'تم التزوّد بالذخيرة والعلاج', en: 'Restocked ammo and health' },
  garagePrompt: { ar: 'ورشة جينو: إخفاء السيارة وإزالة البحث', en: "Gino's garage: hide the car, clear heat" },
  garageDone: { ar: 'اختفى أثرك. الشرطة فقدتك.', en: 'You vanished. The cops lost you.' },
  continueDlg: { ar: 'متابعة', en: 'Continue' },
  skip: { ar: 'تخطي', en: 'Skip' },
  endTitle: { ar: 'عائلة واحدة، قدر واحد', en: 'One Family, One Fate' },
  endText: {
    ar: 'سقط سايلاس كرين وانتهى حكم عصابة الذئاب. ميناء الحديد صار لعائلة رافيلّو. أكملت القصة — يمكنك التجوّل الحر الآن.',
    en: 'Silas Crane is dead and the Harbor Wolves are finished. Iron Harbor belongs to the Ravello family. Story complete — you can keep roaming now.',
  },
  endBtn: { ar: 'متابعة بالتجوّل الحر', en: 'Continue in Free Ride' },
  car: { ar: 'سيارة', en: 'Car' },
  fists: { ar: 'قبضتان', en: 'Fists' },
  bat: { ar: 'مضرب بيسبول', en: 'Baseball Bat' },
  revolver: { ar: 'مسدس', en: 'Revolver' },
  shotgun: { ar: 'بندقية صيد', en: 'Shotgun' },
  smg: { ar: 'رشاش', en: 'Submachine Gun' },
  newWeapon: { ar: 'سلاح جديد:', en: 'New weapon:' },
  killedBy: { ar: 'قُتلت', en: 'You were killed' },
  carBurn: { ar: 'السيارة تحترق! انزل فوراً!', en: 'Vehicle on fire! Get out!' },
  radioOn: { ar: 'الراديو: جاز الثلاثينيات', en: 'Radio: 1930s Jazz' },
  radioOff: { ar: 'الراديو مغلق', en: 'Radio off' },
  roundsOut: { ar: 'نفدت الذخيرة', en: 'Out of ammo' },
  pickup: { ar: 'التقطت', en: 'Picked up' },
  medkit: { ar: 'حقيبة إسعاف', en: 'Medkit' },
  ammoBox: { ar: 'ذخيرة', en: 'Ammo' },
  cash: { ar: 'نقود', en: 'Cash' },
  rain: { ar: 'بدأ المطر', en: 'It started raining' },
  clear: { ar: 'توقف المطر', en: 'The rain stopped' },
  progressSaved: { ar: 'تم حفظ التقدم', en: 'Progress saved' },
  timeSkip: { ar: 'تم تقديم الوقت', en: 'Time advanced' },
  crimeKill: { ar: 'جريمة قتل!', en: 'Homicide!' },
  copsAlert: { ar: 'الشرطة في أثرك!', en: 'The police are after you!' },
  about1: {
    ar: 'ميناء الحديد: العائلة — لعبة أكشن عالم مفتوح بأجواء عصابات الثلاثينيات. كل شيء فيها مولّد برمجياً: المدينة والشخصيات والسيارات والخامات والموسيقى والمؤثرات الصوتية.',
    en: 'Iron Harbor: The Family — an open-world 1930s gangster action game. Everything is generated procedurally: the city, characters, cars, textures, music and sound effects.',
  },
  about2: { ar: 'مبنية بـ Three.js و React و Web Audio.', en: 'Built with Three.js, React and the Web Audio API.' },
  about3: { ar: 'لعبة أصلية بالكامل: الاسم والشخصيات والقصة والمدينة من تصميمنا.', en: 'A fully original game: name, characters, story and city are all our own.' },
};

export function t(key: string): string {
  const e = UI[key];
  if (!e) return key;
  return e[getHud().lang];
}
export function tl(l: L10n | string): string {
  if (typeof l === 'string') return l;
  return l[getHud().lang];
}
export function useT(lang: 'ar' | 'en') {
  return (key: string) => UI[key]?.[lang] ?? key;
}
