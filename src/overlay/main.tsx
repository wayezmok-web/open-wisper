import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import { Overlay } from './Overlay';
import { installAndroidBridge } from '../lib/androidBridge';
import './overlay.css';

installAndroidBridge();

createRoot(document.getElementById('overlay-root')!).render(<Overlay />);
