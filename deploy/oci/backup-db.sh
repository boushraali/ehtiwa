#!/usr/bin/env bash
# Daily logical backup: pg_dump → /opt/ehtiwa/backups (keeps 7) → PRIVATE Object Storage bucket.
# Install once with:  (crontab -l 2>/dev/null; echo "15 2 * * * bash /opt/ehtiwa/app/deploy/oci/backup-db.sh >> /opt/ehtiwa/backup.log 2>&1") | crontab -
# Restore:            see README → "الاستعادة من نسخة احتياطية"
set -euo pipefail
cd /opt/ehtiwa/app
COMPOSE=(docker compose --env-file /opt/ehtiwa/compose.env -f deploy/oci/docker-compose.prod.yml)
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
FILE="ehtiwa-${STAMP}.dump"

umask 077
"${COMPOSE[@]}" exec -T db pg_dump -U postgres --format=custom --no-owner ehtiwa > "/opt/ehtiwa/backups/${FILE}"
ls -1t /opt/ehtiwa/backups/ehtiwa-*.dump | tail -n +8 | xargs -r rm -f

set -a; source /opt/ehtiwa/backup.env; set +a
AWSCONF=$(mktemp); printf '[default]\ns3 =\n  addressing_style = path\n' > "$AWSCONF"
docker run --rm --env-file /opt/ehtiwa/backup.env -e AWS_CONFIG_FILE=/aws/config \
  -v "$AWSCONF":/aws/config:ro -v /opt/ehtiwa/backups:/backups:ro amazon/aws-cli \
  s3 cp "/backups/${FILE}" "s3://${BACKUP_BUCKET}/db/${FILE}" --endpoint-url "$S3_ENDPOINT"
rm -f "$AWSCONF"
echo "$(date -u +%FT%TZ) backup ${FILE} ok"
