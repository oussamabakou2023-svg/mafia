import { useEffect, useRef } from 'react';
import { useHud } from '../game/store';
import { useT } from '../game/i18n';
import { getGame } from '../game/instance';

const WEAPONS = ['fists', 'bat', 'revolver', 'shotgun', 'smg'];

function Stars({ n, searching }: { n: number; searching: boolean }) {
  return (
    <div className="flex gap-1" dir="ltr">
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} viewBox="0 0 24 24" className={`w-6 h-6 ${i < n ? (searching ? 'anim-blink' : '') : ''}`}>
          <path
            d="M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7L12 17.3 5.8 21.1l1.6-7L2 9.3l7.1-.7z"
            fill={i < n ? '#4d8bff' : 'rgba(255,255,255,.08)'}
            stroke={i < n ? '#bcd4ff' : 'rgba(212,175,90,.35)'}
            strokeWidth="1.2"
            style={i < n ? { filter: 'drop-shadow(0 0 5px #3d7bff)' } : undefined}
          />
        </svg>
      ))}
    </div>
  );
}

function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = getGame();
    if (g && ref.current) g.minimap = ref.current;
    return () => {
      if (g) g.minimap = null;
    };
  }, []);
  return (
    <div className="relative w-[190px] h-[190px]">
      <div className="absolute -inset-1 rounded-full border-2 border-[#8a6f32] shadow-[0_0_20px_rgba(0,0,0,.8)]" />
      <canvas ref={ref} width={190} height={190} className="rounded-full w-full h-full" style={{ boxShadow: 'inset 0 0 30px #000' }} />
      <div className="absolute inset-0 rounded-full pointer-events-none" style={{ boxShadow: 'inset 0 0 22px 6px rgba(0,0,0,.65)' }} />
      <div className="absolute left-1/2 top-1 -translate-x-1/2 text-[10px] font-hud text-[#d4af5a]">N</div>
    </div>
  );
}

function BigMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const hud = useHud();
  const t = useT(hud.lang);
  useEffect(() => {
    const g = getGame();
    if (g && ref.current) g.bigmap = ref.current;
    return () => {
      if (g) g.bigmap = null;
    };
  }, []);
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 anim-fadeup">
      <div className="deco-panel p-3 relative" dir="ltr">
        <canvas ref={ref} width={560} height={690} style={{ width: 'min(560px, 70vh * 0.81)', height: 'min(690px, 70vh)' }} />
        <button
          className="deco-btn small mt-2"
          onClick={() => {
            const g = getGame();
            import('../game/store').then((s) => s.setHud({ mapOpen: false }));
            void g?.canvas.requestPointerLock?.();
          }}
        >
          {t('back')} (M)
        </button>
      </div>
    </div>
  );
}

