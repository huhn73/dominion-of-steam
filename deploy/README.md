# Betrieb

Produktion läuft auf einem Linux-Server mit Docker. Caddy übernimmt https mit Let's Encrypt, die App kommt als Image aus der GitHub Container Registry (GHCR), Postgres und Uploads liegen in Docker-Volumes, ein Backup-Container schreibt täglich Dumps. Jeder Push auf `main` läuft durch `.github/workflows/deploy.yml`: Tests, Image bauen, per SSH auf dem Server aktualisieren.

```
Browser ──https──▶ caddy:443 ──▶ app:3000 ──▶ db:5432
                                   │              ▲
                                   ▼              │ pg_dump täglich
                               uploads         backup ──▶ db_backups ──▶ offsite
```

Dateien in diesem Ordner:

| Datei                | Zweck                                                                     |
| -------------------- | ------------------------------------------------------------------------- |
| `docker-compose.yml` | Dienste caddy, db, app, backup, offsite; liegt unter `/opt/dominion/`     |
| `Caddyfile`          | Reverse-Proxy mit Zertifikat für `DOMAIN`                                 |
| `.env.example`       | Vorlage für `/opt/dominion/.env`                                          |
| `backup.env.example` | Vorlage für `/opt/dominion/backup.env` (Ziel und Schlüssel der Sicherung) |
| `offsite-backup.sh`  | Sichert Dump, Uploads und `.env` verschlüsselt außer Haus (restic)        |

## 1. Server

Ein kleiner VPS reicht (2 vCPU x86, 4 GB RAM, Debian 13 oder Ubuntu 24.04), mit IPv4. Vor Docker den Zugang absichern: eigener Benutzer mit SSH-Key, Passwort- und Root-Login aus, Firewall nur für 22, 80 und 443 (tcp, 443 auch udp), automatische Sicherheitsupdates, fail2ban. Als root, nachdem der Key-Login des eigenen Benutzers funktioniert (zweite Sitzung offen lassen):

```bash
apt install -y ufw fail2ban unattended-upgrades

# SSH: nur Schlüssel, kein root
cat > /etc/ssh/sshd_config.d/10-hardening.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
AllowUsers dominion
LogLevel VERBOSE
EOF
sshd -t && systemctl reload ssh

# Firewall
ufw default deny incoming && ufw default allow outgoing
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
ufw enable

# fail2ban für SSH (auf Debian 13 über das Journal); die Sperrzeit steigt bei Wiederholung,
# Wiederholungstäter (recidive) bleiben eine Woche gesperrt
cat > /etc/fail2ban/jail.d/sshd.local <<'EOF'
[DEFAULT]
bantime = 1h
bantime.increment = true
bantime.maxtime = 1w

[sshd]
enabled = true
backend = systemd
maxretry = 5

[recidive]
enabled = true
logpath = /var/log/fail2ban.log
bantime = 1w
findtime = 1d
maxretry = 5
EOF
systemctl restart fail2ban

# Sicherheitsupdates täglich, auch für Docker aus dessen eigenem Repository
dpkg-reconfigure -f noninteractive unattended-upgrades
cat > /etc/apt/apt.conf.d/52unattended-upgrades-docker <<'EOF'
Unattended-Upgrade::Origins-Pattern {
        "origin=Docker,label=Docker CE,codename=${distro_codename}";
};
EOF
apt install -y needrestart apt-listchanges

# Kernel: keine ICMP-Redirects senden, verdächtige Pakete protokollieren
cat > /etc/sysctl.d/90-hardening.conf <<'EOF'
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.default.send_redirects = 0
net.ipv4.conf.all.log_martians = 1
net.ipv4.conf.default.log_martians = 1
kernel.kptr_restrict = 1
EOF
sysctl --system
```

Ein Docker-Update über unattended-upgrades startet die Container kurz neu (`restart: unless-stopped`).

Docker veröffentlicht Ports an der Firewall (ufw) vorbei. In `docker-compose.yml` hat deshalb nur Caddy ein Port-Mapping; Postgres und App sind nur im Compose-Netz erreichbar. Alle Dienste laufen mit `no-new-privileges` und rotierten Logs (je 3 × 10 MB).

