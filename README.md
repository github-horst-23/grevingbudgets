# GrevingBudgets

Installierbare Web-App für virtuelle Familienbudgets – im gemeinsamen Design der GrevingApps.

Eltern verwalten pro Kind eigene Budgets, beispielsweise für Kleidung oder Auswärtsessen. Töchter sehen ihre verfügbaren Beträge und Buchungen. Die App führt keine echten Geldtransaktionen aus.

## Funktionen

- Beliebige Budgets pro Kind mit monatlich festgelegten Zuflüssen.
- Einnahmen und Ausgaben mit Datum und optionaler Notiz erfassen, bearbeiten und löschen.
- Restguthaben wird in den nächsten Monat übertragen.
- Erste monatliche Gutschrift beim Festlegen des Betrags; spätere Betragsänderungen gelten ab dem Folgemonat.
- Automatische Monatsgutschriften über Supabase Cron, einschließlich Nachholung fehlender Monate und Schutz vor Doppelbuchungen.
- Eltern mit Schreibzugriff auf beide Kinderprofile; Töchter mit Lesezugriff auf das eigene Profil.
- Neun Farbschemata, Hell-/Dunkelmodus, Schriftgröße, Darstellungsdichte und wählbarer Startbereich.
- Installation als PWA, manuelle Synchronisierung und Update-Hinweis mit „Jetzt aktualisieren“ und „Später“.

## Auf GitHub Pages veröffentlichen

Die App benötigt keinen Build-Schritt.

1. Das Paket **GrevingBudgets-GitHub-Pages.zip** entpacken.
2. Den Inhalt in das GitHub-Repository hochladen. `index.html` muss direkt auf der obersten Repository-Ebene liegen. Den Ordner `icons/` ebenfalls übernehmen.
3. Unter **Einstellungen → Pages → Build and deployment** die Quelle **Deploy from a branch** auswählen.
4. Branch **main** und Ordner **/(root)** wählen und speichern.
5. Nach erfolgreicher Veröffentlichung die von GitHub angezeigte HTTPS-Adresse öffnen.

Bei dieser Paketvariante liegen die Web-Dateien direkt im Repository:

```text
index.html
app.js
config.js
styles.css
sw.js
manifest.webmanifest
icons/
README.md
```

Das vollständige Quellpaket **GrevingBudgets-PWA.zip** enthält zusätzlich die SQL-Skripte unter `supabase/` und einen GitHub-Actions-Workflow. Wenn du stattdessen dieses vollständige Paket verwendest, liegt die Web-App unter `site/`. Wähle dann **GitHub Actions** als Pages-Quelle; der enthaltene Workflow veröffentlicht `site/`.

## Supabase einrichten

GrevingBudgets verwendet bestehende Supabase-Auth-Konten. Die öffentliche Projektkonfiguration steht in `config.js` beziehungsweise im vollständigen Quellpaket unter `site/config.js`.

Die SQL-Skripte sind im vollständigen Quellpaket enthalten. Führe sie im SQL Editor des vorgesehenen Supabase-Projekts als `postgres` aus:

| Skript | Zweck |
| --- | --- |
| `supabase/01-einrichtung.sql` | Erstinstallation: Tabellen, App-Funktionen, Kontozuordnung, Budgets und Monatsjob |
| `supabase/02-pruefen.sql` | Kontozuordnung, Budgets, Funktionsrechte und Jobstatus prüfen |
| `supabase/03-gutschriften-pruefen.sql` | Nach Einstellung der Beträge die Monatsgutschriften prüfen; der Test wird zurückgerollt |

**Die Erstinstallation nur einmal ausführen.** Falls das Schema `greving_budgets` bereits existiert, zunächst mit dem Prüfskript den vorhandenen Stand kontrollieren. Die einzelnen Migrations- und Setup-Dateien sind Alternativen zur Gesamteinrichtung und werden nicht zusätzlich benötigt.

Die enthaltene Kontozuordnung ist für die bestehende Familie vorbereitet. Bei Verwendung in einem anderen Supabase-Projekt müssen die Konten in den Setup-Skripten vor der Ausführung angepasst werden.

Die Zugriffskontrolle erfolgt serverseitig über die App-Funktionen. Die Budgettabellen liegen im eigenen Schema `greving_budgets`; direkter Zugriff aus der App ist gesperrt.

**Nur öffentliche Publishable Keys gehören in die Web-Konfiguration.** Datenbankpasswörter, Service-Role-Keys und andere administrative Zugangsdaten gehören nicht ins Repository.

## Erste Verwendung

1. Mit einem zugeordneten Elternkonto anmelden.
2. Das gewünschte Kind und Budget auswählen.
3. Unter **Bearbeiten** den monatlichen Zufluss festlegen. Der erste Betrag wird sofort für den laufenden Monat gutgeschrieben.
4. Über **+ Buchung** eine Einnahme oder Ausgabe eintragen.
5. Anschließend den Lesezugriff mit den Tochterkonten prüfen.

Der Monatsjob prüft alle 15 Minuten auf fehlende Gutschriften. Der maßgebliche Monatswechsel richtet sich nach **Europe/Berlin**. Automatische Gutschriften bleiben im Verlauf erhalten; Korrekturen erfolgen über separate manuelle Buchungen.

