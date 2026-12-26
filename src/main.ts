import './style.css';
import { GameApp } from './ui/app';

const app = new GameApp();

window.addEventListener('beforeunload', () => {
  app.dispose();
});
