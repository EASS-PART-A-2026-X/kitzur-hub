#!/usr/bin/env bash
# One-time setup of the Kitzur Hub backend on an Ubuntu 24.04 Azure VM. Safe to run again.
# Run from anywhere inside the cloned repo:
#   bash deploy/azure/setup-vm.sh <vm-dns-name>      e.g. kitzur-hub.israelcentral.cloudapp.azure.com
set -euo pipefail

SITE_HOST="${1:?usage: bash deploy/azure/setup-vm.sh <vm-dns-name>}"
cd "$(dirname "$0")/../.."
REPO_DIR="$PWD"
COMPOSE=(sudo docker compose -f compose.yaml -f deploy/azure/compose.azure.yaml)

# 1. Docker Engine and the Compose plugin, from Ubuntu's own packages.
if ! command -v docker >/dev/null 2>&1; then
  sudo apt-get update
  sudo apt-get install -y docker.io docker-compose-v2
  sudo systemctl enable --now docker
fi

# 2. 2 GB swap. The free VM sizes have 1 GiB RAM; the image builds and two Python processes need headroom.
if ! sudo swapon --show | grep -q '^/swapfile'; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# 3. .env: created from .env.example once; SITE_HOST and PROXY_SECRET added if missing.
[ -f .env ] || cp .env.example .env
chmod 600 .env
set_env() {  # set_env KEY VALUE: replace the line if present, append it otherwise.
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}
set_env SITE_HOST "$SITE_HOST"
grep -q '^PROXY_SECRET=.\+' .env || set_env PROXY_SECRET "$(openssl rand -hex 32)"

# 4. Build and start backend, ai-service and Caddy. Containers restart by themselves after a reboot.
"${COMPOSE[@]}" up -d --build --wait

# 5. Daily database backup at 03:30 UTC, keeping the last 7.
sudo tee /etc/cron.d/kitzur-backup >/dev/null <<CRON
30 3 * * * root cd "$REPO_DIR" && bash deploy/azure/backup.sh >> /var/log/kitzur-backup.log 2>&1
CRON

echo
echo "Kitzur Hub is up. Check: curl https://$SITE_HOST/health"
echo "Cloudflare Pages settings:"
echo "  BACKEND_ORIGIN = https://$SITE_HOST"
echo "  PROXY_SECRET   = $(grep '^PROXY_SECRET=' .env | cut -d= -f2-)"
grep -q '^AI_MODEL=test' .env && echo "Note: AI_MODEL is still 'test' (placeholder answers). Set AI_MODEL and OPENROUTER_API_KEY in .env, then run this script again."
exit 0
