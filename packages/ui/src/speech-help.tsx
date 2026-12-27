import { Icon } from './icons.js';
import { Pop } from './parts.js';

/** The same words stand in docs/spracheingabe.md, for the handbook. */
export const SPEECH_HELP: [string, string][] = [
  ['Mikrofon', 'Wähl in Windows unter Einstellungen, System, Sound das Mikrofon aus, das du benutzt, und sprich zur Probe hinein. Der Balken muss sich bewegen. Ein Headset versteht dich meist besser als das eingebaute Mikrofon.'],
  ['Zugriff', 'In Windows unter Einstellungen, Datenschutz und Sicherheit, Mikrofon muss der Zugriff für Desktop-Apps eingeschaltet sein.'],
  ['Gleiche Rechte', 'Ein Diktierprogramm wie Wispr Flow kann nur in Fenster schreiben, die mit denselben Rechten laufen. Starte beide normal, keines „als Administrator“. Läuft eines als Administrator, beende es und öffne es ohne diese Wahl.'],
  ['Richtiges Feld', 'Tipp vor dem Sprechen einmal in das Feld, in dem der Text landen soll. Diktiert wird immer in das Fenster, das gerade vorn ist.'],
  ['Tastenkürzel', 'Reagiert die Taste zum Sprechen nicht, hat sie oft schon ein anderes Programm belegt. Nimm dann eine andere, zum Beispiel mit Strg und Alt zusammen.'],
  ['Senden nach dem Sprechen', 'Manche Diktierprogramme drücken danach die Eingabetaste. Kommt sie zu früh, bleibt der Text nur stehen. Stell dann eine längere Pause ein, zum Beispiel eine halbe Sekunde statt 150 Millisekunden, und auf einem schnellen Rechner eine kürzere. Welche Pause passt, ist auf jedem Rechner anders.'],
  ['Home mit der Stimme steuern', 'F8 öffnet „Was soll ich tun?“, F9 schreibt Gesprochenes dorthin, wo der Cursor stand. Nach einer kurzen Pause führt Home den Satz aus. Sprich kurze Sätze wie „Öffne den Kalender“ oder „Schreib Milch auf die Einkaufsliste“. Was Home nicht versteht, führt es nicht aus. Beispiele zeigt „Was kann ich sagen?“.'],
  ['Mit dem eigenen Diktierprogramm steuern', 'Mit Wispr Flow und ähnlichen Programmen steuerst du Home genauso. Drück F8, setz einmal den Haken bei „Ich spreche in mein eigenes Diktierprogramm“ und sprich dann wie gewohnt. Kommt der Satz in einem Stück an, führt Home ihn ohne Eingabetaste aus. Kommt er Buchstabe für Buchstabe an, drück am Ende die Eingabetaste. Wispr Flow wandelt deine Stimme nach eigener Angabe immer im Internet um. Die eigene Erkennung von Home bleibt auf deinem Rechner.'],
  ['Langsamer Rechner', 'Die Sprachnotiz rechnet auf deinem Rechner. Dauert es lange, sprich in kürzeren Stücken und schließ Programme, die viel Leistung brauchen.'],
];

export function SpeechHelp({ close }: { close: () => void }) {
  return (
    <Pop cls="dlg" label="Spracheingabe anpassen" close={close}>
      <div class="dh3"><h3>Spracheingabe an deinen Rechner anpassen</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        <p class="lead">Jeder Rechner und jedes Mikrofon ist anders. Wenn das Sprechen nicht gleich klappt, geh diese Punkte der Reihe nach durch.</p>
        {SPEECH_HELP.map(([t, x]) => <><h4>{t}</h4><p>{x}</p></>)}
      </div>
    </Pop>
  );
}
