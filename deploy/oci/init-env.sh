#!/usr/bin/env bash
# Creates the production env files ON THE VM (chmod 600). Database passwords and the session
# secret are generated randomly here and never leave the server. API keys are typed in silently.
#   bash init-env.sh            (refuses to overwrite existing files)
#   bash init-env.sh --force    (re-create; NOTE: changing DB passwords after first start
#                                requires updating them inside PostgreSQL too)
set -euo pipefail
DIR=/opt/ehtiwa
FILES=("$DIR/db.env" "$DIR/app.env" "$DIR/migrate.env" "$DIR/backup.env" "$DIR/compose.env")
if [[ "${1:-}" != "--force" ]]; then
  for f in "${FILES[@]}"; do [[ -e "$f" ]] && { echo "$f already exists. Use --force to recreate."; exit 1; }; done
fi

# Hex output only (URL-safe in connection strings); avoids pipes that break under pipefail.
gen() { openssl rand -hex "$1"; }

echo "Answer the questions below. Secret inputs are hidden."
read -rp "Public domain (e.g. ehtiwa.example.sa, or <IP-with-dashes>.sslip.io for a trial): " DOMAIN
read -rsp "GEMINI_API_KEY: " GEMINI_KEY; echo
read -rsp "OPENAI_API_KEY for text moderation (optional — Enter to skip): " OPENAI_KEY; echo
echo "--- OCI Object Storage (S3-compatible) ---"
read -rp "Region identifier (e.g. me-jeddah-1 or me-riyadh-1): " REGION
read -rp "Object Storage namespace (Tenancy details → Object storage namespace): " NAMESPACE
read -rp "PRIVATE photos bucket name [ehtiwa-photos]: " PHOTOS; PHOTOS=${PHOTOS:-ehtiwa-photos}
read -rp "PRIVATE backups bucket name [ehtiwa-backups]: " BACKUPS; BACKUPS=${BACKUPS:-ehtiwa-backups}
read -rp "Customer Secret Key — Access Key: " S3_ID
read -rsp "Customer Secret Key — Secret Key: " S3_SECRET; echo

PG_PW=$(gen 24); APP_PW=$(gen 24); SESSION=$(gen 48)
ENDPOINT="https://${NAMESPACE}.compat.objectstorage.${REGION}.oraclecloud.com"

umask 077
cat > "$DIR/db.env" <<EOF
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$PG_PW
POSTGRES_DB=ehtiwa
EOF

cat > "$DIR/app.env" <<EOF
APP_ORIGIN=https://$DOMAIN
DATABASE_URL=postgres://ehtiwa_app:$APP_PW@db:5432/ehtiwa
DATABASE_SSL=false
SESSION_SECRET=$SESSION
AI_PROVIDER=gemini
GEMINI_API_KEY=$GEMINI_KEY
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FALLBACK_MODEL=gemini-3.1-flash-lite
IMAGE_PROVIDER=gemini
GEMINI_IMAGE_MODEL=gemini-3.1-flash-lite-image
IMAGE_DAILY_LIMIT_PER_FAMILY=20
MODERATION_PROVIDER=openai
OPENAI_API_KEY=$OPENAI_KEY
OPENAI_MODERATION_MODEL=omni-moderation-latest
STORAGE_DRIVER=oci
OCI_S3_ENDPOINT=$ENDPOINT
OCI_S3_REGION=$REGION
OCI_S3_BUCKET=$PHOTOS
OCI_S3_ACCESS_KEY_ID=$S3_ID
OCI_S3_SECRET_ACCESS_KEY=$S3_SECRET
PHOTO_URL_TTL_SECONDS=300
PHOTO_MAX_MB=8
EOF

cat > "$DIR/migrate.env" <<EOF
DATABASE_ADMIN_URL=postgres://postgres:$PG_PW@db:5432/ehtiwa
DB_APP_PASSWORD=$APP_PW
DATABASE_SSL=false
EOF

cat > "$DIR/backup.env" <<EOF
AWS_ACCESS_KEY_ID=$S3_ID
AWS_SECRET_ACCESS_KEY=$S3_SECRET
AWS_DEFAULT_REGION=$REGION
AWS_REQUEST_CHECKSUM_CALCULATION=when_required
AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
S3_ENDPOINT=$ENDPOINT
BACKUP_BUCKET=$BACKUPS
EOF

cat > "$DIR/compose.env" <<EOF
APP_DOMAIN=$DOMAIN
APP_IMAGE_TAG=initial
EOF

chmod 600 "${FILES[@]}"
echo "Created ${FILES[*]} (values not printed)."
echo "Next: bash /opt/ehtiwa/app/deploy/oci/deploy.sh"
