# Handbuch backsAIde Home

Beta · Windows, Linux und Mac

## Bevor du anfängst

backsAIde Home hält deine Notizen auf deinem eigenen Rechner fest. Jede Notiz ist eine normale Textdatei in einem Ordner, den du auswählst. Es gibt kein Konto und keinen Server.

**In der Auslieferung greift backsAIde Home nicht auf das Internet zu, nur auf deinen Wunsch.** Wo etwas eine Verbindung braucht, steht es dabei.

**Das ist eine Beta.** Vieles ist geprüft, aber nicht alles auf jedem Rechner. Richte deshalb gleich zu Beginn eine Sicherung ein (Kapitel „Sichern und zurückholen“). Fehler meldest du unter github.com/backsAIde/backsAIde-Home/issues. Schreib dort keine privaten Notizen hinein.

Noch nicht geprüft sind Stift und Finger, viele NAS-Geräte, Vorleseprogramme, sehr alte Rechner und die Anmeldung bei jedem KI-Anbieter. Auf einem Mac hat bisher nur ein Testrechner das Programm gestartet.

## Installieren

Lade die Datei für deinen Rechner von der Release-Seite: github.com/backsAIde/backsAIde-Home/releases.

### Prüfsumme vergleichen

Die Pakete tragen noch keine Unterschrift eines gekauften Zertifikats. Vergleiche deshalb die Prüfsumme mit der Datei `SHA256SUMS.txt` aus demselben Release:

- Windows, in PowerShell: `Get-FileHash <Datei>`
- Linux: `sha256sum <Datei>`
- Mac, im Terminal: `shasum -a 256 <Datei>`

### Windows 10 und 11

1. `backsAIde-Home-Setup-<Version>.exe` starten.
2. Zeigt Windows „Der Computer wurde durch Windows geschützt“ und stimmt die Prüfsumme, wähle „Weitere Informationen“ und „Trotzdem ausführen“.
3. Das Programm öffnet sich. Ein Administrator ist nicht nötig.

Ist Smart App Control eingeschaltet, startet Windows das Programm nicht. Dann hilft im Moment nur, auf eine signierte Fassung zu warten. Schalte den Schutz nicht nur wegen dieses Programms ab.

### Linux

- Ubuntu, Debian und Verwandte: `sudo apt install ./<Datei>.deb`
- Andere: die Datei `.AppImage` ausführbar machen und starten. Unter Ubuntu und Debian nimm lieber das `.deb`: Das AppImage läuft dort oft ohne die Sandbox von Chromium, einen zweiten Schutz gegen präparierte Webseiten und Mails.

Passwörter von Postfächern merkt sich Home unter Linux nur, wenn ein Schlüsselbund läuft (GNOME-Schlüsselbund oder KWallet). Ohne ihn werden sie nicht gespeichert.

### Mac

1. Die passende Datei öffnen: `arm64` für Apple-Chips, `x64` für Intel.
2. backsAIde Home in den Ordner „Programme“ ziehen und starten.
3. macOS lehnt den ersten Start ab. Öffne Systemeinstellungen, Datenschutz und Sicherheit, scroll nach unten und wähle „Dennoch öffnen“.

### Neue Versionen und Entfernen

Unter Einstellungen, Über fragt „Nach neuer Version suchen“ einmal bei GitHub nach. „Einmal am Tag nachsehen“ ist ab Werk aus. GitHub erfährt dabei deine IP-Adresse, aber nichts aus deinen Notizen.

- **Windows:** „Laden“ holt das Paket und prüft, ob der Hersteller es signiert hat. „Installieren“ speichert alles, installiert und startet Home neu. Von selbst geschieht beides nie.
- **Linux und Mac:** „Zur Downloadseite“ öffnet die Seite im Browser. Installiere die neue Version über die alte.

Notizen und Einstellungen bleiben. Beim Deinstallieren bleiben deine Notizen liegen.

## Der erste Start

Home fragt, wo deine Notizen liegen sollen:

