import type { Game, MissionDef } from './Game';
import type { L10n } from './i18n';
import type { Actor, Vehicle } from './entities';
import { blockCenter } from './util';

const DARIO: L10n = { ar: 'داريو', en: 'Dario' };
const GINO: L10n = { ar: 'جينو', en: 'Gino' };
const DON: L10n = { ar: 'الدون رافيلّو', en: 'Don Ravello' };
const CRANE: L10n = { ar: 'سايلاس كرين', en: 'Silas Crane' };
const FARE: L10n = { ar: 'راكب', en: 'Passenger' };
const KEEPER: L10n = { ar: 'صاحب المحل', en: 'Shopkeeper' };
const THUG: L10n = { ar: 'بلطجي', en: 'Thug' };

const ln = (who: L10n, ar: string, en: string) => ({ who, text: { ar, en } as L10n });
const at = (a: { x: number; y: number; z: number }) => () => ({ x: a.x, y: a.y, z: a.z });
const face = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(b.x - a.x, b.z - a.z);
const stat = (g: Game, a: Actor) => { a.static = true; a.passive = true; a.dropsLoot = false; if (!g.missionActors.includes(a)) g.missionActors.push(a); return a; };
const carLost = (v: Vehicle): (() => L10n | null) => () => (v.exploded || v.burning > 0.01 ? { ar: 'تدمرت السيارة', en: 'The car was destroyed' } : null);

