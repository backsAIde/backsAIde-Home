# Datenschutz

Stand: 27.12.2026, Version 0.8.0 Beta.

Verantwortlich für diese Seite und das Programm: Timo Kaepplinger, Anschrift im [Impressum](https://backsaide.de/impressum/), info@backsaide.de.

**In der Auslieferung greift backsAIde Home nicht auf das Internet zu, nur auf deinen Wunsch.**

backsAIde Home läuft auf deinem Rechner. Es gibt kein Konto, keinen Server des Herstellers und keine Auswertung. Der Hersteller erhält keine Daten. Nach neuen Versionen sucht das Programm nur, wenn du klickst oder die tägliche Suche einschaltest.

## Wann eine Verbindung ins Netz entsteht

| Anlass | Wohin | Voreinstellung |
| --- | --- | --- |
| Postfach eingerichtet | IMAP- und SMTP-Server, die du einträgst, immer verschlüsselt | aus |
| „Bilder laden“ in einer E-Mail | Server des Absenders. Er erfährt deine IP-Adresse und dass du die Mail geöffnet hast. | aus, je Mail ein Klick |
| Rechtschreibprüfung | Wörterbuch von einem Server von Google. Deine Texte werden nicht gesendet. | aus |
| Agent gestartet oder verbunden | Der Agent spricht mit seinem Anbieter (zum Beispiel Anthropic, OpenAI, Google, GitHub). Was er in deinen Notizen und freigegebenen Postfächern liest, geht dorthin. Es gelten die Bedingungen des Anbieters, bei dem du dich selbst anmeldest. | aus |
| Agent installieren | Windows: Paketdienst (winget) und Hersteller des Programms. Linux und Mac: Seite des Herstellers in deinem Browser | nur auf Klick |
| „Neues von GitHub“ | api.github.com. GitHub erfährt deine IP-Adresse, nichts aus deinen Notizen. | aus |
| Modul laden (Sprachnotiz, Suche nach Bedeutung) | GitHub und Hugging Face. Beide erfahren deine IP-Adresse, nichts aus deinen Notizen. | nur auf Klick |
| „Nach neuer Version suchen“ | api.github.com. GitHub erfährt deine IP-Adresse und eine Browserkennung, nichts aus deinen Notizen. | nur auf Klick |
| „Einmal am Tag nachsehen“ | wie oben, einmal am Tag, solange das Programm läuft | aus |
| Neue Version laden (Windows) | GitHub. Die Datei wird vor dem Installieren geprüft. | nur auf Klick |
| Webseite sammeln | Die Webseite und die Stellen, von denen ihre Bilder kommen, wie beim Besuch im Browser: IP-Adresse und Browserkennung, bei Bildern auch der Name der Webseite. Keine Cookies. | nur auf Klick |
| Klick auf einen Link | öffnet deinen Browser | nur auf Klick |

Mit „Auch bei geschlossenem Programm“ (aus, bis du es einschaltest) legt backsAIde Home in der Aufgabenplanung von Windows den Eintrag „backsAIde Home Sicherung“ an. Er startet nur die Sicherung und enthält kein Passwort. Beim Ausschalten und beim Deinstallieren verschwindet er.

Mit „Im Hintergrund weiterlaufen“ (aus, bis du es einschaltest) bleibt das Programm nach dem Schließen des Fensters aktiv und sieht auch dann nach neuen E-Mails. Mit Startpasswort ist es dabei gesperrt und ruft keine E-Mails ab.

„Mit Windows starten“, auf Linux und Mac „Beim Anmelden starten“ (aus, bis du es einschaltest), trägt backsAIde Home für dein Benutzerkonto in den Autostart ein. Der Eintrag verschwindet beim Ausschalten, unter Windows auch beim Deinstallieren. Unter Linux liegt er in `~/.config/autostart`.

Erinnerungen zeigt das System als Meldung, mit dem Text der Aufgabe oder des Termins. Windows kann Meldungen im Info-Center aufbewahren und, je nach deiner Einstellung, auf dem Sperrbildschirm zeigen. Ist backsAIde Home mit dem Startpasswort gesperrt, nennt die Meldung keinen Inhalt.

Ein PDF in einer Notiz zeigt der in Chromium eingebaute Betrachter auf deinem Rechner. In der Prüfung mit präparierten PDFs kam beim Ansehen keine Verbindung ins Netz zustande.

Bilder aus dem Internet, die in einer Notiz stehen, werden nicht geladen, sondern als Link gezeigt.

## Text in Bildern und PDFs

- Das Programm liest den Text auf diesem Rechner und sendet nichts davon.
- Der gelesene Text liegt unverschlüsselt im Datenordner des Programms, nicht bei deinen Notizen. Schaltest du es ab, wird er gelöscht.
- Verschwindet ein Bild oder PDF, verschwindet auch sein gelesener Text.

## Stichwörter, Bereiche und Papierkorb

- Stichwörter entstehen auf diesem Rechner aus deinen Notizen und werden nicht hineingeschrieben. Home merkt sich nur, welche du ausblendest.
- „In allen suchen“ liest deine anderen Bereiche auf diesem Rechner. Es ist aus, bis du es drückst. Ein hier gestarteter Agent sieht nur den Bereich, in dem du ihn gestartet hast. Ein von außen verbundenes Programm sieht den Bereich, der gerade offen ist.
- Die Sicherung umfasst alle Bereiche in deiner Liste.
- Namen, Farben und die Herkunft gelöschter Dateien stehen in den Einstellungen des Programms.

## Orte für die Sicherung

- Öffnest du die Einrichtung der Sicherung, fragt Home Windows nach Laufwerken und verbundenen Freigaben: Name, Art und freier Platz. Dateien darauf werden dabei nicht angesehen, und nichts wird geschrieben.
- Eine eingetippte Adresse wird nur im eigenen Netz geöffnet. Anmelden tust du dich im Fenster von Windows. Home sieht dein Kennwort nicht.

## Suche nach Bedeutung

- Ein Sprachmodell auf diesem Rechner macht aus jedem Absatz eine Reihe von Zahlen. Weder Notizen noch Fragen verlassen den Rechner.
- Die Zahlen liegen im Datenordner des Programms. Wer sie hat, kann daraus ungefähr auf Themen schließen. Entfernst du das Modul, werden sie gelöscht.
- Das Hilfsprogramm dafür ist nur von diesem Rechner aus und nur mit einem bei jedem Start neuen Schlüssel erreichbar. Nach drei Minuten ohne Frage beendet es sich.

## Webseiten sammeln

- Skripte der Webseite laufen nicht. Sie wird in einem abgeschotteten Fenster zerlegt.
- Die Browser-Erweiterung sendet die offene Seite nur nach deinem Klick und nur an backsAIde Home auf diesem Rechner. Bilder lädt danach backsAIde Home selbst, ohne deine Anmeldung.
- Gesammelte Seiten sind meist urheberrechtlich geschützt. Für dich selbst darfst du in der Regel eine Kopie anlegen (§ 53 UrhG), weitergeben oder veröffentlichen nicht ohne Erlaubnis.

## Sprachnotiz

- Das Mikrofon ist nur an, während die Zeit läuft, und erst möglich, wenn das Modul geladen ist.
- Die Aufnahme wird auf diesem Rechner in Text umgewandelt und nirgendwohin gesendet. Sie liegt dafür kurz im Datenordner und wird danach gelöscht. Behältst du sie, liegt sie als Datei bei deinen Notizen.
- Beim Steuern (F8) und Diktieren (F9) hört das Mikrofon nur, solange das Fenster dafür offen ist, und geht nach dem Satz von selbst aus. Es gibt kein Dauerlauschen und kein Weckwort. Diese Aufnahme bleibt in der Regel im Arbeitsspeicher. Gelingt das nicht, liegt sie wie eine Sprachnotiz kurz im Datenordner und wird danach gelöscht.
- Benutzt du ein eigenes Diktierprogramm wie Wispr Flow, verarbeitet dessen Hersteller deine Stimme. Wispr Flow tut das nach eigener Angabe immer im Internet (gelesen am 27.12.2026). backsAIde Home bekommt nur den fertigen Text.
- Nimm andere Menschen nur auf, wenn sie einverstanden sind. Das nichtöffentlich gesprochene Wort heimlich aufzunehmen ist strafbar (§ 201 StGB).

## Agenten

- Ein Agent, den du hier startest, arbeitet in einem eigenen Ordner bei deinen Notizen, meist „Agenten“. Claude Code darf mit seinen eigenen Dateiwerkzeugen nur dort schreiben. Befehle, die du einem Agenten im Terminal erlaubst, reichen weiter.
- „Alle fragen“ schickt deine Frage an jeden angehakten Anbieter. „Weitergeben“ schickt die letzte Antwort eines Modells an einen anderen Anbieter, auch wenn darin etwas aus deinen Notizen steht.
- Der Zugang für Agenten ist aus, bis du ihn einschaltest oder einen Agenten startest. Er ist nur auf diesem Rechner erreichbar (127.0.0.1) und nur mit einem Schlüssel je Programm.
- Du legst fest, was ein Agent sieht (Ordner, Postfächer) und ob er schreiben darf: nie, nach deinem Klick oder frei. Ab Werk gilt „nach deinem Klick“. E-Mails sendet er nie ohne deinen Klick.
- In einer Sitzung kann ein Agent außerdem selbst auf Dateien und das Internet zugreifen, nach seinen eigenen Regeln und Rückfragen. Bei Aufgaben hat er nur die Notizen, die freigegebenen Postfächer und die Websuche.
- Enthalten deine Notizen oder E-Mails Angaben über andere Menschen, gib sie nur an einen Agenten weiter, wenn du das darfst. Modelle, die mit Ollama oder LM Studio auf deinem Rechner laufen, schicken nichts an einen Anbieter.
- Anbieter können Eingaben zum Verbessern ihrer Modelle nutzen, solange du das in deinem Konto dort nicht abschaltest. Google weist in den Bedingungen von Antigravity darauf hin, dass Mitarbeiter und Beauftragte Eingaben lesen können und man nichts Vertrauliches eingeben soll (gelesen am 26.12.2026).
- Anmeldungen bei den Anbietern sieht und speichert backsAIde Home nicht.
- „Verbrauch bei Claude“ zählt die Protokolle, die Claude Code auf diesem Rechner führt. Sie werden nur gelesen.

## Was auf dem Rechner gespeichert wird

- Notizen und Anhänge liegen unverschlüsselt in deinem Ordner, damit auch andere Programme sie öffnen können. Das Startpasswort ist eine Zugangssperre und keine Verschlüsselung.
- Passwörter der Postfächer und der Schlüssel der Sicherung werden mit dem Schutz des Systems für dein Benutzerkonto verschlüsselt: Windows (DPAPI), Schlüsselbund auf dem Mac, GNOME-Schlüsselbund oder KWallet unter Linux. Läuft unter Linux kein Schlüsselbund, werden sie nicht gespeichert. Die Oberfläche bekommt sie nicht zu sehen. Der Wiederherstellungsschlüssel wird nur einmal gezeigt, beim Einrichten der Sicherung.
- Von den Schlüsseln der Agenten wird nur eine Prüfsumme gespeichert. Das verbundene Programm legt seinen Schlüssel in seinen eigenen Einstellungen ab, meist lesbar für dein Windows-Konto. Ein eigener API-Schlüssel wird wie die Passwörter der Postfächer verschlüsselt.
- Aufträge und gemeldete Schritte der Aufgaben liegen im Datenordner, bis du sie löschst.
- Das Startpasswort selbst wird nicht gespeichert, nur ein Prüfwert.
- Geöffnete Anhänge einer E-Mail liegen vorübergehend im Datenordner und werden beim Beenden und beim nächsten Start gelöscht.

## Alles entfernen

Programm deinstallieren und danach den Datenordner löschen: `%APPDATA%\backsAIde Home` (Windows), `~/.config/backsAIde Home` (Linux), `~/Library/Application Support/backsAIde Home` (Mac). Deine Notizen und Sicherungen löschst nur du selbst.
