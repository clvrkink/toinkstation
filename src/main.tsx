import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initButtonTheme} from './lib/buttonTheme';

initButtonTheme();

createRoot(document.getElementById('root')!).render(<App />);