/* ----------------------------------------------------------- Chapter 1 */
const m1: MissionDef = {
  id: 'm1', chapter: 1, title: { ar: 'ليلة سائق التاكسي', en: 'The Night Fare' }, time: 17.6, arms: [],
  startAt: (g) => g.world.spots.garageDoor,
  async run(g) {
    const w = g.world;
    const gd = w.spots.garageDoor, gc = w.spots.garageCar;
    const taxi = g.spawnVehicle('taxi', gc.x, gc.z, Math.PI, { ai: 'parked', tag: 'm' });
    taxi.removeOnFar = false;
    const gino = stat(g, g.makeActor('gino', gd.x + 3, gd.z - 1.5, 0));
    gino.heading = face(gino, g.player);
    g.setObjective({ ar: 'تحدّث مع جينو', en: 'Talk to Gino' }, null);
    g.notice({ ar: 'W A S D للحركة • الماوس للنظر • F لركوب السيارة • E للتفاعل • M للخريطة', en: 'WASD move • Mouse look • F enter car • E interact • M map' });
    await g.sleep(1.2);
    await g.say([
      ln(GINO, 'داريو! جئت في وقتك. السيارة معبّأة بالوقود وجاهزة.', 'Dario! Right on time. The cab is gassed up and ready.'),
      ln(DARIO, 'من هو الراكب الليلة يا جينو؟', "Who's the fare tonight, Gino?"),
      ln(GINO, 'رجلان محترمان عند مطعم فينتشنزو. أوصلهما ولا تسأل. عائلة رافيلّو تدفع ضعف الأجرة لمن يعرف الصمت.', "Two gentlemen at Vincenzo's. Pick them up and ask nothing. The Ravello family pays double for quiet drivers."),
      ln(DARIO, 'الصمت هو أفضل مهاراتي.', 'Quiet is my best skill.'),
    ], at({ x: gino.x, y: 0, z: gino.z }));
    await g.enterVehicle({ ar: 'اركب سيارة الأجرة (F)', en: 'Get in the taxi (F)' }, taxi, carLost(taxi));
    const door = w.spots.restaurantDoor;
    const pick = { x: door.x + (w.landmarks.restaurant.face === 'S' ? 7 : 7), z: door.z + (w.landmarks.restaurant.face === 'S' ? 7 : -7) };
    await g.goTo({ ar: 'اذهب إلى مطعم فينتشنزو لاصطحاب الراكبين', en: "Drive to Vincenzo's to pick up the fares" }, pick, { r: 12, vehicle: taxi, fail: carLost(taxi) });
    taxi.throttle = 0;
    const p1 = g.makeActor('ravello', taxi.x, taxi.z), p2 = g.makeActor('ravello', taxi.x, taxi.z);
    p1.static = p2.static = true; p1.passive = p2.passive = true;
    g.missionActors.push(p1, p2);
    g.seat(p1, taxi, 1); g.seat(p2, taxi, 2);
    await g.say([
      ln(FARE, 'اضغط على البنزين يا فتى! ذئاب كرين خلفنا مباشرة!', "Step on it, kid! Crane's wolves are right behind us!"),
      ln(DARIO, 'ماذا؟! ولم أحصل على أجرتي بعد…', "What?! I haven't even been paid yet…"),
      ln(FARE, 'إلى ورشة جينو. لا تتوقف. لا تنظر للخلف.', "Gino's garage. Don't stop. Don't look back."),
    ], at({ x: taxi.x, y: 1, z: taxi.z }));
    const chasers: Vehicle[] = [];
    for (let i = 0; i < 2; i++) {
      const sp = g.roadSpawn(85 + i * 25, 120 + i * 30, taxi);
      const c = g.spawnVehicle(i ? 'coupe' : 'sedan', sp.x, sp.z, sp.heading, { ai: 'chase', faction: 'gang', driver: 'gang', gunner: true, tag: 'm', color: 0x2a2f26 });
      c.removeOnFar = false;
      chasers.push(c);
    }
    await g.goTo({ ar: 'اهرب من سيارات العصابة إلى ورشة جينو', en: "Escape the gang cars — reach Gino's garage" }, gd, { r: 13, vehicle: taxi, fail: carLost(taxi) });
    for (const c of chasers) g.removeVehicle(c);
    taxi.throttle = 0; taxi.brake = 1;
    await g.say([
      ln(GINO, 'يا إلهي… هل هذه رصاصات في سيارتي؟!', 'Mother of… are those bullet holes in my cab?!'),
      ln(FARE, 'أحسنت يا فتى. الدون يريد أن يراك. الآن، في مطعم فينتشنزو.', 'Nice driving, kid. The Don wants to see you. Now. Vincenzo\'s.'),
    ], at({ x: gino.x, y: 0, z: gino.z }));
    g.unseat(p1); g.unseat(p2);
    g.disposeActor(p1); g.disposeActor(p2);
    await g.goTo({ ar: 'اذهب إلى مطعم فينتشنزو لمقابلة الدون', en: "Go to Vincenzo's to meet the Don" }, door, { r: 6 });
    const f = w.landmarks.restaurant.face === 'S' ? 1 : -1;
    const don = stat(g, g.makeActor('don', door.x + 2.5, door.z - 1.6 * f, f > 0 ? 0 : Math.PI));
    don.heading = face(don, g.player);
    await g.say([
      ln(DON, 'إذن أنت الفتى الذي يقود وكأن الشيطان يجلس في المقعد الخلفي.', 'So you are the boy who drives like the devil sits in the back seat.'),
      ln(DARIO, 'فقط حين يطلق أحدهم النار عليّ يا دون رافيلّو.', 'Only when someone is shooting at me, Don Ravello.'),
      ln(DON, 'ذئاب كرين يخنقون الميناء. أحتاج رجالاً يحتفظون برؤوسهم باردة. من اليوم أنت تعمل لحسابي.', "Crane's Harbor Wolves are choking the docks. I need men who keep their heads cool. From today, you work for me."),
      ln(DARIO, 'وما الذي عليّ فعله؟', 'And what do I have to do?'),
      ln(DON, 'ابدأ صغيراً. بعض أصحاب المحلات يدينون لنا بحق الحماية. اجمعه… بلطف، إن أمكن.', 'Start small. Some shopkeepers owe us for protection. Collect it… gently, if possible.'),
    ], at({ x: don.x, y: 0, z: don.z }));
  },
};

