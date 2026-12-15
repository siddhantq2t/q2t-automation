# Q2T Automation Teams Bot

Group-chat bot: **manual** suite runs (UAT / prod) + Adaptive Card results.  
Dashboard host also runs **prod all suites every 3 hours** when enabled.

## Architecture

```
Teams group chat  →  this bot (:3987)
                         │
                         ├─ POST http://10.212.125.210:8001/api/bot/trigger
                         │
Dashboard (:8001) ───────┴─ on finish POST bot /automation-callback
                         → Adaptive Card in same group chat
```

## 1) Deploy dashboard (`10.212.125.210:8001`)

On the automation host, `q2t-automation/.env` (or systemd Environment):

```bash
PORT=8001
HOST=0.0.0.0
DASHBOARD_PUBLIC_URL=http://10.212.125.210:8001
SCHEDULE_PROD_ALL_ENABLED=true
SCHEDULE_PROD_ALL_HOURS=1
SCHEDULE_PROD_ALL_RUN_ON_START=true   # prod all ~15s after boot, then every 1h
SCHEDULE_FAIL_RETRY_DELAYS_MS=300000,300000,600000  # fail→5m→5m→10m then Teams
# SCHEDULE_TIMEOUT_LADDER_MS=180000,360000,720000,900000  # 3→6→12→15 min
# Optional: also post to a channel webhook
# TEAMS_WEBHOOK_URL=...
# TEAMS_NOTIFY_ENABLED=true
```

```bash
cd q2t-automation
npm install
npm run dashboard:8001   # includes schedule ENABLED + RUN_ON_START + HOURS=3
```

Smoke:

```bash
curl -s http://10.212.125.210:8001/api/bot/help | head
curl -s -X POST http://10.212.125.210:8001/api/bot/trigger \
  -H 'Content-Type: application/json' \
  -d '{"message":"run uat int official"}'
```

## 2) Create Azure Bot (new — Q2T only)

1. Azure Portal → **Create** → **Azure Bot**  
2. Handle / display name e.g. `Q2T-Automation`  
3. Create new Microsoft App ID → note **App ID** + **App password**  
4. **Channels** → add **Microsoft Teams**  
5. **Configuration** → Messaging endpoint:

   ```text
   https://<public-host-or-tunnel>/api/messages
   ```

   If bot runs on the same LAN IP with a tunnel (cloudflared / nginx TLS):

   ```text
   https://your-tunnel.example/api/messages
   ```

   Teams **requires HTTPS** for the messaging endpoint. LAN `http://10.x` alone is not enough for Azure → bot; use tunnel or reverse proxy with TLS.

## 3) Run this bot

```bash
cd q2t-automation/teams-bot
cp .env.example .env
# fill MicrosoftAppId / MicrosoftAppPassword
# AUTOMATION_API_BASE_URL=http://10.212.125.210:8001
# AUTOMATION_CALLBACK_URL=http://<bot-host-ip>:3987/automation-callback
npm install
npm start
```

`AUTOMATION_CALLBACK_URL` must be reachable **from the dashboard host** (so if dashboard is `10.212.125.210` and bot is on another box, use that box’s IP).

## 4) Add bot to group chat

1. Teams → open **group chat**  
2. Add member → search bot name (`Q2T-Automation`) → Add  
3. @mention bot:

| Chat | Effect |
|------|--------|
| `@Q2T-Automation run prod all` | All curated suites, production |
| `@Q2T-Automation run uat flights` | All flight suites, UAT |
| `@Q2T-Automation run prod hotels` | All hotel suites, production |
| `@Q2T-Automation run prod dom flight` | Dom Official (Q2T) only |
| `@Q2T-Automation run uat int official` | Int Official (Mybiz) |
| `@Q2T-Automation help` | Phrase list |

## Safety

Production runs still use `prod-submit-guard` — **no Submit Request** on live bookings. Dom Official / personal pay peeks stop before pay.

## Schedule vs chat

| | |
|--|--|
| Every 1h prod **all** | Dashboard `SCHEDULE_PROD_ALL_ENABLED=true` (fail → one retry after 1 min; posts via webhook if set) |
| Manual any suite/env | This bot → `/api/bot/trigger` → callback card in group |