- **Neu anfangen** legt einen leeren Notizordner an.
- **Vorhandenen Ordner öffnen** nimmt einen Ordner, den du schon hast, zum Beispiel aus Obsidian. Beim Öffnen wird keine Datei verändert.

Die Sprache des Programms stellst du unter Einstellungen, Aussehen um: Deutsch, Englisch, Französisch oder Spanisch.

Oben im Fenster stehen alle Funktionen als Symbole. **Strg K** öffnet die Suche. Dort findest du Notizen und jede Funktion, wenn du ihren Namen eintippst. Auf dem Mac nimmst du überall die Befehlstaste ⌘ statt Strg.

### Notizen aus backsAIde übernehmen

Du hast einen backsAIde-Server und möchtest seine Notizen in Home haben? Das geht in zwei Schritten:

1. Öffne backsAIde im Browser. Klicke im Menü auf **Über backsAIde und Export** und dort auf **Export herunterladen**. Du bekommst eine ZIP-Datei.
2. Öffne in Home die Einstellungen, **Notizordner**, und wähle bei **Notizen übernehmen** den Knopf **Datei**. Wähle die ZIP-Datei aus.

Die Notizen liegen danach mit Ordnern, Anhängen und Pinnwänden in einem neuen Ordner. Dein Server und deine vorhandenen Notizen bleiben unverändert. Ansichten aus backsAIde kommen als Datei mit, Home zeigt sie aber nicht an. Als Änderungsdatum gilt der Tag des Exports.

Es ist eine einmalige Kopie: Home und der Server gleichen sich danach nicht ab. Die ZIP-Datei ist nicht verschlüsselt. Lösche sie, wenn du sie nicht mehr brauchst.

## Notizen schreiben

- **Strg N** legt eine neue Notiz an. Gespeichert wird von selbst.
- `[[` verknüpft eine andere Notiz, `#` setzt ein Schlagwort.
- **Strg E** wechselt zwischen Schreiben und Lesen.
- Bilder und Dateien ziehst du in die Notiz. Bilder, Ton, Film und PDF erscheinen direkt darin.
- **Strg D** öffnet die Tagesnotiz von heute.
- `/` öffnet beim Schreiben ein Menü: Überschrift, Tabelle, Datum, Vorlage und mehr. Esc lässt das Zeichen stehen.
- Fußnoten schreibst du als `[^1]` und erklärst sie unten mit `[^1]: Text`. „Fußnote einfügen“ macht beides.
- Der Verlauf zeigt frühere Fassungen jeder Notiz und holt sie zurück.

Ändert ein anderes Programm dieselbe Notiz, gehen beide Fassungen nicht verloren. Home fragt dich, welche gelten soll.

### Ordner neben der Notiz

Der Knopf links oben oder **Strg Umschalt E** blendet den Ordnerbaum ein und aus. Ziehen verschiebt eine Notiz, ein Rechtsklick zeigt, was sonst noch geht. Den Rand des Baums ziehst du breiter oder schmaler.

### Verweise und Erwähnungen

- Ruht die Maus auf einem Link, erscheint der Anfang der Notiz. Beim Schreiben hältst du dazu Strg gedrückt.
- Unter der Notiz steht, wohin sie führt, wer auf sie verweist und wo ihr Name ohne Link steht. „Verknüpfen“ macht daraus einen Link.

### Auslagern und zusammenführen

Beides steht unter „Weitere Funktionen“ (drei Punkte) und in der Suche.

- **Als eigene Notiz auslagern:** Markiere den Text. Ohne Markierung nimmt Home den Abschnitt, in dem der Cursor steht. An der alten Stelle bleibt ein Link.
- **Mit anderer Notiz zusammenführen:** Der Text kommt ans Ende der anderen Notiz, Verweise ziehen mit, die alte Notiz liegt danach im Papierkorb.

Direkt danach nimmt „Rückgängig“ alles zurück. Später hilft der Verlauf.

### Funktionen ein- und ausschalten

