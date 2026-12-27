import { render } from 'preact';
import { App } from './app.js';
import { errorText } from './bridge.js';
import { listen } from './shortcuts.js';
import { store } from './store.js';
import { MAC } from './system.js';

window.addEventListener('unhandledrejection', (e) => store.say(errorText(e.reason)));
listen();
// The buttons of the window lie on the left there.
if (MAC) document.documentElement.classList.add('mac');
const root = document.getElementById('root');
if (root) render(<App />, root);
store.run(() => store.start());
