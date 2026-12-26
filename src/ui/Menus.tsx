import { useState } from 'react';
import { useHud, setHud, saveSetting } from '../game/store';
import { useT } from '../game/i18n';
import { getGame } from '../game/instance';
import { audio } from '../game/audio';

function Title({ big = true }: { big?: boolean }) {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  return (
    <div className="text-center">
      <div className="flex items-center justify-center gap-3 text-[#8a6f32]">
        <span className="h-px w-16 bg-gradient-to-r from-transparent to-[#8a6f32]" />
        <span className="text-xs tracking-[.5em]">1932</span>
        <span className="h-px w-16 bg-gradient-to-l from-transparent to-[#8a6f32]" />
      </div>
      <h1 className={`gold-text font-black leading-none ${ar ? 'font-ar text-[5.5rem]' : 'font-title text-[5.2rem] tracking-[.12em]'} ${big ? '' : '!text-5xl'}`} style={{ filter: 'drop-shadow(0 6px 24px rgba(0,0,0,.9))' }}>
        {t('title')}
      </h1>
      <div className={`mt-1 text-2xl text-[#efe6d0] ${ar ? 'font-ar tracking-wide' : 'font-title tracking-[.55em]'}`}>{t('subtitle')}</div>
      <div className={`mt-3 text-sm text-[#9d916f] ${ar ? 'font-ar' : 'font-hud'}`}>{t('tagline')}</div>
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <div className="py-2">
      <div className="flex justify-between text-sm text-[#efe6d0] mb-1.5">
        <span>{label}</span>
        <span className="text-[#d4af5a]">{fmt ? fmt(value) : value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const set = (k: string, key: keyof typeof h, v: string | number | boolean) => {
    setHud({ [key]: v } as never);
    saveSetting(k, String(typeof v === 'boolean' ? (v ? 1 : 0) : v));
  };
  return (
    <div className="deco-panel w-[min(560px,92vw)] p-7 anim-fadeup" dir={ar ? 'rtl' : 'ltr'}>
      <h2 className={`text-3xl gold-text text-center mb-4 ${ar ? 'font-ar' : 'font-title tracking-widest'}`}>{t('settings')}</h2>
      <div className={ar ? 'font-ar' : 'font-hud'}>
        <div className="flex items-center justify-between py-2">
          <span>{t('language')}</span>
          <div className="flex gap-2" dir="ltr">
            {(['ar', 'en'] as const).map((l) => (
              <button key={l} className={`px-4 py-1 border ${h.lang === l ? 'border-[#d4af5a] bg-[#3a2a10] text-[#fff3cf]' : 'border-[#4a3a1a] text-[#9d916f]'}`} onClick={() => set('ih_lang', 'lang', l)}>
                {l === 'ar' ? 'العربية' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between py-2">
          <span>{t('quality')}</span>
          <div className="flex gap-2" dir="ltr">
            {(['low', 'medium', 'high'] as const).map((q) => (
              <button
                key={q}
                className={`px-3 py-1 border ${h.quality === q ? 'border-[#d4af5a] bg-[#3a2a10] text-[#fff3cf]' : 'border-[#4a3a1a] text-[#9d916f]'}`}
                onClick={() => {
                  set('ih_quality', 'quality', q);
                  getGame()?.applyQuality();
                }}
              >
                {t(q)}
              </button>
            ))}
          </div>
        </div>
        <Slider label={t('volume')} value={h.volume} min={0} max={1} step={0.05} onChange={(v) => { set('ih_vol', 'volume', v); audio.setVolumes(v, h.music); }} fmt={(v) => Math.round(v * 100) + '%'} />
        <Slider label={t('music')} value={h.music} min={0} max={1} step={0.05} onChange={(v) => { set('ih_music', 'music', v); audio.setVolumes(h.volume, v); }} fmt={(v) => Math.round(v * 100) + '%'} />
        <Slider label={t('sens')} value={h.sens} min={0.3} max={2.5} step={0.05} onChange={(v) => set('ih_sens', 'sens', v)} fmt={(v) => v.toFixed(2)} />
        <Slider label={t('fov')} value={h.fov} min={50} max={95} step={1} onChange={(v) => set('ih_fov', 'fov', v)} />
        <div className="flex items-center justify-between py-2">
          <span>{t('showFps')}</span>
          <button className={`px-4 py-1 border ${h.showFps ? 'border-[#d4af5a] bg-[#3a2a10] text-[#fff3cf]' : 'border-[#4a3a1a] text-[#9d916f]'}`} onClick={() => set('ih_fps', 'showFps', !h.showFps)}>
            {h.showFps ? t('on') : t('off')}
          </button>
        </div>
      </div>
      <button className="deco-btn small mt-4" onClick={onClose}>{t('back')}</button>
    </div>
  );
}

export function ControlsPanel({ onClose }: { onClose: () => void }) {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const rows: [string[], string, string][] = [
    [['W', 'A', 'S', 'D'], 'الحركة / قيادة السيارة', 'Move / drive'],
    [['Shift'], 'ركض', 'Sprint'],
    [['Mouse'], 'النظر والتصويب', 'Look / aim'],
    [['LMB'], 'إطلاق النار / ضرب', 'Fire / attack'],
    [['RMB'], 'تصويب دقيق', 'Aim down sights'],
    [['R'], 'إعادة التعبئة (سيارة: الراديو)', 'Reload (in car: radio)'],
    [['1', '–', '5'], 'تبديل السلاح (أو العجلة)', 'Switch weapon (or wheel)'],
    [['F'], 'ركوب / نزول من السيارة', 'Enter / exit vehicle'],
    [['E'], 'تفاعل (اضغط مطولاً)', 'Interact (hold)'],
    [['Space'], 'فرامل اليد / متابعة الحوار', 'Handbrake / continue dialog'],
    [['H'], 'الزمور', 'Horn'],
    [['L'], 'أضواء السيارة', 'Headlights'],
    [['C'], 'النظر للخلف أثناء القيادة', 'Look back while driving'],
    [['M'], 'الخريطة الكاملة', 'Full map'],
    [['T'], 'تقديم الوقت (التجوّل الحر)', 'Skip time (Free Ride)'],
    [['Esc'], 'إيقاف مؤقت', 'Pause'],
  ];
  return (
    <div className="deco-panel w-[min(640px,94vw)] max-h-[88vh] overflow-auto p-7 anim-fadeup" dir={ar ? 'rtl' : 'ltr'}>
      <h2 className={`text-3xl gold-text text-center mb-4 ${ar ? 'font-ar' : 'font-title tracking-widest'}`}>{t('controls')}</h2>
      <div className={`grid grid-cols-1 gap-1.5 ${ar ? 'font-ar' : 'font-hud'}`}>
        {rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between border-b border-[#2a2214] py-1.5">
            <span className="text-[#efe6d0]">{ar ? r[1] : r[2]}</span>
            <span className="flex gap-1" dir="ltr">{r[0].map((k, j) => <kbd key={j}>{k}</kbd>)}</span>
          </div>
        ))}
      </div>
      <button className="deco-btn small mt-5" onClick={onClose}>{t('back')}</button>
    </div>
  );
}

function AboutPanel({ onClose }: { onClose: () => void }) {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  return (
    <div className="deco-panel w-[min(620px,94vw)] p-7 anim-fadeup text-center" dir={ar ? 'rtl' : 'ltr'}>
      <h2 className={`text-3xl gold-text mb-4 ${ar ? 'font-ar' : 'font-title tracking-widest'}`}>{t('credits')}</h2>
      <div className={`space-y-3 text-[#efe6d0] leading-relaxed ${ar ? 'font-ar' : 'font-hud'}`}>
        <p>{t('about1')}</p>
        <p className="text-[#d4af5a]">{t('about2')}</p>
        <p className="text-[#9d916f]">{t('about3')}</p>
      </div>
      <button className="deco-btn small mt-5" onClick={onClose}>{t('back')}</button>
    </div>
  );
}

export function MainMenu() {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const [panel, setPanel] = useState<'none' | 'settings' | 'controls' | 'about'>('none');
  const g = getGame();
  const click = (fn: () => void) => () => {
    audio.init();
    audio.click();
    fn();
  };
  const save = (() => {
    try {
      return JSON.parse(localStorage.getItem('ih_save') || 'null') as { m: number; money: number } | null;
    } catch {
      return null;
    }
  })();
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,.25) 0%, rgba(0,0,0,.78) 100%)' }}>
      <div className="absolute inset-0 scan" />
      <button className="absolute top-5 right-6 deco-btn small !w-auto" onClick={click(() => { const l = h.lang === 'ar' ? 'en' : 'ar'; setHud({ lang: l }); saveSetting('ih_lang', l); })}>
        {h.lang === 'ar' ? 'English' : 'العربية'}
      </button>
      {panel === 'none' ? (
        <div className="flex flex-col items-center gap-8 relative z-10" dir={ar ? 'rtl' : 'ltr'}>
          <Title />
          <div className={`w-[min(360px,86vw)] flex flex-col gap-2.5 ${ar ? 'font-ar' : 'font-hud'}`}>
            <button className="deco-btn" onClick={click(() => g?.startStory(0, true))}>{t('newGame')}</button>
            {save && save.m > 0 && save.m < 6 && (
              <button className="deco-btn" onClick={click(() => g?.startStory(save.m, true))}>{t('continue')} • {t('chapter')} {save.m + 1}</button>
            )}
            <button className="deco-btn" onClick={click(() => g?.startFree())}>{t('freeRide')}</button>
            <button className="deco-btn" onClick={click(() => setPanel('settings'))}>{t('settings')}</button>
            <button className="deco-btn" onClick={click(() => setPanel('controls'))}>{t('controls')}</button>
            <button className="deco-btn" onClick={click(() => setPanel('about'))}>{t('credits')}</button>
          </div>
        </div>
      ) : (
        <div className="relative z-10">
          {panel === 'settings' && <SettingsPanel onClose={() => setPanel('none')} />}
          {panel === 'controls' && <ControlsPanel onClose={() => setPanel('none')} />}
          {panel === 'about' && <AboutPanel onClose={() => setPanel('none')} />}
        </div>
      )}
      <div className="absolute bottom-4 text-[11px] text-[#6a5d3c] font-hud tracking-widest">WASD • MOUSE • F • E • M</div>
    </div>
  );
}

export function Loading() {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#080605]">
      <div className="absolute inset-0 scan" />
      <Title />
      <div className="mt-14 w-[min(420px,80vw)]">
        <div className="h-2 border border-[#8a6f32] p-[2px] bg-black">
          <div className="h-full bg-gradient-to-r from-[#8a5a12] to-[#e6b34a] transition-all" style={{ width: `${Math.round(h.loadingPct * 100)}%` }} />
        </div>
        <div className={`mt-3 text-center text-sm text-[#9d916f] tracking-widest ${ar ? 'font-ar' : 'font-hud'}`}>
          {t('loading')} {Math.round(h.loadingPct * 100)}%
        </div>
      </div>
    </div>
  );
}

export function PauseMenu() {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const [panel, setPanel] = useState<'none' | 'settings' | 'controls'>('none');
  const g = getGame();
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 backdrop-blur-sm" dir={ar ? 'rtl' : 'ltr'}>
      {panel === 'none' ? (
        <div className="flex flex-col items-center gap-6">
          <h2 className={`text-6xl gold-text font-black ${ar ? 'font-ar' : 'font-title tracking-[.3em]'}`}>{t('paused')}</h2>
          <div className={`w-[min(340px,86vw)] flex flex-col gap-2.5 ${ar ? 'font-ar' : 'font-hud'}`}>
            <button className="deco-btn" onClick={() => g?.resume()}>{t('resume')}</button>
            {h.missionTitle && <button className="deco-btn" onClick={() => g?.retry()}>{t('restartMission')}</button>}
            <button className="deco-btn" onClick={() => setPanel('settings')}>{t('settings')}</button>
            <button className="deco-btn" onClick={() => setPanel('controls')}>{t('controls')}</button>
            <button className="deco-btn" onClick={() => g?.toMenu()}>{t('toMenu')}</button>
          </div>
        </div>
      ) : panel === 'settings' ? (
        <SettingsPanel onClose={() => setPanel('none')} />
      ) : (
        <ControlsPanel onClose={() => setPanel('none')} />
      )}
    </div>
  );
}

