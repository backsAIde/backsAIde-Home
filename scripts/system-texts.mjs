// The source speaks of Windows. For Linux and macOS these texts are exchanged when the program is built there.
const both = {
  'Windows lädt das Programm mit seinem Paketdienst (winget) von {0} und installiert es. Damit stimmst du den Bedingungen von {0} zu. Du siehst dabei zu.': null,
};
const RULES = {
  linux: [
    [/im Explorer/g, 'im Dateimanager'], [/Im Explorer/g, 'Im Dateimanager'], [/Explorer/g, 'Dateimanager'], [/„Wie Windows“|Wie Windows/g, (m) => m.replace('Windows', 'das System')],
    [/Windows-Konto/g, 'Benutzerkonto'], [/Mit Windows starten/g, 'Beim Anmelden starten'], [/die Laufwerksverschlüsselung von Windows \(BitLocker\)/g, 'die Verschlüsselung der Festplatte (LUKS)'], [/BitLocker oder die Geräteverschlüsselung von Windows/g, 'die Verschlüsselung der Festplatte (LUKS)'], [/„?BitLocker“?/g, 'LUKS'],
    [/Windows zeigt eine Meldung/g, 'Das System zeigt eine Meldung'],
  ],
  darwin: [
    [/Explorer/g, 'Finder'], [/Wie Windows/g, 'Wie macOS'], [/Windows-Konto/g, 'Benutzerkonto'], [/Mit Windows starten/g, 'Beim Anmelden starten'],
    [/die Laufwerksverschlüsselung von Windows \(BitLocker\)/g, 'FileVault in den Systemeinstellungen'], [/BitLocker oder die Geräteverschlüsselung von Windows/g, 'FileVault'], [/„?BitLocker“?/g, 'FileVault'], [/Windows zeigt eine Meldung/g, 'macOS zeigt eine Meldung'],
    [/neben der Uhr/g, 'in der Menüleiste'],
  ],
};
/** Whole texts that say something else on the other systems. */
const WHOLE = {
  linux: {
    'Windows gibt das Mikrofon nicht frei. Bitte in den Windows-Einstellungen unter „Datenschutz und Sicherheit“, „Mikrofon“ den Zugriff für Desktop-Apps einschalten.': 'Das System gibt das Mikrofon nicht frei. Bitte in den Einstellungen für Ton und Datenschutz nachsehen.',
    'Wähl in Windows unter Einstellungen, System, Sound das Mikrofon aus, das du benutzt, und sprich zur Probe hinein.': 'Wähl in den Toneinstellungen deines Systems das Mikrofon aus, das du benutzt, und sprich zur Probe hinein.',
    'In Windows unter Einstellungen, Datenschutz und Sicherheit, Mikrofon muss der Zugriff für Desktop-Apps eingeschaltet sein.': 'Manche Systeme fragen beim ersten Mal, ob das Programm das Mikrofon benutzen darf. Erlaube es dort.',
    Super: 'Super',
  },
  darwin: {
    'Windows gibt das Mikrofon nicht frei. Bitte in den Windows-Einstellungen unter „Datenschutz und Sicherheit“, „Mikrofon“ den Zugriff für Desktop-Apps einschalten.': 'macOS gibt das Mikrofon nicht frei. Bitte in den Systemeinstellungen unter „Datenschutz und Sicherheit“, „Mikrofon“ den Zugriff für backsAIde Home einschalten.',
    'Wähl in Windows unter Einstellungen, System, Sound das Mikrofon aus, das du benutzt, und sprich zur Probe hinein.': 'Wähl in den Systemeinstellungen unter „Ton“ das Mikrofon aus, das du benutzt, und sprich zur Probe hinein.',
    'In Windows unter Einstellungen, Datenschutz und Sicherheit, Mikrofon muss der Zugriff für Desktop-Apps eingeschaltet sein.': 'In den Systemeinstellungen unter „Datenschutz und Sicherheit“, „Mikrofon“ muss der Zugriff für backsAIde Home eingeschaltet sein.',
    Windows: '⌘',
  },
};

/** The German text as it is meant on this system. */
export function onSystem(key, system) {
  const rules = RULES[system];
  if (!rules || key in both) return key;
  const whole = Object.entries(WHOLE[system]).find(([k]) => key === k || (k.length > 40 && key.startsWith(k)));
  if (whole) return whole[1] + key.slice(whole[0].length);
  return rules.reduce((t, [from, to]) => t.replace(from, to), key);
}
/** Keys on the keyboard of a Mac, in every language. */
export const onKeys = (t, system) => (system === 'darwin' ? t.replace(/(?<!\p{L})(?:Strg|Ctrl)(?!\p{L})/gu, '⌘').replace(/Alt (?=[←→])/g, '⌥⌘ ') : t);
