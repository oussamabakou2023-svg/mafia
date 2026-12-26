import { Game } from './Game';

let game: Game | null = null;
export function getGame(): Game | null {
  return game;
}
export function createGame(canvas: HTMLCanvasElement): Game {
  if (!game) {
    game = new Game(canvas);
    (window as any).__game = game;
  }
  return game;
}
