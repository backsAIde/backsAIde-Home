# Änderungen

0.7.0 ist die erste öffentliche Fassung. Interne Stände davor tragen ein „I“ hinter der Nummer.

## 0.8.1 Beta (28.12.2026)

- Behoben: Auch wenn die Maus schon länger auf einer Notiz ruht, rutscht die Übersicht nicht mehr weg, während ein Agent oder ein anderes Programm Notizen ändert
- Behoben: Nach dem Wechsel in einen kleinen Bereich konnte „Notizen werden gelesen“ stehen bleiben
- „Zum Lesen öffnen“ gilt sofort, auch wenn gleich danach eine Notiz geöffnet wird
- Behoben: Eine Notiz, die lange lädt, schließt kein inzwischen geöffnetes Fenster mehr und schiebt sich nicht über eine später gewählte
- Behoben: Auf langsamen Rechnern konnte eine Sitzung nach dem Zurückwechseln etwas oberhalb des Endes stehen bleiben

## 0.8.0 Beta (27.12.2026)

Jede neue Funktion hat einen eigenen Schalter unter Einstellungen, Module oder Aussehen.

- **Ordnerbaum** neben der Notiz, ein- und ausblendbar mit dem Knopf links oben oder Strg Umschalt E. Verschieben durch Ziehen, mit Rückgängig
- **Seitenvorschau**, wenn die Maus auf einem Link ruht
- **Menü mit „/“** beim Schreiben: Überschrift, Tabelle, Datum, Vorlage und mehr
- **Auslagern und zusammenführen:** ein Abschnitt wird eine eigene Notiz, zwei Notizen werden eine. Verweise ziehen mit, ein Klick nimmt es zurück
- **Fußnoten** in der Leseansicht, mit Sprung hin und zurück
- **Verweise und Erwähnungen:** wohin eine Notiz führt und wo ein Notizname ohne Link steht
- **Neue Version suchen** unter Einstellungen, Über, nur auf Klick oder einmal am Tag, wenn du es einschaltest. Unter Windows lädt, prüft und installiert Home sie auf deinen Klick. In der Auslieferung greift das Programm nicht auf das Internet zu
- **Notizen aus backsAIde übernehmen:** Der Export des Servers kommt mit Ordnern, Anhängen und Pinnwänden herüber, die Texte bleiben Zeichen für Zeichen gleich
- Behoben: Kurz nach einer Änderung konnte ein Klick in der Übersicht die falsche Notiz öffnen, weil sich die Liste gerade neu sortierte
- Behoben: Bilder und Links in einer Notiz auf der Pinnwand wurden vom Ort der Pinnwand aus gesucht
- Einschaltbar: Überschriften und Listen einklappen, Zeilennummern, Einrückungslinien, begrenzte Lesebreite, Karten der Pinnwand ausrichten, beim Löschen nach Anhängen fragen
- Einstellbar: Notizen zum Lesen oder Schreiben öffnen, Datum und Uhrzeit in Vorlagen, Ordner von Suche und Graph ausnehmen

## 0.7.1 Beta (27.12.2026)

- Links in der Leseansicht gehen auch mit Tab und Eingabetaste
- Behoben: Eine präparierte Webseite konnte das Sammeln lange aufhalten
- Behoben: Beim Schließen eines Gesprächs mit einem Agenten konnte ein Fehler auftreten
- Die Startseite der Agenten nutzt die ganze Breite, die Leiste der Agenten und die Titelzeile brauchen in kleinen Fenstern weniger Platz
- Kästchen zum Abhaken sind leichter zu treffen. „Erinnern“, die Stichwörter in der Suche und der Kalender sitzen richtig

## 0.7.0 Beta (27.12.2026)

- **Linux und macOS:** Pakete für Ubuntu und Debian (.deb), andere Linux (.AppImage), Apple-Chip und Intel (.dmg)
- **Vier Sprachen:** Deutsch, Englisch, Französisch und Spanisch, umschaltbar unter Einstellungen, Aussehen. Sprachbefehle gehen in allen vier
- Die Module laufen jetzt auch unter Linux, die Suche nach Bedeutung auch auf Macs mit Apple-Chip
- „Anleitung des Herstellers“ führt auf Linux und Mac zur Installation der Agenten
- Kennzeichnung als Beta, Handbuch auf Deutsch und Englisch
- **Diktieren:** „nicht absenden“ oder „ich muss den Brief abschicken“ schickt nichts mehr ab, nur ein eigenes „Absenden“ am Ende
- Behoben: Kam über einer Aufgabe eine Zeile dazu, sprang das offene Datumsfeld zur Nachbaraufgabe
- Behoben: Eine Notiz, die während des Speicherns geändert wurde, fehlte in der Suche nach Bedeutung bis zur nächsten Änderung
- Funktionen einer offenen E-Mail fragen nach, wenn sie gesprochen werden

