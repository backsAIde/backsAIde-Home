# backsAIde Home (Beta)

Notizen auf dem eigenen Rechner: ganz normale Markdown-Dateien in einem Ordner deiner Wahl, ohne Konto und ohne Server.

**Deutsch** · [English](README.en.md) · [Français](README.fr.md) · [Español](README.es.md)

> **Das ist eine Beta.** Vieles ist geprüft, aber nicht alles auf jedem Rechner. Behalte eine Sicherung deiner Notizen. [Was geprüft ist und was nicht](#was-geprüft-ist)

**Herunterladen:** [Releases](https://github.com/backsAIde/backsAIde-Home/releases) · **Seite:** [backsaide.github.io/backsAIde-Home](https://backsaide.github.io/backsAIde-Home/) · **Handbuch:** [PDF im Release](https://github.com/backsAIde/backsAIde-Home/releases)

## Was es kann

- **Notizen schreiben und finden:** Markdown mit Vorschau beim Schreiben, `[[Verweise]]`, Schlagwörter, Vorlagen, Tagesnotizen, Fußnoten, Gliederung und Graph. „/“ öffnet beim Schreiben ein Menü zum Einfügen. Bilder, Ton, Film und PDF erscheinen direkt in der Notiz. Wichtige Notizen lassen sich oben anheften. Strg K sucht in allen Notizen und findet jede Funktion.
- **Ordnen:** Ein Ordnerbaum, den du neben der Notiz ein- und ausblendest. Mehrere Bereiche wie „Privat“ oder „Rezepte“, jeder mit eigenem Namen, Farbe und Speicherort. Stichwörter entstehen von selbst aus Listen und Überschriften, ohne die Notizen zu ändern. Ein Rechtsklick auf einen Eintrag legt eine Notiz dazu an.
- **Zusammenhänge sehen:** Vorschau, wenn die Maus auf einem Link ruht. Unter jeder Notiz steht, wohin sie führt, wer auf sie verweist und wo ihr Name ohne Link steht. Abschnitte lassen sich als eigene Notiz auslagern, zwei Notizen zu einer zusammenführen.
- **Nur, was du brauchst:** Neue Funktionen haben einen eigenen Schalter unter Einstellungen, Module.
- **Planen:** Aufgaben mit Datum, Wiederholung und Erinnerung, Kalender mit Terminen, Tafeln mit Karten, Schnellnotiz per Tastenkürzel aus jedem Programm und Wiedervorlage. Aufgaben und Tafeln stehen in der Schreibweise der Obsidian-Erweiterungen Tasks und Kanban in deinen Notizen.
- **Text in Bildern und PDFs finden:** Die Suche kennt auch, was in Scans, Bildschirmfotos und PDFs steht.
- **Pinnwand:** Karten, Notizen, Bilder und Skizzen auf einer freien Fläche ordnen und verbinden, im offenen Format JSON Canvas.
- **Zeichnen:** Stift, Füller, Textmarker, Formen und Text auf einer ganzen Fläche mit Zoom, auch auf einem Foto. Zeichnungen sind SVG-Dateien, die jedes Programm zeigt.
- **Webseiten sammeln:** Artikel aus dem Internet samt Bildern als Notiz ablegen, über die Adresse oder mit der Browser-Erweiterung für Chrome und Edge.
- **Nach Bedeutung suchen:** Findet Notizen, die dasselbe mit anderen Worten sagen. Auch dieses Modul läuft auf dem eigenen Rechner und wird erst auf Wunsch geladen (rund 322 MB).
- **Diktieren:** Mit dem Modul „Sprachnotiz“ wird aus Gesprochenem Text, ganz auf dem eigenen Rechner. Es wird erst auf Wunsch geladen (rund 405 MB).
- **Mit der Stimme steuern:** F8 drücken und sagen, was geschehen soll, zum Beispiel „Schreib Milch auf die Einkaufsliste“. Das geht mit dem Modul „Sprachnotiz“ oder mit einem eigenen Diktierprogramm.
- **Vorhandene Notizen nutzen:** Ein Ordner aus Obsidian lässt sich direkt öffnen. Beim Öffnen wird keine Datei verändert.
- **Übernehmen:** Ordner, ZIP, Markdown, HTML, Google Notizen, Evernote (`.enex`) und Joplin (`.jex`). Die Quelle bleibt unberührt.
- **Sichern:** Auf Stick, Platte oder NAS, von selbst, auch zu fester Uhrzeit, und auf Wunsch verschlüsselt. Einzelne Notizen oder alles kommen Byte für Byte zurück, auch auf einem anderen Rechner.
- **Verlauf:** Frühere Fassungen jeder Notiz. Ändert ein anderes Programm dieselbe Notiz, bleiben beide Fassungen erhalten.
- **E-Mail:** Postfächer über IMAP und SMTP, Bilder aus dem Netz erst auf Klick, eine Mail wird mit einem Klick zur Notiz.
- **KI-Agenten:** Claude Code, OpenAI Codex, Gemini (über die Google Antigravity CLI), GitHub Copilot CLI oder ein Modell auf dem eigenen Rechner lesen in deinen Notizen und schreiben hinein, ab Werk erst nach deinem Klick. Sie arbeiten in einem eigenen Ordner bei den Notizen. Sitzungen laufen direkt unter der Notiz, größere Aufträge erledigt ein Agent als Aufgabe. Eine Frage kann an mehrere Modelle zugleich gehen. Auch Claude Desktop, VS Code, Cursor und LM Studio lassen sich verbinden.
- **Startpasswort:** Sperrt das Programm. Es verschlüsselt die Notizen auf der Platte **nicht**. Dafür sind BitLocker (Windows), LUKS (Linux) und FileVault (Mac) da.

## Agenten verbinden

Unter **Einstellungen, Agenten** steht, welche Programme auf dem Rechner sind. „Installieren“ holt sie unter Windows über dessen Paketdienst, auf Linux und Mac führt ein Knopf zur Anleitung des Herstellers, „Starten“ öffnet eine Sitzung, „Verbinden“ gibt einem Programm einen eigenen Zugang, auch wenn es außerhalb von backsAIde Home läuft. „Was er darf“ begrenzt es auf Ordner und legt fest, ob es schreiben darf.

Für andere Programme mit MCP: „Zugang anlegen“ legt Adresse und Schlüssel in die Zwischenablage. Der Zugang nimmt nur Anfragen von diesem Rechner an, mit Schlüssel und nie aus einem Browser.

backsAIde Home startet die unveränderten Programme der Anbieter. Du brauchst dort ein eigenes Konto und meldest dich selbst an.

## Installieren

| System | Datei | So geht es |
| --- | --- | --- |
| Windows 10/11, x64 | `backsAIde-Home-Setup-<Version>.exe` | Starten. Ein Administrator ist nicht nötig. |
| Linux, x64 | `…-Linux-amd64.deb` | `sudo apt install ./<Datei>` unter Ubuntu, Debian und Verwandten |
| Linux, x64 | `…-Linux-x86_64.AppImage` | Ausführbar machen und starten |
| macOS, Apple-Chip oder Intel | `…-Mac-arm64.dmg` oder `…-Mac-x64.dmg` | In „Programme“ ziehen, siehe unten |

**Die Pakete sind noch nicht mit einem gekauften Zertifikat signiert.** Vergleiche zuerst die Prüfsumme mit `SHA256SUMS.txt`.

- **Windows** zeigt „Der Computer wurde durch Windows geschützt“. Stimmt die Prüfsumme (`Get-FileHash <Datei>` in PowerShell), wähle „Weitere Informationen“ und „Trotzdem ausführen“. Ist Smart App Control eingeschaltet, startet Windows das Programm gar nicht.
- **macOS** lehnt den ersten Start ab. Öffne Systemeinstellungen, Datenschutz und Sicherheit, und wähle unten „Dennoch öffnen“.

Neue Versionen werden einfach darüber installiert. Unter Einstellungen, Über sucht ein Knopf danach; auf Wunsch sieht backsAIde Home einmal am Tag nach (ab Werk aus). Unter Windows lädt und installiert es sie auf deinen Klick und prüft vorher die Signatur. Notizen und Einstellungen bleiben, auch beim Deinstallieren.

### Spracheingabe installierst du selbst nach

Diktieren und Sprachbefehle sind nicht im Paket. Wenn du sie willst, installiere eines davon:

- das Modul „Sprachnotiz“ unter Einstellungen, Module (rund 405 MB, Windows und Linux; alles bleibt auf deinem Rechner) oder
- ein eigenes Diktierprogramm, zum Beispiel Wispr Flow oder das Diktat von macOS.

Wo was liegt:

| Was | Wo |
| --- | --- |
| Notizen | in dem Ordner, den du gewählt hast |
| Gelöschte Notizen | `.trash` in diesem Ordner |
| Einstellungen und Verlauf | Windows `%APPDATA%\backsAIde Home`, Linux `~/.config/backsAIde Home`, Mac `~/Library/Application Support/backsAIde Home` |

## Was geprüft ist

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Automatische Tests und Durchklicken des Programms | ja | ja, auf einem Testrechner | ja, auf einem Testrechner |
| Installieren und Starten | ja | ja, auf einem Testrechner | ja, auf einem Testrechner |
| Benutzung im Alltag | wenig | nein | nein |

Noch nicht geprüft: Stift und Finger, viele NAS-Geräte, Vorleseprogramme, sehr alte Rechner und die Anmeldung bei jedem KI-Anbieter. Bitte [melde](https://github.com/backsAIde/backsAIde-Home/issues), was nicht geht.

## Datenschutz und Sicherheit

**In der Auslieferung greift backsAIde Home nicht auf das Internet zu, nur auf deinen Wunsch.** Siehe [DATENSCHUTZ.md](DATENSCHUTZ.md) und [SECURITY.md](SECURITY.md).

## Selbst bauen

Node.js ab 22.13:

```
npm install
npm run check
npm run installer
```

`check` prüft Typen und Stil, führt die Tests aus und klickt das fertige Programm durch. Der Installer liegt danach in `out`.

Aufbau: `packages/core` (Markdown, Suche, Abfragen), `packages/importer` (Übernahme), `packages/service` (Notizordner, Sicherung, E-Mail, Agenten), `packages/desktop` (Fenster und System), `packages/ui` (Oberfläche). Woher übernommene Teile stammen, steht in [HERKUNFT.md](HERKUNFT.md).

## Lizenz

Freie Software unter der [GNU AGPL 3.0 oder neuer](LICENSE.txt), © 2026 Timo Kaepplinger. Ohne Gewährleistung, soweit das Gesetz es zulässt. Die Lizenzen der Bausteine stehen im Programm unter Einstellungen, Über.

Obsidian, Evernote, Joplin, Windows, macOS, Claude, Codex, ChatGPT, Gemini, Antigravity, Wispr Flow, GitHub Copilot, Cursor, LM Studio und Ollama sind Marken ihrer Inhaber. backsAIde Home steht mit ihnen in keiner Verbindung.
