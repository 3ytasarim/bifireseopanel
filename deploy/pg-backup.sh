#!/usr/bin/env bash
# Bifire SEO–GEO Control · günlük veritabanı yedeği (docs/BACKUP.md).
# cron: 30 4 * * * /var/www/bifire-seo-geo/deploy/pg-backup.sh >> /var/log/bifire-seo-geo-backup.log 2>&1
# Bağlantı adresi .env'deki DIRECT_URL'den okunur ve hiçbir yere yazılmaz.
set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/var/www/bifire-seo-geo}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/bifire-seo-geo}"
KEEP_DAILY="${KEEP_DAILY:-14}"   # gün
KEEP_WEEKLY="${KEEP_WEEKLY:-8}"  # hafta (pazar yedekleri)

URL="$(grep -E '^DIRECT_URL=' "$APP_DIR/.env" | head -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
[ -n "$URL" ] || { echo "$(date -Is) HATA: .env içinde DIRECT_URL yok"; exit 1; }

mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"
STAMP="$(date +%F)"
OUT="$BACKUP_DIR/daily/panel-$STAMP.dump"
TMP="$OUT.partial"

START=$(date +%s)
pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="$TMP" "$URL"
# Dosya okunabiliyor mu ve tablolar içinde mi: liste çıkmazsa yedek geçersiz sayılır.
TABLES=$(pg_restore --list "$TMP" | grep -c ' TABLE DATA ' || true)
[ "$TABLES" -gt 0 ] || { rm -f "$TMP"; echo "$(date -Is) HATA: yedek okunamadı"; exit 1; }
mv "$TMP" "$OUT"

# Pazar yedeği haftalık klasöre de kopyalanır.
[ "$(date +%u)" = "7" ] && cp "$OUT" "$BACKUP_DIR/weekly/"

find "$BACKUP_DIR/daily"  -name 'panel-*.dump' -mtime +"$KEEP_DAILY" -delete
find "$BACKUP_DIR/weekly" -name 'panel-*.dump' -mtime +"$((KEEP_WEEKLY * 7))" -delete

echo "$(date -Is) tamam: $(basename "$OUT") $(du -h "$OUT" | cut -f1) · $TABLES tablo · $(( $(date +%s) - START )) sn"