export default function Hud() {
  const h = useHud();
  const t = useT(h.lang);
  const ar = h.lang === 'ar';
  const owned = h.owned.split(',');
  const firearm = h.weapon !== 'fists' && h.weapon !== 'bat';
  const hpPct = (h.health / h.maxHealth) * 100;
  const low = hpPct < 30;
  const timerTxt = h.timer >= 0 ? `${Math.floor(h.timer / 60)}:${String(Math.floor(h.timer % 60)).padStart(2, '0')}` : '';

  return (
    <div className="absolute inset-0 pointer-events-none select-none font-hud" dir={ar ? 'rtl' : 'ltr'}>
      {/* letterbox bars */}
      <div className="absolute left-0 right-0 top-0 bg-black transition-all duration-700 z-20" style={{ height: h.cinematic ? '11vh' : 0 }} />
      <div className="absolute left-0 right-0 bottom-0 bg-black transition-all duration-700 z-20" style={{ height: h.cinematic ? '11vh' : 0 }} />

      {!h.cinematic && (
        <>
          {/* objective */}
          <div className={`absolute top-5 ${ar ? 'right-5' : 'left-5'} max-w-[380px] deco-panel px-4 py-3 anim-fadeup`}>
            {h.missionTitle && <div className="text-[11px] tracking-[.25em] text-[#d4af5a] uppercase">{t('mission')} • {h.missionTitle}</div>}
            {h.freeRide && <div className="text-[11px] tracking-[.25em] text-[#d4af5a] uppercase">{t('freeRide')}</div>}
            <div className={`mt-1 text-[15px] leading-snug text-[#efe6d0] ${ar ? 'font-ar' : ''}`}>{h.objective}</div>
          </div>

          {/* top right: clock/money/wanted */}
          <div className={`absolute top-5 ${ar ? 'left-5' : 'right-5'} flex flex-col items-end gap-2`} dir="ltr">
            <div className="deco-panel px-4 py-2 flex items-center gap-4">
              <span className="text-[#d4af5a] text-sm">{h.clock}</span>
              {h.raining && <span title="rain">🌧</span>}
              <span className="text-2xl text-[#7bd88f] font-semibold tracking-wider">${h.money.toLocaleString('en-US')}</span>
            </div>
            {h.wanted > 0 && (
              <div className="deco-panel px-3 py-2 flex flex-col items-end gap-1">
                <Stars n={h.wanted} searching={h.searching} />
                {h.searching && <div className={`text-[11px] text-[#9fc3ff] anim-blink ${ar ? 'font-ar' : ''}`}>{t('searching')}</div>}
              </div>
            )}
            {h.showFps && <div className="text-xs text-[#d4af5a]">{h.fps} FPS</div>}
          </div>

          {/* timer & boss */}
          {timerTxt && <div className="absolute top-5 left-1/2 -translate-x-1/2 deco-panel px-5 py-1 text-3xl text-[#ffd060]">{timerTxt}</div>}
          {h.bossHp >= 0 && (
            <div className="absolute top-6 left-1/2 -translate-x-1/2 w-[min(520px,60vw)] anim-fadeup" dir="ltr">
              <div className={`text-center text-sm tracking-[.3em] text-[#ff7a6a] mb-1 ${ar ? 'font-ar' : ''}`}>{h.bossName}</div>
              <div className="h-3 border border-[#8a6f32] bg-black/70 p-[2px]">
                <div className="h-full bg-gradient-to-r from-[#7a0f0f] to-[#ff3a2a] transition-all" style={{ width: `${h.bossHp * 100}%` }} />
              </div>
            </div>
          )}

          {/* minimap + health */}
          <div className="absolute bottom-6 left-6 flex flex-col gap-3" dir="ltr">
            <Minimap />
            <div className="deco-panel px-3 py-2 w-[190px]">
              <div className="flex justify-between text-[11px] tracking-[.2em] text-[#d4af5a]">
                <span>{t('health')}</span>
                <span className={low ? 'text-[#ff5a4a] anim-blink' : ''}>{h.health}</span>
              </div>
              <div className="h-2.5 mt-1 bg-black/70 border border-[#3a2e18]">
                <div className="h-full transition-all" style={{ width: `${hpPct}%`, background: low ? 'linear-gradient(90deg,#7a0f0f,#e83a2a)' : 'linear-gradient(90deg,#8a5a12,#e6b34a)' }} />
              </div>
            </div>
          </div>

          {/* weapon / vehicle */}
          <div className="absolute bottom-6 right-6 flex flex-col items-end gap-2" dir="ltr">
            {h.inVehicle ? (
              <div className="deco-panel px-5 py-3 w-[230px]">
                <div className="flex items-end justify-between">
                  <span className="text-5xl font-semibold text-[#efe6d0] leading-none">{h.speed}</span>
                  <span className="text-xs tracking-[.3em] text-[#d4af5a] mb-1">{t('kmh')}</span>
                </div>
                <div className="mt-2 text-[10px] tracking-[.25em] text-[#d4af5a]">{t('carHp')}</div>
                <div className="h-2 bg-black/70 border border-[#3a2e18]">
                  <div className="h-full transition-all" style={{ width: `${h.carHp * 100}%`, background: h.carHp < 0.3 ? '#e83a2a' : '#9ad27a' }} />
                </div>
                <div className="mt-2 flex gap-3 text-[11px] text-[#bfb38f]"><span><kbd>R</kbd> radio {h.radio ? '♪' : '✕'}</span><span><kbd>L</kbd> lights</span><span><kbd>H</kbd> horn</span></div>
              </div>
            ) : (
              <div className="deco-panel px-5 py-3 min-w-[230px]">
                <div className={`text-sm tracking-[.2em] text-[#d4af5a] uppercase text-right ${ar ? 'font-ar' : ''}`}>{h.weaponName}</div>
                <div className="flex items-baseline justify-end gap-2">
                  {h.ammo >= 0 ? (
                    <>
                      <span className={`text-5xl font-semibold leading-none ${h.ammo === 0 ? 'text-[#ff5a4a] anim-blink' : 'text-[#efe6d0]'}`}>{h.ammo}</span>
                      <span className="text-xl text-[#9d916f]">/ {h.reserve}</span>
                    </>
                  ) : (
                    <span className="text-2xl text-[#9d916f]">∞</span>
                  )}
                </div>
                {h.reloading && <div className="text-right text-xs text-[#ffd060] anim-blink">RELOADING…</div>}
              </div>
            )}
            {!h.inVehicle && (
              <div className="flex gap-1">
                {WEAPONS.map((w, i) => (
                  <div key={w} className={`w-12 h-9 flex flex-col items-center justify-center text-[10px] border ${h.weapon === w ? 'border-[#d4af5a] bg-[#3a2a10]/90 text-[#fff3cf] anim-pulse' : owned.includes(w) ? 'border-[#5a4720] bg-black/70 text-[#bfb38f]' : 'border-[#2a2214] bg-black/40 text-[#4a4232]'}`}>
                    <span className="text-[#d4af5a]">{i + 1}</span>
                    <span className={ar ? 'font-ar' : ''}>{t(w).slice(0, ar ? 6 : 5)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* crosshair */}
          {!h.inVehicle && (firearm || h.aiming) && (
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
              <div className="relative" style={{ width: h.aiming ? 22 : 32, height: h.aiming ? 22 : 32, transition: 'all .15s' }}>
                <div className="absolute inset-0 rounded-full border border-white/80" style={{ boxShadow: '0 0 4px #000' }} />
                <div className="absolute left-1/2 top-1/2 w-[3px] h-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#ff4a3a]" />
              </div>
              {h.hitMarker > 0 && (
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ opacity: Math.min(1, h.hitMarker) }}>
                  {[45, 135, 225, 315].map((r) => (
                    <div key={r} className="absolute w-3 h-[2px] bg-white" style={{ transform: `rotate(${r}deg) translateX(14px)`, boxShadow: '0 0 3px #000' }} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* prompt */}
          {h.prompt && (
            <div className="absolute left-1/2 bottom-[22%] -translate-x-1/2 text-center">
              <div className={`deco-panel px-5 py-2 text-lg text-[#fff3cf] ${ar ? 'font-ar' : ''}`}>{h.prompt}</div>
              {h.holdProgress > 0 && (
                <div className="mt-1 h-2 bg-black/70 border border-[#8a6f32]">
                  <div className="h-full bg-[#ffd060]" style={{ width: `${h.holdProgress * 100}%` }} />
                </div>
              )}
            </div>
          )}

          {/* notices */}
          <div className={`absolute ${ar ? 'left-6' : 'right-6'} top-[26%] flex flex-col gap-2 items-end`} dir={ar ? 'rtl' : 'ltr'}>
            {h.notices.map((n) => (
              <div key={n.id} className={`anim-notice deco-panel px-4 py-1.5 text-sm ${ar ? 'font-ar' : ''} ${n.kind === 'bad' ? 'text-[#ff8a7a]' : n.kind === 'good' ? 'text-[#9be09b]' : n.kind === 'money' ? 'text-[#7bd88f]' : 'text-[#efe6d0]'}`}>
                {n.text}
              </div>
            ))}
          </div>
        </>
      )}

      {/* dialog */}
      {h.dialog && (
        <div className="absolute left-1/2 bottom-[13vh] -translate-x-1/2 w-[min(820px,88vw)] z-30 anim-fadeup" key={`${h.dialog.idx}-${h.dialog.text.slice(0, 8)}`} dir={ar ? 'rtl' : 'ltr'}>
          <div className="deco-panel px-6 py-4">
            <div className={`text-sm tracking-[.3em] text-[#d4af5a] uppercase mb-1 ${ar ? 'font-ar' : ''}`}>{h.dialog.speaker}</div>
            <div className={`text-xl leading-relaxed text-[#fff3dc] ${ar ? 'font-ar' : 'font-title'}`}>{h.dialog.text}</div>
            <div className="mt-2 flex justify-between text-[11px] text-[#8a7a52]" dir="ltr">
              <span>{h.dialog.idx + 1} / {h.dialog.total}</span>
              <span><kbd>SPACE</kbd> ▸ &nbsp; <kbd>X</kbd> {t('skip')}</span>
            </div>
          </div>
        </div>
      )}

      {/* banner */}
      {h.banner && (
        <div className="absolute inset-x-0 top-[30%] text-center z-30">
          <div key={h.banner.title + h.banner.sub} className="anim-banner">
            <div className={`text-sm tracking-[.5em] ${h.banner.kind === 'fail' ? 'text-[#ff7a6a]' : 'text-[#d4af5a]'} ${ar ? 'font-ar' : ''}`}>{h.banner.kind === 'chapter' ? '' : '★ ★ ★'}</div>
            <div className={`font-title text-6xl md:text-7xl font-black tracking-[.18em] ${h.banner.kind === 'fail' ? 'text-[#e8493a]' : 'gold-text'} ${ar ? 'font-ar !tracking-normal' : ''}`} style={{ textShadow: '0 4px 30px rgba(0,0,0,.8)' }}>
              {h.banner.title}
            </div>
            <div className={`mt-2 text-2xl text-[#efe6d0] tracking-[.2em] ${ar ? 'font-ar !tracking-normal' : 'font-title'}`}>{h.banner.sub}</div>
          </div>
        </div>
      )}

      {h.mapOpen && <BigMap />}
    </div>
  );
}
