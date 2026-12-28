#!/usr/bin/env bash
# Deploy the course repo's main to the live site: https://kitzur-hub.pages.dev
#   bash deploy/azure/deploy.sh
# Needs `gh` signed in and SSH access to the VM. Uses GitHub, not your local files. Safe to run again.
set -euo pipefail

SOURCE_REPO="EASS-PART-A-2026-X/kitzur-hub"
# Cloudflare Pages builds from this personal fork. Never commit to it: it only mirrors main.
DEPLOY_REPO="GitamShimoni/kitzur-hub-fork"
VM_HOST="kitzur-hub.denmarkeast.cloudapp.azure.com"
VM_USER="azureuser"
SITE_URL="https://kitzur-hub.pages.dev"
PAGES_CHECK="Cloudflare Pages"
SSH_TIMEOUT_SECONDS=15
CURL_TIMEOUT_SECONDS=20
# A Pages build takes about a minute; wait up to 5 before giving up.
PAGES_POLL_SECONDS="${PAGES_POLL_SECONDS:-10}"
PAGES_POLLS=30

fail() {
  echo "Deploy stopped: $*" >&2
  exit 1
}

echo "1/4 Checking main"
sha="$(gh api "repos/$SOURCE_REPO/commits/main" --jq .sha)"
ci="$(gh run list -R "$SOURCE_REPO" --workflow ci.yml --branch main --commit "$sha" --limit 1 \
  --json status,conclusion --jq '.[0] | "\(.status) \(.conclusion)"')"
[[ "$ci" == "completed success" ]] ||
  fail "CI on main ${sha:0:7} is not green (${ci:-no run}). Nothing changed."

# The VM goes first: if it fails, visitors keep the old frontend instead of a new one that calls
# API routes the backend does not have yet.
echo "2/4 Updating the VM to ${sha:0:7} (a few minutes)"
ssh -o ConnectTimeout="$SSH_TIMEOUT_SECONDS" "$VM_USER@$VM_HOST" bash -s -- "$sha" "$VM_HOST" <<'REMOTE' ||
set -euo pipefail
sha="$1" host="$2" log="$HOME/setup.log"
cd "$HOME/kitzur-hub"
sudo bash deploy/azure/backup.sh </dev/null
git fetch --quiet origin main
git merge --quiet --ff-only "$sha"
[ "$(git rev-parse HEAD)" = "$sha" ] || { echo "The VM is not on $sha" >&2; exit 1; }
# setup-vm.sh prints PROXY_SECRET, so its output stays in a private file on the VM.
touch "$log" && chmod 600 "$log"
bash deploy/azure/setup-vm.sh "$host" >"$log" 2>&1 </dev/null ||
  { grep -v PROXY_SECRET "$log" | tail -n 20 >&2; exit 1; }
REMOTE
  fail "the VM update failed; the frontend was not changed. If SSH timed out, your IP address
probably changed: Azure portal > kitzur-hub > Networking > SSH rule > Source = My IP address."

echo "3/4 Syncing $DEPLOY_REPO"
gh repo sync "$DEPLOY_REPO" --source "$SOURCE_REPO" --branch main
fork_sha="$(gh api "repos/$DEPLOY_REPO/commits/main" --jq .sha)"
[[ "$fork_sha" == "$sha" ]] ||
  fail "main moved to ${fork_sha:0:7} during the deploy, so the VM is behind. Run this again."

echo "4/4 Waiting for Cloudflare Pages"
pages=""
for ((i = 0; i < PAGES_POLLS; i++)); do
  pages="$(gh api "repos/$DEPLOY_REPO/commits/$sha/check-runs" \
    --jq ".check_runs[] | select(.name == \"$PAGES_CHECK\") | \"\(.status) \(.conclusion)\"")"
  [[ "$pages" == completed* ]] && break
  sleep "$PAGES_POLL_SECONDS"
done
[[ "$pages" == "completed success" ]] ||
  fail "the Pages build is not green (${pages:-no build}). See the Cloudflare dashboard."

# Through the proxy, so this also proves PROXY_SECRET matches on both sides.
curl -fsS --max-time "$CURL_TIMEOUT_SECONDS" -o /dev/null "$SITE_URL/api/courses" ||
  fail "the site cannot reach the API. Check PROXY_SECRET in Cloudflare Pages."
echo "Deployed ${sha:0:7}: $SITE_URL"