## 0.6.1 I (27.12.2026)

- **Sprachbefehle** in vielen Formulierungen: „Öffne Claude Code“, „Kalender öffnen“, „Kannst du …“, „Füge Butter zur Einkaufsliste hinzu“. „Was kann ich sagen?“ zeigt Beispiele
- Behoben: „Leg eine neue Notiz an“ nannte die Notiz „An“. „Öffne Sicherung“ sicherte sofort, statt die Einstellung zu öffnen
- **Eingabetaste:** beendet die Aufnahme, geht nach „Noch einmal sprechen“ nicht mehr verloren und zählt auch, wenn ein Diktierprogramm sie vor dem Text schickt. Allein bestätigt sie nie etwas
- Schreibt ein Diktierprogramm ins Feld, schaltet Home sein eigenes Mikrofon ab
- Behoben: Home meldete „winget fehlt“, obwohl es da war. „Installieren“ bei den Agenten geht jetzt
- Behoben: Änderte ein anderes Programm eine offene Notiz genau beim Umbenennen, zeigte Home weiter den alten Stand
- Behoben: Ein längeres Gespräch stand nach dem Zurückkehren manchmal am Anfang statt am Ende

## 0.6.0 I (27.12.2026)

- **Alle Symbole stehen oben**, links ist keine Leiste mehr. Die Notizen haben die ganze Breite
- **Sprachnotiz** hat ein festes Mikrofon in der Leiste, auf jeder Seite und auch im schmalen Fenster. Sie steht außerdem im Menü neben der Uhr
- **Mit der Stimme steuern (F8):** öffnen, suchen, neue Notizen, Einträge auf Listen setzen und abhaken, Bereiche und Agenten wechseln, jede Funktion der Suche. Was etwas löscht oder verschickt, fragt vorher nach. Unverstandenes tut nichts
- **Diktieren (F9)** schreibt dorthin, wo der Cursor steht, auch bei den Agenten. „Absenden“ am Ende drückt die Eingabetaste
- **Eigenes Diktierprogramm** wie Wispr Flow kann Home genauso steuern
- **Gemini** steht auf der Startseite der Agenten, als „Gemini (Google Antigravity)“. Nicht installierte Programme lassen sich dort gleich installieren
- **Mehrere Modelle:** eine Frage an alle zugleich, die letzte Antwort an ein anderes weitergeben, Wechsel mit Strg 1 bis 9. Das Modell lässt sich auch bei Codex, Gemini und Copilot wählen

## 0.5.1 I (27.12.2026)

- **Sicherung:** Home sucht geeignete Orte, schlägt den besten vor und legt den Ordner nach einem Klick an. Die Adresse eines NAS lässt sich eintippen
- Warnung, wenn die Sicherung auf derselben Platte liegt wie die Notizen, auch bei zwei Laufwerksbuchstaben
- **Diktieren:** Die Eingabetaste zählt in der Suche auch, wenn sie vor den Treffern kommt. „Öffne Module.“ öffnet die Module. Bei den Agenten kommt sie immer nach dem eingefügten Text an

## 0.5.0 I (27.12.2026)

- **Bereiche:** mehrere Notizordner mit eigenem Namen, Farbe und Speicherort, Wechsel mit einem Klick. „In allen suchen“ sucht auf Wunsch überall
- **Neu:** ein Knopf für Notiz, Ordner, Pinnwand, Tafel, Sprachnotiz und Webseite, mit Name und Speicherort
- **Rechtsklick auf einen Eintrag:** Notiz dazu anlegen, kurze Bemerkung, erinnern, abhaken, verschieben, löschen
- **Stichwörter** entstehen von selbst aus Listen, Überschriften und Namen. Die Suche findet Einzahl und Mehrzahl
- **Papierkorb** im Programm: durchsuchen und an den alten Platz zurückholen
- **Zeichnen** auf der ganzen Fläche: Stift, Füller, Textmarker, Formen, Text, Auswählen, Zoom, Papier, auf Bildern zeichnen, als PNG speichern
- **Agenten** arbeiten in einem eigenen Ordner bei den Notizen. Die Linie zwischen Notiz und Agent lässt sich ziehen
- **Farben:** sechs neue und eine eigene aus dem ganzen Spektrum, immer gut lesbar. Ordner können eine Farbe haben
- **Sicherung** umfasst alle Bereiche und wird mit Uhrzeit in einem Zug eingerichtet
- Anleitung, wie du die Spracheingabe an deinen Rechner anpasst
- Behoben: Die Überschrift der Agenten lag unter der Leiste. Die Esc-Taste schloss ein Fenster manchmal nicht mehr

