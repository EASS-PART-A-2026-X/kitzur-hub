# Kitzur Hub on an Azure for Students VM

Frontend on Cloudflare Pages, backend + AI service on one small Azure VM, using the repo's own
`compose.yaml` plus `deploy/azure/compose.azure.yaml`. Caddy on the VM gives HTTPS, and only
requests from the Pages proxy (secret header) reach the API.

Live site: https://kitzur-hub.pages.dev. To deploy the latest `main`, see "Day to day".

## Files
- `deploy/azure/compose.azure.yaml`: skips the nginx frontend, adds Caddy on ports 80/443.
- `deploy/azure/Caddyfile`: HTTPS, secret-header check, 6 MB body cap, SSE without buffering.
- `deploy/azure/setup-vm.sh`: installs Docker, adds 2 GB swap, writes `.env`, starts the stack, daily backup.
- `deploy/azure/deploy.sh`: deploys the course repo's `main` to the VM and Cloudflare Pages.
- `deploy/azure/backup.sh`: online SQLite backup into the data volume, keeps 7.
- `frontend/functions/api/[[path]].js`: Pages proxy `/api/*` -> the VM, with the secret header.
- `frontend/public/_headers`: basic security headers.

## 1. Azure account
Sign up at https://azure.microsoft.com/free/students with your university email
(or "Sign in with GitHub" if it isn't recognised). No credit card.

## 2. Create the VM (portal: Virtual machines > Create)
- Image: Ubuntu Server 24.04 LTS (x64).
- Size: **B2ats v2** (free 750 h/month); B1s if B2ats v2 isn't offered. Not B2pts v2 (Arm).
- Region: Denmark East. On 2026-12-26 the student subscription allowed only five regions, and
  Israel Central did not offer the free x64 sizes. Yours may differ: check Policy > Assignments.
- Authentication: SSH public key. Username e.g. `azureuser`.
- Inbound ports: SSH (22), HTTP (80), HTTPS (443).
- Disks: OS disk type **Standard SSD**.
- Management: leave auto-shutdown **off**.
- After it's created: Networking > the SSH rule > Source = My IP address.
- Public IP address > Configuration > **DNS name label** `kitzur-hub` (or any free name).
  Your host is then `kitzur-hub.<region>.cloudapp.azure.com`.

The disk and public IP are not in the free list; they come out of the $100 credit
(a few dollars a month, estimate). No card is on file, so nothing is billed to you.

## 3. Start the backend
```bash
ssh azureuser@kitzur-hub.<region>.cloudapp.azure.com
git clone https://github.com/EASS-PART-A-2026-X/kitzur-hub.git
cd kitzur-hub
bash deploy/azure/setup-vm.sh kitzur-hub.<region>.cloudapp.azure.com
```
The first build takes a few minutes. The script prints `BACKEND_ORIGIN` and `PROXY_SECRET`.

Real AI answers: edit `.env` (`nano .env`), set
`AI_MODEL=openrouter:meta/muse-ember-1.1` (the model the recorded evals passed on) and
`OPENROUTER_API_KEY=...`, then run the script again.
Set a credit limit on the OpenRouter key first, since the whole class uses it.

Check: `curl https://kitzur-hub.<region>.cloudapp.azure.com/health` -> 200.

## 4. Cloudflare Pages
- Connect it to the personal fork `GitamShimoni/kitzur-hub-fork`, production branch `main`. The
  Cloudflare GitHub app is not approved on the course organization, so Pages cannot read the
  course repo. The fork only mirrors `main`: never commit to it.
- Root directory `frontend`, build `npm run build`, output `dist`.
- Environment variables (Production): `NODE_VERSION=22`,
  `BACKEND_ORIGIN=https://kitzur-hub.<region>.cloudapp.azure.com`,
  `PROXY_SECRET=<value the script printed>` (mark it as a secret / Encrypt).
- Redeploy after setting them. Share the `*.pages.dev` URL with the class.

## Day to day
- Deploy new code, from your computer, after merging to `main`: `bash deploy/azure/deploy.sh`.
  It needs `gh` signed in and SSH access to the VM. It stops unless CI on `main` is green, backs up
  the database, updates the VM, syncs the fork (which starts the Pages build) and checks the site.
  Merging alone deploys nothing.
- SSH times out: your IP address changed. Set the SSH rule's source to My IP address again.
- After changing `.env` on the VM: `bash deploy/azure/setup-vm.sh <host>` there.
- Logs: `sudo docker compose -f compose.yaml -f deploy/azure/compose.azure.yaml logs -f backend`.
- Backups: daily at 03:30 UTC into `/app/data/backups` on the data volume (last 7).
  Same disk as the database, so copy one off now and then:
  `sudo docker cp kitzur-hub-backend-1:/app/data/backups/. ~/backups/` then `scp` it home.
- Restore a backup:
  ```bash
  C="sudo docker compose -f compose.yaml -f deploy/azure/compose.azure.yaml"
  $C stop backend
  sudo docker run --rm -v kitzur-hub_backend-data:/data python:3.14-slim sh -c \
    "cp /data/backups/app-YYYYMMDD-HHMMSS.db /data/app.db && rm -f /data/app.db-wal /data/app.db-shm && chown 10001:10001 /data/app.db"
  $C start backend
  ```
- Log in to the Azure portal at least once every 90 days, or Azure may remove the VM.
- After the course: delete the resource group, so it stops using the credit.