/* ----------------------------------------------------------- Chapter 2 */
const m2: MissionDef = {
  id: 'm2', chapter: 2, title: { ar: 'حق الحماية', en: 'Protection Money' }, time: 19.3, arms: ['bat'],
  startAt: (g) => g.world.spots.restaurantDoor,
  async run(g) {
    const w = g.world;
    const R = 29.3;
    const shops = [
      { x: blockCenter(2), z: blockCenter(1) + R, name: 'A' },
      { x: blockCenter(3) + R, z: blockCenter(3), name: 'B' },
      { x: blockCenter(4), z: blockCenter(2) - R, name: 'C' },
    ];
    g.setObjective({ ar: 'خذ سيارة وابدأ الجولة', en: 'Grab a car and start your round' }, null);
    const sd = w.spots.restaurantDoor;
    const f = w.landmarks.restaurant.face === 'S' ? 1 : -1;
    g.spawnVehicle('sedan', sd.x + 9, sd.z + 8 * f, f > 0 ? Math.PI / 2 : -Math.PI / 2, { ai: 'parked', tag: 'm', color: 0x23364d });
    g.notice({ ar: 'سلّمك الدون مضرب بيسبول', en: 'The Don handed you a baseball bat' });
    await g.sleep(1.5);
    let collected = 0;
    for (let i = 0; i < shops.length; i++) {
      const s = shops[i];
      const keeper = stat(g, g.makeActor('civ', s.x, s.z));
      keeper.name = KEEPER;
      keeper.dropsLoot = false;
      keeper.static = true;
      const kfail = () => (keeper.dead ? { ar: 'قتلت أحد زبائن العائلة!', en: 'You killed one of the family’s clients!' } : null);
      await g.goTo({ ar: `اجمع الإتاوة (${collected}/3)`, en: `Collect protection money (${collected}/3)` }, s, { r: 4.5, fail: kfail });
      keeper.heading = face(keeper, g.player);
      if (i === 0) {
        await g.say([
          ln(KEEPER, 'ها هو المبلغ… أرجوك أخبر الدون أنني دائماً ملتزم.', 'Here it is… please tell the Don I am always on time.'),
        ], at({ x: keeper.x, y: 0, z: keeper.z }));
      } else {
        await g.say([
          ln(KEEPER, i === 1 ? 'لن أدفع لكم شيئاً بعد اليوم! رجال كرين قالوا إن عصركم انتهى!' : 'كرين وعدنا بحماية أفضل… ابتعد عن محلي!', i === 1 ? "I won't pay you another cent! Crane's men say your time is over!" : 'Crane promised us better protection… get out of my shop!'),
          ln(DARIO, 'هذا خطأ كبير يا صاحبي.', "That's a big mistake, friend."),
        ], at({ x: keeper.x, y: 0, z: keeper.z }));
        const n = i === 1 ? 3 : 4;
        const thugs: Actor[] = [];
        for (let k = 0; k < n; k++) {
          const a = g.spawnEnemy('thug', s.x + (k - 1.5) * 3, s.z + (i === 1 ? 7 : -7), { alert: true, tag: 'm', name: THUG, hp: 70 });
          a.speedBase = 3.2;
          thugs.push(a);
        }
        await g.killAll({ ar: 'تخلّص من بلطجية كرين', en: "Take out Crane's thugs" }, () => thugs, kfail);
        await g.say([ln(KEEPER, 'حسناً حسناً! خذ المال… لا تؤذني!', "Okay okay! Take the money… don't hurt me!")], at({ x: keeper.x, y: 0, z: keeper.z }));
      }
      collected++;
      g.money += 150;
      g.notice({ ar: '+$150 إتاوة', en: '+$150 collected' }, 'money');
      g.disposeActor(keeper);
    }
    await g.goTo({ ar: 'عُد إلى مطعم فينتشنزو لتسليم المال', en: "Bring the money back to Vincenzo's" }, sd, { r: 6 });
    const don = stat(g, g.makeActor('don', sd.x + 2.5, sd.z - 1.6 * f, f > 0 ? 0 : Math.PI));
    don.heading = face(don, g.player);
    await g.say([
      ln(DON, 'جيد. رأيت كيف يتجرأون؟ كرين يشتري ولاء الشوارع.', 'Good. You see how bold they are? Crane is buying the streets.'),
      ln(DON, 'مخزنه في الميناء مليء بالخمر المهرّب. أحرق كل صندوق واجعله يشعر بالألم.', "His dockside warehouse is packed with smuggled liquor. Burn every crate and make him feel it."),
      ln(DARIO, 'سأتولى الأمر.', 'Consider it done.'),
    ], at({ x: don.x, y: 0, z: don.z }));
  },
};