export function DeadScreen() {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const g = getGame();
  const mission = !!h.missionTitle;
  const reasons: Record<string, [string, string]> = { bullet: ['أصابتك رصاصة', 'You were shot down'], boom: ['قضى عليك انفجار', 'Blown up'], crash: ['حادث سيارة قاتل', 'Fatal crash'], melee: ['ضُربت حتى سقطت', 'Beaten to death'] };
  const rs = reasons[h.deathReason];
  const reason = rs ? rs[ar ? 0 : 1] : h.deathReason;
  const failed = !rs && !!h.deathReason;
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-gradient-to-b from-[#1a0505]/80 to-black/95" dir={ar ? 'rtl' : 'ltr'}>
      <div className="absolute inset-0 scan" />
      <h2 className={`relative text-[6rem] leading-none font-black text-[#c8301f] ${ar ? 'font-ar' : 'font-title tracking-[.2em]'}`} style={{ textShadow: '0 0 50px rgba(200,48,31,.5)' }}>
        {failed ? t('missionFailed') : mission ? t('busted') : t('wasted')}
      </h2>
      <div className={`relative mt-3 text-xl text-[#bfb38f] ${ar ? 'font-ar' : 'font-hud'}`}>{reason}</div>
      <div className={`relative mt-10 w-[min(340px,86vw)] flex flex-col gap-2.5 ${ar ? 'font-ar' : 'font-hud'}`}>
        <button className="deco-btn" onClick={() => g?.retry()}>{mission ? t('retry') : t('respawn')}</button>
        <button className="deco-btn" onClick={() => g?.toMenu()}>{t('toMenu')}</button>
      </div>
    </div>
  );
}

export function EndScreen() {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const g = getGame();
  return (
    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 text-center px-6" dir={ar ? 'rtl' : 'ltr'}>
      <div className="absolute inset-0 scan" />
      <div className="relative max-w-[760px]">
        <Title big={false} />
        <h2 className={`mt-8 text-4xl gold-text font-black ${ar ? 'font-ar' : 'font-title tracking-[.2em]'}`}>{t('endTitle')}</h2>
        <p className={`mt-4 text-lg leading-relaxed text-[#efe6d0] ${ar ? 'font-ar' : 'font-title'}`}>{t('endText')}</p>
        <div className={`mt-8 mx-auto w-[min(340px,86vw)] flex flex-col gap-2.5 ${ar ? 'font-ar' : 'font-hud'}`}>
          <button className="deco-btn" onClick={() => g?.continueAfterEnd()}>{t('endBtn')}</button>
          <button className="deco-btn" onClick={() => g?.toMenu()}>{t('toMenu')}</button>
        </div>
      </div>
    </div>
  );
}