Die Gruppe `docker` ist gleichwertig zu root. Der Deploy-Key aus GitHub Actions meldet sich als dieser Benutzer an. Wer das trennen will, legt einen eigenen Deploy-Benutzer ohne `sudo` an, der nur in `docker` ist, und nimmt den Benutzer der täglichen Arbeit aus `docker` heraus.

Docker installieren (`curl -fsSL https://get.docker.com | sudo sh`), den Benutzer in die Gruppe `docker` aufnehmen, dann den Anwendungsordner anlegen:

```bash
sudo mkdir -p /opt/dominion && sudo chown -R "$USER": /opt/dominion
cd /opt/dominion
# docker-compose.yml, Caddyfile, .env.example, backup.env.example, offsite-backup.sh aus deploy/ hierher kopieren
cp .env.example .env
openssl rand -hex 24     # als POSTGRES_PASSWORD eintragen
nano .env
chmod 600 .env
```

Nach dem fertigen Setup einen Snapshot beim Hoster anlegen, falls er das anbietet.

## 2. DNS

Ein `A`-Record (optional `AAAA`) für `DOMAIN` zeigt auf den Server. Caddy holt das Zertifikat selbst; ein vorgeschalteter Proxy (etwa Cloudflare mit orangener Wolke) muss dafür aus sein.

## 3. E-Mail

Der Server verschickt Mails (Bestätigung, Passwort vergessen, Benachrichtigungen) über einen beliebigen SMTP-Anbieter. Die Absender-Domain beim Anbieter verifizieren und SPF, DKIM und DMARC als DNS-Einträge anlegen, sonst landen die Mails im Spam. In `.env`:

```
SMTP_URL=smtps://BENUTZER:PASSWORT@smtp.example.org:465
MAIL_FROM=Dominion of Steam <noreply@example.org>
SUPPORT_EMAIL=kontakt@example.org
```

Sonderzeichen in Benutzer und Passwort URL-kodiert (`@` → `%40`, `#` → `%23`, `/` → `%2F`). Ohne `SMTP_URL` verschickt der Server keine Mails, der Rest läuft weiter.

## 4. GitHub Actions

1. Deploy-Key erzeugen (lokal): `ssh-keygen -t ed25519 -f dominion-deploy -C deploy@dominion -N ''`.
2. `dominion-deploy.pub` auf dem Server an `~/.ssh/authorized_keys` des Deploy-Benutzers anhängen.
3. Im Repo unter Settings → Secrets and variables → Actions drei Secrets anlegen: `DEPLOY_HOST` (IP oder Hostname), `DEPLOY_USER`, `DEPLOY_SSH_KEY` (Inhalt von `dominion-deploy`, der private Schlüssel).
4. Settings → Environments → `production` anlegen (ohne weitere Regeln; das Environment zeigt die Deploys im Repo an).
5. Ersten Lauf starten: Push auf `main` oder Actions → Deploy → „Run workflow“.
6. Das Image muss für den Server abrufbar sein: Bei einem öffentlichen Repository ist das GHCR-Paket öffentlich, sonst unter Packages → Package settings auf Public stellen oder auf dem Server `docker login ghcr.io` mit einem Token (`read:packages`).

Der Workflow baut `ghcr.io/<owner>/dominion-of-steam` mit den Tags `latest` und `sha-<kurz>` und führt auf dem Server aus:

```bash
cd /opt/dominion && docker compose pull app && docker compose up -d --remove-orphans && docker image prune -f
```

Migrationen laufen beim Start der App (`runMigrations` in `apps/server/src/index.ts`), ein separater Schritt ist nicht nötig.

## 5. Impressum und Datenschutz

Name, Anschrift und E-Mail des Anbieters stehen nicht im Repository. Der Image-Build liest sie aus Repository-Variablen (Settings → Secrets and variables → Actions → Variables), `apps/web/src/pages/rechtliches/anbieter.ts` setzt sie ein; fehlt ein Wert, zeigen Impressum und Datenschutz Platzhalter:

```bash
gh variable set ANBIETER_NAME --body 'Vorname Nachname'
gh variable set ANBIETER_STRASSE --body 'Straße Hausnummer'
gh variable set ANBIETER_ORT --body 'PLZ Ort'
gh variable set ANBIETER_LAND --body 'Deutschland'
gh variable set ANBIETER_EMAIL --body 'kontakt@example.org'
```