/* ----------------------------------------------------------- Chapter 3 */
const m3: MissionDef = {
  id: 'm3', chapter: 3, title: { ar: 'حمولة الميناء', en: 'Dockside Cargo' }, time: 22.4, arms: ['bat', 'revolver'],
  startAt: (g) => g.world.spots.restaurantDoor,
  async run(g) {
    const w = g.world;
    const yard = w.spots.craneYard;
    const sd = w.spots.restaurantDoor;
    const f = w.landmarks.restaurant.face === 'S' ? 1 : -1;
    g.notice({ ar: 'حصلت على مسدس!', en: 'You received a revolver!' }, 'good');
    g.spawnVehicle('coupe', sd.x + 9, sd.z + 8 * f, f > 0 ? Math.PI / 2 : -Math.PI / 2, { ai: 'parked', tag: 'm', color: 0x4a1f1f });
    await g.goTo({ ar: 'توجّه إلى مخزن كرين في الميناء', en: "Head to Crane's warehouse at the docks" }, yard, { r: 85 });
    // spawn defenders & dressing
    const guards = g.spawnGang(9, yard, 13, { weapons: ['revolver', 'revolver', 'smg', 'shotgun'], tag: 'm' });
    for (const s of w.explosiveSpots) if (Math.hypot(s.x - yard.x, s.z - yard.z) < 45) g.addProp('barrel', s.x, s.z, 'm');
    const crates = [0, 1, 2].map((i) => g.addProp('crate', w.spots['contraband' + i].x, w.spots['contraband' + i].z, 'contra'));
    g.dropPickup('weapon', yard.x - 14, yard.z - 12, 0, 'smg');
    g.dropPickup('health', yard.x + 12, yard.z - 14, 30);
    g.dropPickup('ammo', yard.x, yard.z - 16, 1);
    g.notice({ ar: 'فجّر البراميل الحمراء لتقتل الحراس!', en: 'Shoot the red barrels to blast the guards!' });
    let wave2 = false;
    const enemies = () => g.missionActors.filter((a) => a.faction === 'gang');
    g.setObjective({ ar: 'نظّف الساحة ودمّر 3 صناديق مهرّبة', en: 'Clear the yard and destroy 3 smuggled crates' }, null);
    await g.waitFor(() => {
      const alive = enemies().filter((a) => !a.dead);
      const cr = crates.filter((c) => !c.dead);
      const tgt: { x: number; z: number } | null = alive.length > 0 && cr.length === 0 ? alive[0] : cr[0] ?? alive[0] ?? null;
      if (tgt) g.marker = { x: tgt.x, z: tgt.z, color: cr.length ? '#ffd060' : '#ff4a3a' };
      if (!wave2 && cr.length <= 1) {
        wave2 = true;
        g.notice({ ar: 'تعزيزات العصابة قادمة!', en: 'Gang reinforcements incoming!' }, 'bad');
        const sp = g.roadSpawn(90, 130, { x: yard.x, z: yard.z });
        const car = g.spawnVehicle('sedan', sp.x, sp.z, sp.heading, { ai: 'chase', faction: 'gang', driver: 'gang', gunner: true, tag: 'm', color: 0x2a2f26 });
        car.removeOnFar = false;
        for (let i = 0; i < 2; i++) { const a = g.spawnEnemy('gang', sp.x, sp.z, { weapon: i ? 'smg' : 'revolver', tag: 'm' }); g.seat(a, car, i + 1); }
      }
      return cr.length === 0 && alive.length === 0;
    });
    g.marker = null;
    g.setWanted(2);
    g.notice({ ar: 'الشرطة سمعت الانفجارات!', en: 'The cops heard the explosions!' }, 'bad');
    await g.escapeWanted({ ar: 'اهرب من الشرطة', en: 'Lose the police' });
    void guards;
  },
};

