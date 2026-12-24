import { createRoot } from 'react-dom/client';
import './ui/theme.css';
import { App } from './app/App';
import { Director } from './app/director';
import { preloadFonts } from './ui/fonts';
import { initOrientation } from './app/orient';

initOrientation();
void preloadFonts();

const canvas = document.getElementById('ring') as HTMLCanvasElement;
const director = new Director(canvas, document.getElementById('hands')!);
createRoot(document.getElementById('root')!).render(<App director={director} canvas={canvas} />);