Lokal dieselben Werte als `VITE_ANBIETER_*` in `apps/web/.env.local` (nicht versioniert). Vor dem ersten öffentlichen Start außerdem `STAND` in `anbieter.ts` prüfen und die Datenschutzerklärung (`DatenschutzPage.tsx`) an den eigenen Betrieb anpassen: Hosting-Anbieter, Mail-Dienstleister, Backup-Fristen (`BACKUP_KEEP_*` in `docker-compose.yml`). Geänderte Variablen wirken erst mit dem nächsten Build (Actions → Deploy → „Run workflow“).

## 6. Erststart

```bash
cd /opt/dominion
docker compose up -d
docker compose logs -f app      # bis "Server listening at http://0.0.0.0:3000"
docker compose logs caddy       # "certificate obtained successfully"
curl -I https://<DOMAIN>/api/health
```

Das Volume für die Datenbank-Dumps gehört nach dem ersten Start root, der Backup-Container schreibt aber als `postgres` (UID 999) und startet sonst ständig neu („BACKUP_DIR points to a file or folder with insufficient permissions“). Einmalig:

```bash
docker run --rm -v dominion_db_backups:/backups alpine chown -R 999:999 /backups
docker compose restart backup
docker compose exec backup /backup.sh   # erster Dump zur Probe
```

Die App läuft im Container als `node` (UID 1000). Ein Upload-Volume aus der Zeit davor gehört noch root; einmalig vor dem Deploy:

```bash
docker run --rm -v dominion_uploads:/uploads alpine chown -R 1000:1000 /uploads
```

Dann im Browser registrieren. Es gibt in Produktion keine Dev-Konten und keine Demo-Partie (`DEV_TOOLS` ist aus).

Die eigene Adresse in `.env` als `ADMIN_EMAILS=…` eintragen (kommagetrennt für mehrere) und `docker compose up -d app` ausführen. Dann erscheint im Benutzermenü „Verwaltung“ mit der Nutzungsübersicht unter `/admin`: Konten, Partien, Verlauf über 7/30/90 Tage, ohne E-Mail-Adressen.

## Prüfen