/* ----------------------------------------------------------- Chapter 4 */
const m4: MissionDef = {
  id: 'm4', chapter: 4, title: { ar: 'الخزنة', en: 'The Vault' }, time: 1.2, rain: 0.75, arms: ['bat', 'revolver'],
  startAt: (g) => { const b = g.world.spots.bankDoor; return { x: b.x + 9, z: b.z - 7 }; },
  async run(g) {
    const w = g.world;
    const door = w.spots.bankDoor;
    const gino = stat(g, g.makeActor('gino', door.x + 12, door.z + 1, 0));
    gino.heading = face(gino, g.player);
    const getaway = g.spawnVehicle('coupe', door.x + 14, 10.4, Math.PI / 2, { ai: 'parked', tag: 'm', color: 0x1c1c1e });
    getaway.removeOnFar = false;
    await g.sleep(1.2);
    await g.say([
      ln(GINO, 'تحت المطر ورجال الشرطة نيام. البنك لن يكون أسهل من هذه الليلة.', 'Rain, and the cops are asleep. The bank will never be easier than tonight.'),
      ln(DARIO, 'هذا ليس في خطة الدون يا جينو.', "This isn't in the Don's plan, Gino."),
      ln(GINO, 'الدون يحتاج المال لحربه مع كرين. ادخل، افتح الخزنة، وأنا أنتظر بالسيارة.', "The Don needs money for his war with Crane. Go in, open the vault — I'll wait with the car."),
    ], at({ x: gino.x, y: 0, z: gino.z }));
    await g.goTo({ ar: 'اذهب إلى باب البنك', en: 'Go to the bank entrance' }, door, { r: 4, vehicle: 'foot' });
    await g.hold({ ar: 'اكسر قفل الخزنة', en: 'Crack the vault' }, { ar: 'اضغط مطولاً E لفتح الخزنة', en: 'Hold E to crack the vault' }, door, 4.5);
    g.money += 2500;
    g.notice({ ar: '+$2500 من الخزنة!', en: '+$2500 from the vault!' }, 'money');
    g.setWanted(3);
    g.notice({ ar: 'انطلق جهاز الإنذار!', en: 'The alarm is ringing!' }, 'bad');
    await g.enterVehicle({ ar: 'اركب سيارة الهروب', en: 'Get in the getaway car' }, getaway, carLost(getaway));
    const hide = w.spots.garageDoor;
    await g.goTo({ ar: 'اهرب من الشرطة إلى مخبأ ورشة جينو', en: "Shake the police and reach Gino's garage hideout" }, hide, { r: 12, vehicle: getaway, fail: carLost(getaway) });
    g.setWanted(0);
    const g2 = stat(g, g.makeActor('gino', hide.x + 3, hide.z - 1.5, 0));
    g2.heading = face(g2, g.player);
    gino.static = true;
    g.disposeActor(gino);
    await g.say([
      ln(GINO, 'ها! خمسة وعشرون ألفاً… سنشرب نخب هذا غداً يا صديقي.', "Ha! Twenty-five grand… tomorrow we drink to this, my friend."),
      ln(DARIO, 'لا تصدّق حظك كثيراً. ذئاب كرين لن ينسوا حرق المخزن.', "Don't trust your luck too much. Crane's wolves won't forget the warehouse."),
      ln(GINO, 'إنهم لا يعرفون حتى أين نختبئ…', "They don't even know where we hide…"),
    ], at({ x: g2.x, y: 0, z: g2.z }));
  },
};

