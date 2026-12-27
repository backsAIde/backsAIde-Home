import { app } from 'electron';
import { firstLanguage, languageFor } from './language.js';

// A folder of its own for tests, as in main.ts.
const testDir = process.env.BACKSAIDE_HOME_DATEN ?? process.argv.find((a) => a.startsWith('--daten='))?.slice(8);
const l = process.env.BACKSAIDE_HOME_SPRACHE && testDir ? languageFor('', [process.env.BACKSAIDE_HOME_SPRACHE]) : firstLanguage(testDir ?? app.getPath('userData'), app.getPreferredSystemLanguages());
// Fields for dates and the menus of the system follow the language of the program, not that of the computer.
app.commandLine.appendSwitch('lang', l === 'en' ? 'en-GB' : l);
// One program for each language, made from the same source. It has to be there before the system is ready.
await import(new URL('main.' + l + '.js', import.meta.url).href);