- `https://<DOMAIN>` lädt mit gültigem Zertifikat, `http://` leitet um.
- Cookie `dos_session` in den Entwicklerwerkzeugen: `Secure`, `HttpOnly`, `SameSite=Lax`. Fehlt `Secure`, ist `TRUST_PROXY=true` nicht gesetzt.
- E-Mail-Adresse im Profil ändern: Die Bestätigungsmail kommt vom `MAIL_FROM`-Absender, in den Kopfzeilen `spf=pass` und `dkim=pass`.
- Push im Lobby-Banner aktivieren, Einladung von einem zweiten Konto: Benachrichtigung kommt an.
- Profilbild hochladen: Der Zuschnitt-Dialog öffnet sich, danach liegt im Upload-Volume eine `.webp` mit 256×256 (sharp im Image). Beim Start rechnet der Server ältere Avatare um und löscht verwaiste Dateien; das Log meldet dann „Avatare: … umgerechnet, … gelöscht“.
- Von außen: `nmap -p 22,80,443,5432,3000 <DOMAIN>` zeigt nur 22, 80 und 443 offen.
- `ssh -o PreferredAuthentications=none nobody@<DOMAIN>` nennt nur `publickey`.
- `curl -sI https://<DOMAIN>` zeigt `strict-transport-security`, `x-content-type-options`, `x-frame-options`, `referrer-policy` und die Content-Security-Policy aus dem `Caddyfile`, aber keinen `server`-Header. Die Bewertung bei [Mozilla Observatory](https://developer.mozilla.org/en-US/observatory) und [SSL Labs](https://www.ssllabs.com/ssltest/) sollte mindestens A sein.
- Content-Security-Policy: Vor einer Änderung (neue externe Quelle, Inline-Skript) den Header im `Caddyfile` vorübergehend in `Content-Security-Policy-Report-Only` umbenennen, das Spiel einmal durchklicken (Anmeldung, Lobby, Partie mit Ton, Push aktivieren) und die Browser-Konsole auf CSP-Meldungen prüfen. Die App braucht keine Inline-Skripte (`public/theme-init.js`).
- Änderungen an `Caddyfile` oder `docker-compose.yml` kommen nicht über den Deploy-Workflow auf den Server. Sie per `scp` nach `/opt/dominion/` kopieren und `docker compose up -d` ausführen; Caddy liest nur die Caddyfile neu mit `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`.

## Backups

**Datenbank:** Der Dienst `backup` schreibt täglich einen komprimierten Dump ins Volume `db_backups` (`/backups/daily`, `weekly`, `monthly`; 7 Tage, 4 Wochen, 6 Monate). Anzeigen:

```bash
docker compose exec backup ls -la /backups/daily
```

**Außer Haus:** Der Dienst `offsite` sichert nachts den neuesten Dump, das Upload-Volume und die `.env` mit restic: auf dem Server verschlüsselt, dedupliziert, mit eigener Historie.

| Stufe     | Was                                           | Wo                              | Aufbewahrung                 |
| --------- | --------------------------------------------- | ------------------------------- | ---------------------------- |
| `backup`  | täglicher Dump                                | Volume `db_backups`             | 7 Tage / 4 Wochen / 6 Monate |
| `offsite` | neuester Dump, Uploads, `.env`; 4:30 per Cron | rclone-Ziel, z. B. Google Drive | 7 Tage / 4 Wochen / 6 Monate |

Die Fristen stehen so in der Datenschutzerklärung (`DatenschutzPage.tsx`, `DatenschutzPageEn.tsx`), ebenso der Speicherort der Sicherung. Wer eins davon ändert, passt dort den Text und `STAND` an.

**Einrichten** (einmalig; `docker-compose.yml`, `backup.env.example` und `offsite-backup.sh` per `scp` nach `/opt/dominion/`):

```bash
cd /opt/dominion
cp backup.env.example backup.env
openssl rand -base64 33   # als RESTIC_PASSWORD eintragen und zusätzlich im Passwort-Manager ablegen
nano backup.env
chmod 600 backup.env
mkdir -p rclone restore
docker compose --profile tools build offsite
```

rclone-Ziel: `docker compose run --rm offsite rclone config`. Für Google Drive: Remote `gdrive`, Speicher `drive`, **eigene** `client_id` und `client_secret` ([Anleitung](https://rclone.org/drive/#making-your-own-client-id); die eingebaute ID teilen sich alle rclone-Nutzer, Google bremst sie regelmäßig), Scope `drive.file`, „Use web browser to automatically authenticate?“ `n` und den angezeigten `rclone authorize …` auf einem Rechner mit Browser ausführen. Andere Ziele (S3, Storage Box per SFTP …) gehen genauso, dann `RESTIC_REPOSITORY` in `backup.env` anpassen.

Sicherung anlegen und erster Lauf:

```bash
docker compose run --rm offsite restic -o rclone.timeout=5m init
./offsite-backup.sh
docker compose run --rm offsite restic -o rclone.timeout=5m snapshots
```

Cron des Deploy-Benutzers (`crontab -e`):

```
30 4 * * * /opt/dominion/offsite-backup.sh >> /opt/dominion/offsite.log 2>&1
```

Für eine Mail bei Fehlern `ALERT_CMD="…"` vor den Befehl setzen: Er bekommt den Betreff als Argument und den Text über stdin.

Wer die frühere Fassung eingerichtet hat: die Cron-Zeilen für `backup-uploads.sh` und das alte `offsite-backup.sh` entfernen und `/opt/dominion/backups` löschen, sobald die neue Sicherung läuft und einmal wiederhergestellt wurde.

**Snapshot:** Vor größeren Updates (Postgres-Major-Version, Ubuntu-Upgrade) einen Snapshot anlegen.

**Wiederherstellen** (Datenbank, Probe in einem Wegwerf-Container oder im Ernstfall gegen `db`):

```bash
docker compose stop app
docker compose exec backup sh -c 'zcat /backups/daily/dos-<datum>.sql.gz' > /tmp/restore.sql
docker compose exec -T db psql -U dos -c 'drop database dos; create database dos;' postgres
docker compose exec -T db psql -U dos dos < /tmp/restore.sql
docker compose start app
```

Aus der Sicherung außer Haus (auch wenn der Server verloren ist: neuen Server einrichten, `backup.env` und `rclone/rclone.conf` aus dem Passwort-Manager bzw. neu anlegen):

```bash
docker compose run --rm offsite restic -o rclone.timeout=5m snapshots
docker compose run --rm offsite restic -o rclone.timeout=5m restore latest --target /restore
ls restore/data/db/last restore/data/uploads restore/data/config
```

Den neuesten Dump aus `restore/data/db/last/` wie oben mit `zcat` einspielen. Uploads zurück ins Volume: `docker run --rm -v dominion_uploads:/data -v /opt/dominion/restore/data/uploads:/src:ro alpine cp -a /src/. /data/`.

## Aufbau des Images

Das `Dockerfile` baut in drei Stufen: `build` installiert alle Abhängigkeiten, baut die Web-App mit Vite und bündelt den Server mit esbuild (`apps/server/build.mjs`, `@dos/shared` steckt im Bündel); `deps` installiert nur die Produktions-Abhängigkeiten des Servers; `runtime` enthält davon nur `node_modules`, `apps/server/dist` (Server und KI-Worker), die Migrationen in `apps/server/drizzle`, die gebaute Web-App und die `package.json` für die Version. Kein pnpm, kein TypeScript, keine Test- und Build-Werkzeuge; gestartet wird mit `node dist/index.js`. Lokal lässt sich das Bündel mit `pnpm --filter @dos/server build` und `pnpm --filter @dos/server start:prod` prüfen, Pfade zu Migrationen und Uploads löst `apps/server/src/paths.ts` für Quelle und Bündel gleich auf.

## Versionen und Releases

Die Version steht in `package.json` (alle Pakete tragen dieselbe) und wird mit einem Skript gesetzt:

```bash
pnpm release minor        # oder patch, major, 1.0.0
git commit -am "Version 0.10.0"
```

Beim Deploy liest der Workflow die Version. Gibt es noch keinen Tag `v0.10.0`, ist dieser Build das Release: Das Image bekommt zusätzlich den Tag `v0.10.0`, und nach erfolgreichem Deploy legt der Job `release` den Git-Tag und ein GitHub-Release mit automatisch erzeugten Notizen an. Jeder weitere Deploy ohne neue Version läuft als `0.10.0+abc1234`. Das Spiel zeigt die Version klein in der Fußzeile und unter der Anmeldekarte (Commit und Build-Datum im Tooltip), `/api/health` liefert `version` und `commit`:

```bash
curl -s https://<DOMAIN>/api/health    # {"ok":true,"version":"0.10.0","commit":"…"}
```

Lokal gebaute Stände heißen `0.10.0-dev`.

## Rollback

Tags der gebauten Images stehen auf der Package-Seite in GitHub. In `.env` `APP_TAG=v0.9.0` (Release) oder `APP_TAG=sha-abc1234` setzen, dann `docker compose up -d app`. Zurück auf `latest` genauso. Migrationen laufen nur vorwärts; ein Rollback über eine Migration hinweg braucht den Datenbank-Dump von davor.

## Alltag

```bash
docker compose ps                  # Zustand, Healthchecks
docker compose logs -f app         # Server-Log (Fastify, JSON)
docker compose logs -f caddy       # Zugriffe, Zertifikate
docker compose exec db psql -U dos # SQL-Konsole
df -h / && docker system df        # Platz
```

Updates von Caddy, Postgres (Minor) und Backup-Image: `docker compose pull && docker compose up -d`. Sicherheitsupdates des Systems spielt `unattended-upgrades` ein; ein Reboot nach Kernel-Updates startet alle Container wieder (`restart: unless-stopped`).

## Weitere Apps auf diesem Server

Caddy bedient auch andere Apps auf dem Server (derzeit Together unter `together.huhn73.de`). Jede App läuft in einem eigenen Ordner mit eigener Datenbank und hängt ihren Dienst an das externe Docker-Netz `proxy`; ihren Site-Block legt sie als `*.caddy` nach `/opt/dominion/sites/`, der `Caddyfile` lädt ihn per `import`. Einmalig: `docker network create proxy`. Nach einer neuen oder geänderten Site-Datei: `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`. Ohne Dateien in `sites/` warnt Caddy nur und läuft normal.