## 0.4.4 I (27.12.2026)

- **Pinnwand:** eine freie Fläche für Karten, Notizen, Bilder, PDFs und Gruppen, mit Verbindungen, Farben und Rückgängig. Bedienbar mit Maus, Finger, Stift und Tasten. Die Dateien (`.canvas`) öffnet auch Obsidian, und dessen Pinnwände öffnen sich hier
- **Zeichnen** mit Stift, Finger oder Maus, auf der Pinnwand und in jeder Notiz. Zeichnungen lassen sich später weiterzeichnen
- Karten und Verweise auf einer Pinnwand gehen mit, wenn eine Notiz umbenannt oder verschoben wird

## 0.4.3 I (27.12.2026)

- **Webseite sammeln:** Adresse eingeben, und die Seite liegt ohne Werbung und Menüs als Notiz im Ordner „Webseiten“, mit Bildern und Herkunft
- **Browser-Erweiterung** für Chrome und Edge: Ein Klick sammelt die offene Seite, auch hinter einer Anmeldung, oder nur das Markierte. Ab Werk aus, einzurichten unter Einstellungen, Notizen

## 0.4.2 I (27.12.2026)

- **Suche nach Bedeutung**, das zweite Modul (rund 322 MB, erst auf Klick): „Urlaubspläne“ findet „Reise nach Portugal“. Die Treffer stehen in der gewohnten Suche unter „Mit anderen Worten“
- **Ähnliche Notizen** unter jeder Notiz, wenn es welche gibt
- Alles läuft auf diesem Rechner. Gelesen wird nebenbei, im Akkubetrieb ist Pause

## 0.4.1 I (26.12.2026)

- **Text in Bildern und PDFs:** Die Suche findet jetzt auch, was in Bildschirmfotos, Scans, Fotos und PDFs steht, mit Seite und zugehöriger Notiz. Gelesen wird auf diesem Rechner, nebenbei und ohne Internet, im Akkubetrieb ist Pause. Der Text lässt sich kopieren. Abschalten: Einstellungen, Notizen. Handschrift klappt nicht
- **Schnellnotiz zum Sprechen:** Ist das Modul „Sprachnotiz“ geladen, hat das kleine Fenster einen Knopf dafür
- Behoben: Eine Erinnerung in den ersten Sekunden nach dem allerersten Start konnte ausbleiben
- Behoben: Nach einer Auswahl in einem Menü reagierte die Tastatur nicht mehr, auch Esc nicht

## 0.4.0 I (26.12.2026)

- **Module:** Zusätze, die erst geladen werden, wenn du es willst, mit Größe, Herkunft und Prüfsumme, und mit einem Klick wieder gehen
- **Sprachnotiz** (Strg Umschalt S), das erste Modul: sprechen, Text lesen und verbessern, dann in die offene Notiz, in die Notiz von heute oder als neue Notiz. Der Text entsteht auf diesem Rechner. Die Aufnahme bleibt nur, wenn du es willst

## 0.3.0 I (26.12.2026)

- **Aufgaben** (Strg T): alle offenen Aufgaben aus allen Notizen nach Fälligkeit, mit Datum, Wiederholung und Erinnerung. Die Schreibweise ist die von Obsidian Tasks, die Dateien bleiben dort lesbar. Eine wiederkehrende Aufgabe legt beim Abhaken die nächste an
- **Kalender** mit Aufgaben und Terminen. Ein Termin ist eine Notiz mit der Eigenschaft `termin`
- **Erinnerungen** über Windows zur Uhrzeit der Aufgabe und vor Terminen, auf Wunsch jeden Tag eine Übersicht. Verpasstes vom letzten Tag kommt beim Start
- **Tafel:** Notizen im Format der Obsidian-Erweiterung Kanban erscheinen als Tafel, Karten lassen sich ziehen oder per Menü verschieben
- **PDF in der Notiz:** `![[Datei.pdf]]` zeigt das PDF direkt an, `#page=3` springt zur Seite
- **Schnellnotiz:** kleines Fenster per Tastenkürzel, auch aus anderen Programmen heraus. Aus, bis du Tasten festlegst
- **Wiedersehen** auf dem Home-Bildschirm: Notizen mit Wiedervorlage, vom selben Tag früherer Jahre und lange nicht gesehene
- **Mit Windows starten**, ohne Fenster neben der Uhr. Aus, bis du es einschaltest
- Die Vorschau in der Übersicht zeigt keine technischen Zeichen von Aufgaben und Tafeln mehr