Unter Einstellungen, Module hat jede dieser Funktionen einen Schalter. Dort schaltest du auch das Einklappen von Überschriften und Listen ein, das Ausrichten der Karten und die Frage nach Anhängen beim Löschen. Zeilennummern, Einrückungslinien und eine begrenzte Lesebreite stehen unter Aussehen. Kein Schalter ändert deine Notizen.

### Bereiche

Du kannst mehrere Bereiche anlegen, etwa „Privat“ und „Rezepte“, jeden mit eigenem Namen, eigener Farbe und eigenem Speicherort. Ein Klick wechselt zwischen ihnen.

### Pinnwand und Zeichnen

Auf der Pinnwand ordnest du Karten, Notizen und Bilder frei an und verbindest sie. Beim Zeichnen gibt es Stift, Füller, Textmarker, Formen und Text.

## Planen

- **Aufgaben** (Strg T) sammelt alle Aufgaben aus deinen Notizen. Eine Aufgabe kann Datum, Wiederholung und Erinnerung haben.
- **Kalender** zeigt Aufgaben, Termine und Tagesnotizen.
- **Tafeln** ordnen Karten in Spalten, zum Beispiel „Offen“ und „In Arbeit“.
- **Schnellnotiz** hältst du mit einem Tastenkürzel aus jedem Programm fest. Das Kürzel legst du unter Einstellungen, Planen fest.

Erinnerungen kommen nur, solange Home läuft. „Im Hintergrund weiterlaufen“ hält es nach dem Schließen des Fensters bereit.

## Sichern und zurückholen

Unter Einstellungen, Sicherung wählst du einen Ort: Stick, zweite Platte oder NAS. Ein Ordner auf derselben Platte schützt nicht, wenn die Platte kaputtgeht. Home warnt dich dann.

- Auf Wunsch wird die Sicherung verschlüsselt. Den **Wiederherstellungsschlüssel** siehst du nur einmal. Drucke ihn aus. Ohne ihn kommt auf einem anderen Rechner niemand mehr an die Sicherung.
- „Von selbst sichern“ läuft stündlich, täglich oder zu fester Uhrzeit. Unter Windows geht das auch bei geschlossenem Programm.
- „Sicherungen ansehen“ holt einzelne Notizen oder alles zurück.

## Spracheingabe

**Die Spracheingabe ist nicht im Paket. Du installierst sie selbst nach.** Es gibt zwei Wege:

1. **Modul „Sprachnotiz“**: unter Einstellungen, Module laden (rund 405 MB). Es läuft ganz auf deinem Rechner. Für den Mac gibt es das Modul noch nicht.
2. **Eigenes Diktierprogramm**: zum Beispiel Wispr Flow oder das Diktat von macOS. Wispr Flow verarbeitet deine Stimme nach eigener Angabe im Internet.

Danach gilt:

- **F9** schreibt Gesprochenes dorthin, wo der Cursor steht.
- **F8** steuert das Programm: „Öffne den Kalender“, „Schreib Milch auf die Einkaufsliste“. Mit eigenem Diktierprogramm setzt du dort einmal den Haken „Ich spreche in mein eigenes Diktierprogramm“.
- „Was kann ich sagen?“ zeigt Beispiele. Auf Deutsch versteht Home die meisten Formulierungen, in den anderen Sprachen weniger.

Löschen und Senden fragen immer nach. Eine Rückfrage eines Agenten lässt sich nie per Stimme beantworten.

### Wenn das Sprechen nicht klappt

Jeder Rechner und jedes Mikrofon ist anders. Geh der Reihe nach durch:

1. Ist in den Toneinstellungen das richtige Mikrofon gewählt, und bewegt sich der Balken?
2. Darf das Programm das Mikrofon benutzen (Datenschutz-Einstellungen des Systems)?
3. Laufen Diktierprogramm und Home mit gleichen Rechten, keines als Administrator?
4. Steht der Cursor im richtigen Feld?
5. Kommt die Eingabetaste zu früh, stell im Diktierprogramm eine längere Pause ein.

## KI-Agenten