/* ----------------------------------------------------------- Chapter 5 */
const m5: MissionDef = {
  id: 'm5', chapter: 5, title: { ar: 'الرصيف الأول', en: 'Pier One' }, time: 3.6, rain: 0.2, arms: ['bat', 'revolver', 'shotgun'],
  startAt: (g) => g.world.spots.garageDoor,
  async run(g) {
    const w = g.world;
    const gd = w.spots.garageDoor;
    const pier = w.spots.pier1;
    g.spawnVehicle('sedan', gd.x + 8, gd.z - 3, Math.PI, { ai: 'parked', tag: 'm', color: 0x1c1c1e });
    g.spawnVehicle('coupe', gd.x - 8, gd.z - 3, Math.PI, { ai: 'parked', tag: 'm', color: 0x4a1f1f });
    await g.sleep(1.0);
    await g.say([
      ln(DON, 'داريو؟ رجال كرين اختطفوا جينو من الورشة قبل ساعة…', "Dario? Crane's men took Gino from the garage an hour ago…"),
      ln(DON, 'يحتجزونه عند الرصيف الأول. لا أحد في العائلة سيذهب… إلا أنت.', 'They hold him at Pier One. No one in the family will go… except you.'),
      ln(DARIO, 'سأعيده حياً. وسأعيد لكرين الرصاصة.', "I'll bring him back alive. And I'll return Crane's courtesy in lead."),
    ], () => ({ x: g.player.x, y: g.player.y, z: g.player.z }));
    await g.goTo({ ar: 'اذهب إلى الرصيف الأول في الميناء', en: 'Head to Pier One at the harbor' }, { x: pier.x, z: 330 }, { r: 90 });
    const gino = stat(g, g.makeActor('gino', pier.x, 410, Math.PI));
    gino.name = GINO;
    const men = [
      ...g.spawnGang(6, { x: pier.x, z: 372 }, 14, { weapons: ['revolver', 'smg', 'shotgun'], tag: 'm' }),
      ...g.spawnGang(3, { x: pier.x, z: 345 }, 10, { weapons: ['revolver'], tag: 'm' }),
    ];
    g.dropPickup('weapon', pier.x + 6, 336, 0, 'smg');
    g.dropPickup('health', pier.x - 8, 340, 30);
    for (const s of w.explosiveSpots) if (Math.hypot(s.x - pier.x, s.z - 375) < 40) g.addProp('barrel', s.x, s.z, 'm');
    await g.killAll({ ar: 'حرّر جينو: اقضِ على الخاطفين', en: 'Free Gino: eliminate the kidnappers' }, () => men, () => (gino.dead ? { ar: 'مات جينو', en: 'Gino died' } : null));
    await g.goTo({ ar: 'تحدّث مع جينو', en: 'Talk to Gino' }, { x: gino.x, z: gino.z }, { r: 4, vehicle: 'foot' });
    gino.heading = face(gino, g.player);
    await g.say([
      ln(GINO, 'كنت أعلم أنك ستأتي… ضربوني لكنني لم أتكلم.', 'I knew you would come… They beat me, but I never talked.'),
      ln(GINO, 'كرين سيهرب فجراً بيخته من الرصيف الثاني ومعه دفتر حسابات العائلة.', "Crane flees at dawn on his yacht from Pier Two — with the family's ledger."),
      ln(DARIO, 'إذن لن يرى الشمس تشرق.', "Then he won't see the sun rise."),
    ], at({ x: gino.x, y: 0, z: gino.z }));
  },
};

