import { useEffect, useRef } from 'react';
import { useHud } from './game/store';
import { createGame } from './game/instance';
import Hud from './ui/Hud';
import { MainMenu, Loading, PauseMenu, DeadScreen, EndScreen } from './ui/Menus';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const h = useHud();

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const g = createGame(c);
    if (!g.ready && !g.running) {
      void g.init().catch((e) => console.error('init failed', e));
    }
  }, []);

  const playing = h.screen === 'playing' || h.screen === 'paused' || h.screen === 'dead' || h.screen === 'end';
  return (
    <div className="fixed inset-0 bg-black overflow-hidden">
      <canvas id="game" ref={canvasRef} tabIndex={0} />
      {h.screen === 'loading' && <Loading />}
      {h.screen === 'menu' && <MainMenu />}
      {playing && <Hud />}
      {h.screen === 'paused' && <PauseMenu />}
      {h.screen === 'dead' && <DeadScreen />}
      {h.screen === 'end' && <EndScreen />}
    </div>
  );
}