Ein Agent wie Claude Code oder OpenAI Codex liest in deinen Notizen und schreibt hinein. Du brauchst dafür ein eigenes Konto beim Anbieter. Was der Agent liest, geht an diesen Anbieter.

1. Einstellungen, Agenten öffnen. Dort steht, welche Programme da sind.
2. Unter Windows holt „Installieren“ das Programm. Unter Linux und auf dem Mac öffnet „Anleitung des Herstellers“ dessen Seite.
3. „Starten“ öffnet eine Sitzung. Beim ersten Mal meldest du dich beim Anbieter an.

Ab Werk wartet jede Änderung an deinen Notizen auf deinen Klick. Unter „Was er darf“ begrenzt du einen Agenten auf Ordner oder stellst „Nur lesen“ ein. E-Mails gehen nie ohne deinen Klick hinaus.

Befehle, die du einem Agenten im Terminal erlaubst, reichen weiter als deine Notizen. Lies die Rückfrage, bevor du zustimmst.

## E-Mail

Unter Einstellungen, E-Mail richtest du ein Postfach über IMAP und SMTP ein. Bilder aus dem Internet lädt Home erst auf deinen Klick. „Als Notiz“ legt eine Mail als Notiz ab.

## Webseiten sammeln

Eine Seite aus dem Internet wird über ihre Adresse zur Notiz. Für Chrome und Edge gibt es eine Erweiterung. Unter Einstellungen, Notizen steht, wie du sie in den Browser lädst.

## Suche nach Bedeutung

Dieses Modul findet Notizen, die dasselbe mit anderen Worten sagen. Du lädst es unter Einstellungen, Module (rund 322 MB). Es rechnet auf deinem Rechner. Für Macs mit Intel-Chip gibt es es noch nicht.

## Sicherheit und Datenschutz

- Notizen liegen **unverschlüsselt** in deinem Ordner. Das Startpasswort sperrt nur das Programm. Zum Verschlüsseln der Platte nimm BitLocker (Windows), LUKS (Linux) oder FileVault (Mac).
- **In der Auslieferung greift backsAIde Home nicht auf das Internet zu, nur auf deinen Wunsch.** Verbindungen gibt es nur für das, was du einschaltest oder anklickst: Postfach, Agent, Modul, Webseite, Wörterbuch, Neues von GitHub, neue Version.
- Unter Einstellungen, Notizen nimmst du Ordner von Suche, Stichwörtern und Graph aus. Das ist kein Schutz: In der Übersicht bleiben sie sichtbar.
- Alle Einzelheiten stehen in der Datei DATENSCHUTZ.md im Projekt.

## Wo was liegt

| Was | Wo |
| --- | --- |
| Notizen | in deinem gewählten Ordner |
| Gelöschte Notizen | `.trash` in diesem Ordner |
| Einstellungen, Windows | `%APPDATA%\backsAIde Home` |
| Einstellungen, Linux | `~/.config/backsAIde Home` |
| Einstellungen, Mac | `~/Library/Application Support/backsAIde Home` |

## Wichtige Tasten

| Taste | Wirkung |
| --- | --- |
| Strg K | Suchen, Funktion finden |
| Strg N | Neue Notiz |
| Strg O | Alle Notizen |
| Strg D | Tagesnotiz von heute |
| Strg T | Aufgaben |
| Strg J | Agenten |
| Strg M | E-Mails |
| Strg E | Schreiben oder Lesen |
| Strg Umschalt E | Ordnerbaum ein- oder ausblenden |
| Strg Umschalt X | Abschnitt ein- oder ausklappen |
| F8 | Mit der Stimme steuern |
| F9 | Diktieren |
| Strg Komma | Einstellungen |
| Esc | Schließen |

## Lizenz und Kontakt

Freie Software unter der GNU AGPL 3.0 oder neuer, © 2026 Timo Kaepplinger. Ohne Gewährleistung, soweit das Gesetz es zulässt. Kontakt: info@backsaide.de. Impressum: backsaide.de/impressum.

Genannte Namen sind Marken ihrer Inhaber. backsAIde Home steht mit ihnen in keiner Verbindung.