## Navigation und Darstellung

- Das Kontokästchen und der App-Name führen zur Budget-Startseite.
- Über den Menübutton erreichst du **Budgets** und **Einstellungen**. Auf dem Smartphone schwebt der Menübutton unten rechts.
- In **Einstellungen** findest du Personalisierung, Anmeldung, Synchronisierung und Abmelden.
- Darstellungsoptionen und ein optional angepasster Vorname werden lokal auf dem jeweiligen Gerät gespeichert.

## Lokale Vorschau

Für das Pages-Paket im entpackten Ordner ausführen:

```sh
python3 -m http.server 8080
```

Für das vollständige Quellpaket im Projektordner ausführen:

```sh
python3 -m http.server 8080 --directory site
```

Öffne anschließend [localhost:8080/?demo](http://localhost:8080/?demo). Die Vorschau bietet Eltern- und Tochteransicht mit Beispieldaten. Änderungen an Demodaten bleiben im lokalen Browser und werden nicht an Supabase übertragen.

## Als App installieren

Die veröffentlichte HTTPS-Seite öffnen und den Installationsbutton beziehungsweise die Installationsfunktion des Browsers verwenden. Auf iPhone und iPad in Safari **Teilen → Zum Home-Bildschirm hinzufügen** wählen.

Die App-Oberfläche ist offline verfügbar. Anmeldung, echte Budgetdaten und Änderungen benötigen eine Internetverbindung.

## Updates und eigene App-ID

Bei Änderungen an der Web-App die Cache-Version in `sw.js` erhöhen und die aktualisierten Dateien veröffentlichen. Die App bietet eine neue Version über den Update-Hinweis an.

GrevingBudgets hat die Manifest-ID `/?app=grevingbudgets`, eigene Speicher- und Sitzungsschlüssel unter `grevingbudgets.*` und einen eigenen Service-Worker-Cache. Die Browser-Identität ist an die jeweilige Origin gebunden. Nach einer Änderung der App-ID eine zuvor installierte Vorabversion entfernen und neu installieren.

## Smartphone-Darstellung

Die mobile Ansicht wurde bei 384 × 832 CSS-Pixeln für das Galaxy S24 FE geprüft. Bei Standardschrift stehen zwei Budgetkarten nebeneinander; mit größerer Schrift wechseln sie auf schmalen Geräten untereinander. Buchungsaktionen und Eingabefelder haben große Touchflächen. Buchungen zeigen ihre Beträge in einer eigenen Zeile. Dialoge passen sich der verfügbaren Bildschirmhöhe an und lassen sich bei eingeblendeter Tastatur scrollen. Die reale Tastatur und Browserleisten können je nach Gerät und Einstellungen abweichen.

## Monatsbudget anpassen

Eltern öffnen im gewünschten Budget **Monatsbudget anpassen**, ändern den Eurobetrag und speichern. Der Dialog nennt das Wirksamkeitsdatum: Änderungen gelten ab dem nächsten Monatsersten. Bereits gebuchte Zuflüsse bleiben erhalten. Töchter sehen keine Bearbeitungs- oder Buchungsaktionen; Schreibzugriffe erfordern auch serverseitig die Elternrolle.

Das vollständige Quellpaket enthält `supabase/04-anfangsstaende.sql`: Es nimmt vier Anfangsstände entgegen und setzt für beide Kinder Kleidung auf 70 Euro und Auswärts essen auf 15 Euro ab dem nächsten Monatsersten. Vor Ausführung die vier NULL-Platzhalter durch Eurobeträge ersetzen. Die Anfangsstände werden als separate Buchungen zum vorhandenen Guthaben addiert.

## Passwort für alle GrevingApps ändern

Unter **Einstellungen → Passwort ändern** können angemeldete Nutzer ihr eigenes Kontopasswort ändern. Aktuelles Passwort, neues Passwort mit mindestens acht Zeichen und die Wiederholung eingeben. Zusätzliche Passwortregeln prüft Supabase. Falls eine zusätzliche Bestätigung erforderlich ist, kann über den eingeblendeten Button ein Code angefordert und eingegeben werden.

Die Änderung erfolgt direkt am gemeinsamen Supabase-Auth-Konto. Das neue Passwort gilt für alle GrevingApps, die dasselbe Supabase-Projekt und dasselbe Konto verwenden. In anderen Apps kann anschließend eine erneute Anmeldung erforderlich sein. Es wird kein eigenes Passwort pro App gespeichert. Budgetrechte ändern sich nicht; auch Töchter können ihr eigenes Passwort ändern, ohne Schreibzugriff auf Budgets zu erhalten.

Das Formular wird nur bei echter Anmeldung angezeigt, nicht in der Demo. Passwörter werden nicht in lokalen Einstellungen oder Budgettabellen gespeichert. Eine SQL-Migration ist für diese Funktion nicht erforderlich.

Die Auth-Aufrufe verwenden ausschließlich die Sitzung des angemeldeten Kontos und den öffentlichen Projektschlüssel. Die Tests unter `tests/password-change.test.cjs` im vollständigen Quellpaket simulieren Serverantworten; sie ändern keine echten Konten.

Technische Referenz: [Supabase Passwortsicherheit](https://supabase.com/docs/guides/auth/password-security).