## 0.2.3 I (26.12.2026)

- Die Sicherung zur festen Uhrzeit klappt auch in der Testumgebung mit ihren eigenen Ordnern

## 0.2.2 I (26.12.2026)

- Sicherung zur festen Uhrzeit auch bei geschlossenem Programm: Windows startet sie, holt Verpasstes nach und meldet, wenn sie nicht klappt. Aus, bis du es unter Einstellungen, Sicherung einschaltest
- Ein NAS, das erst aufwachen muss, bekommt fünf Minuten Zeit
- Anleitung für das NAS direkt bei der Auswahl
- Behoben: Ohne Verschlüsselung blieb die erste Sicherung gleich nach dem Einrichten aus

## 0.2.1 I (26.12.2026)

- Knopf „Agent“ in der obersten Leiste, immer sichtbar; ein Punkt zeigt, dass ein Agent auf dich wartet
- Hinweise, was Anbieter mit Eingaben tun dürfen
- Aufgaben beginnen mit „Nur lesen“ und schreiben nie ohne deinen Klick
- Ein Knopf wie „Modell“ beantwortet nicht mehr aus Versehen eine offene Frage des Agenten
- „Trennen“ gilt sofort auch in offenen Sitzungen
- Beim Beenden warnt das Programm jetzt auch bei einer Aufgabe von Codex
- Aufgaben unter „Heute“ hakt ein Klick immer an der richtigen Stelle ab
- Weniger Last, solange Agenten arbeiten

## 0.2.0 I (26.12.2026)

KI-Agenten arbeiten mit den Notizen, so weit du es erlaubst.

- **Agenten im Programm:** Claude Code, OpenAI Codex, Google Antigravity CLI, GitHub Copilot CLI und Ollama laufen in Sitzungen unter der offenen Notiz, auch zwei nebeneinander. Modell, Denkstufe, Rückfragen und Kontext per Knopf. Gespräche mit Claude lassen sich nach einem Neustart fortsetzen
- **Freigaben:** Was ein Agent ändern will, wartet als Leiste auf deinen Klick, mit Ansicht der Änderung. E-Mails gehen nie ohne deinen Klick hinaus
- **Aufgaben:** Ein Agent arbeitet einen Auftrag ab, meldet jeden Schritt und legt das Ergebnis als Notiz ab. Er sieht dabei nur die Notizen
- **Heute:** Briefing, Aufgaben der Tagesnotiz, Verbrauch des Claude-Abos, zuletzt Gesendetes und auf Wunsch Neues von GitHub
- **Skills:** Übersicht über Skills, Agenten, Befehle und Plugins; acht mitgelieferte auf Knopfdruck
- **Verbinden:** eigener Zugang je Programm für Claude Code, Claude Desktop, Codex, Antigravity, Copilot, VS Code, Cursor, LM Studio und jedes andere mit MCP; Rechte, Ordner und Postfächer einzeln einstellbar, jederzeit zu trennen
- **Installieren:** Agenten mit einem Klick über den Paketdienst von Windows, auch auf Bitte eines Agenten, aber nur nach deinem Klick

## 0.1.1 I (26.12.2026)

- Ein Klick auf das Logo führt zum Home-Bildschirm
- Sicherung zu fester Uhrzeit an gewählten Tagen; was verpasst wurde, wird nachgeholt
- Auf Wunsch läuft das Programm nach dem Schließen neben der Uhr weiter; mit Startpasswort ist es dann gesperrt
- „Esc“, Pfeile und Eingabetaste unten in der Notizliste lassen sich anklicken
- Notizen oben anheften
- Gliederung der Notiz auf Knopfdruck
- Schlagwort in allen Notizen umbenennen, der alte Stand bleibt im Verlauf

## 0.1.0 I (26.12.2026)

Erster vollständiger Stand der Stufe 1.

- Notizen als Markdown-Dateien im eigenen Ordner: schreiben, lesen, suchen, verknüpfen, Aufgaben, Vorlagen, Tagesnotizen, Kalender, Graph, Verlauf, Papierkorb
- Übernahme aus Obsidian, Evernote, Joplin, Google Notizen, ZIP, Markdown und HTML
- Sicherung auf Stick, Platte oder NAS, auf Wunsch verschlüsselt; nach einem Fehlschlag neuer Versuch nach 30 Sekunden
- E-Mail über IMAP und SMTP, mit Anhängen, Entwürfen und „als Notiz speichern“
- Fünf Farbstile, jeweils hell und dunkel; Startpasswort
- Installer für Windows ohne Administrator