/* ----------------------------------------------------------- Chapter 6 */
const m6: MissionDef = {
  id: 'm6', chapter: 6, title: { ar: 'الرصيف الأخير', en: 'The Last Pier' }, time: 5.2, arms: ['bat', 'revolver', 'shotgun', 'smg'],
  startAt: (g) => ({ x: g.world.spots.pier1.x, z: 338 }),
  async run(g) {
    const w = g.world;
    const pier = w.spots.bossPier;
    g.player.hp = g.player.maxHp;
    g.dropPickup('health', pier.x - 6, 342, 40);
    g.dropPickup('ammo', pier.x + 4, 340, 1);
    await g.goTo({ ar: 'اذهب إلى الرصيف الثاني قبل أن يهرب كرين', en: 'Get to Pier Two before Crane escapes' }, { x: pier.x, z: 336 }, { r: 30 });
    const boss = g.spawnEnemy('boss', pier.x, 398, { weapon: 'shotgun', hp: 450, skill: 0.85, tag: 'm', name: CRANE, boss: true, alert: false });
    boss.dmgScale = 1.1;
    boss.static = true;
    g.bossRef = boss;
    boss.heading = Math.PI;
    const crew = [...g.spawnGang(6, { x: pier.x, z: 378 }, 10, { weapons: ['smg', 'revolver', 'shotgun'], tag: 'm' })];
    for (const s of w.explosiveSpots) if (Math.hypot(s.x - pier.x, s.z - 375) < 40) g.addProp('barrel', s.x, s.z, 'm');
    await g.goTo({ ar: 'اقترب من اليخت', en: 'Approach the yacht' }, { x: pier.x, z: 352 }, { r: 12, vehicle: 'foot' });
    await g.say([
      ln(CRANE, 'داريو فيرانتي… سائق تاكسي صار كلب رافيلّو.', 'Dario Ferrante… a cab driver turned Ravello’s lapdog.'),
      ln(DARIO, 'أعطني الدفتر يا كرين، وإلا غادرت هذا الرصيف في كيس.', 'Hand over the ledger, Crane, or you leave this pier in a bag.'),
      ln(CRANE, 'هذا الميناء لي! أشبعوه رصاصاً يا ذئاب!', 'This harbor is MINE! Fill him with lead, wolves!'),
    ], at({ x: boss.x, y: 0, z: boss.z }));
    boss.static = false;
    boss.alert = true;
    for (const a of crew) a.alert = true;
    let wave2 = false, wave3 = false;
    g.setObjective({ ar: 'اقضِ على سايلاس كرين', en: 'Take down Silas Crane' }, null);
    await g.waitFor(() => {
      const alive = g.missionActors.filter((a) => a.faction === 'gang' && !a.dead);
      g.marker = boss.dead ? null : { x: boss.x, z: boss.z, color: '#ff3020' };
      if (!wave2 && boss.hp < boss.maxHp * 0.65) {
        wave2 = true;
        g.notice({ ar: 'رجال كرين يصلون من اليخت!', en: "Crane's men pour off the yacht!" }, 'bad');
        g.spawnGang(4, { x: pier.x + 22, z: 398 }, 4, { weapons: ['smg', 'shotgun'], tag: 'm', alert: true });
      }
      if (!wave3 && boss.hp < boss.maxHp * 0.3) {
        wave3 = true;
        g.notice({ ar: 'سيارة تعزيزات!', en: 'A reinforcement car!' }, 'bad');
        const sp = g.roadSpawn(90, 130, { x: pier.x, z: 330 });
        const car = g.spawnVehicle('sedan', sp.x, sp.z, sp.heading, { ai: 'chase', faction: 'gang', driver: 'gang', gunner: true, tag: 'm', color: 0x2a2f26 });
        car.removeOnFar = false;
        for (let i = 0; i < 2; i++) { const a = g.spawnEnemy('gang', sp.x, sp.z, { weapon: 'smg', tag: 'm' }); g.seat(a, car, i + 1); }
        g.dropPickup('health', pier.x - 4, 372, 40);
        g.dropPickup('ammo', pier.x + 5, 372, 1);
      }
      void alive;
      return boss.dead;
    });
    g.marker = null;
    g.slow = 0.35;
    await g.sleep(0.9);
    g.slow = 1;
    g.bossRef = null;
    g.setWanted(0);
    const limo = g.spawnVehicle('limo', pier.x, 332, Math.PI, { ai: 'none', tag: 'm', color: 0x0b0b0c });
    limo.removeOnFar = false;
    const don = stat(g, g.makeActor('don', pier.x + 3, 338, Math.PI));
    don.heading = face(don, g.player);
    await g.goTo({ ar: 'عُد إلى الدون', en: 'Return to the Don' }, { x: don.x, z: don.z }, { r: 5, vehicle: 'foot' });
    don.heading = face(don, g.player);
    await g.say([
      ln(DON, 'انتهى الأمر. الميناء لنا… وكل ذلك بفضلك يا داريو.', 'It is done. The harbor is ours… all thanks to you, Dario.'),
      ln(DARIO, 'لم أطلب شيئاً سوى أن يبقى جينو حياً.', 'I asked for nothing except that Gino stay alive.'),
      ln(DON, 'ستحصل على أكثر من ذلك. من اليوم أنت رجل من العائلة.', 'You will get more than that. From today, you are a made man of the family.'),
      ln(DON, 'رجل واحد، عائلة واحدة، قدر واحد. ميناء الحديد ينتظرك.', 'One man, one family, one fate. Iron Harbor awaits you.'),
    ], at({ x: don.x, y: 0, z: don.z }));
  },
};

export const MISSIONS: MissionDef[] = [m1, m2, m3, m4, m5, m6];
