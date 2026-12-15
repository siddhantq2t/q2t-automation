# Q2T Automation Control Dashboard

A beautiful web-based UI for controlling and monitoring your Q2T automation tests.

## Features

### 🎛️ Test Configuration
- **Environment Selection**: Choose between Staging, UAT, or Production
- **Browser Selection**: Run tests on Chromium, Firefox, WebKit, Mobile Chrome, or Mobile Safari
- **Test Suite Selection**: Run all tests or specific suites (Login, Dashboard, Requisition, E2E, API, UI, Advanced)
- **Custom Credentials**: Override default credentials for any environment
- **Advanced Options**:
  - Workers (parallel execution count)
  - Retries (number of retry attempts)
  - Headed mode (show browser during execution)
  - Allure report generation

### 📊 Real-Time Monitoring
- Live test execution status
- Real-time output streaming
- Test run history
- Status indicators (Running, Completed, Failed, Stopped)

### 📄 Report Management
- Direct links to HTML reports
- Allure report access
- JSON results download
- All reports served from the dashboard

## Flow debug mode (dashboard)

**Flow debug mode** dropdown:

| Mode | Behavior |
|------|----------|
| **Normal** | Full E2E (default) |
| **Guide** | Auto to review → Inspector pause — you click; logs `[GUIDE USER]` / `[GUIDE API]` |
| **Dynamic** | Auto until stuck → pause → Resume |
| **Capture** | `flow-capture.manual.spec` → `test-results/captures/*.json` for new flows |

Use **MyBiz INT Funnel Sanity** + Guide/Dynamic. Capture uses capture spec (hotel suite → hotel label). Needs **local headed + Playwright Inspector** (not Docker Xvfb-only).

## Teams integration (reports + group chat bot + 3h schedule)

Deploy target example: **`http://10.212.125.210:8001/`**. Full bot setup: [`../teams-bot/README.md`](../teams-bot/README.md).

### A) Auto report after every run (Webhook → group chat or channel)

1. Teams → group/channel → **⋯ → Workflows** → **Send webhook alerts to a chat/channel** → copy URL  
2. Dashboard `.env` on the **deploy host** (Teams/schedule are opt-in):
   ```bash
   PORT=8001
   HOST=0.0.0.0
   DASHBOARD_PUBLIC_URL=http://10.212.125.210:8001
   TEAMS_WEBHOOK_URL=https://...
   TEAMS_NOTIFY_ENABLED=true          # false = no chat posts
   TEAMS_BOT_API_ENABLED=true         # false = /api/bot/* not registered
   SCHEDULE_PROD_ALL_ENABLED=true     # false = no schedule
   SCHEDULE_PROD_ALL_HOURS=1
   SCHEDULE_PROD_ALL_RUN_ON_START=true  # fire prod all ~15s after boot, then every 1h
   SCHEDULE_FAIL_RETRY_DELAYS_MS=300000,300000,600000  # fail→5m→retry→5m→retry→10m→final
   SCHEDULE_TIMEOUT_LADDER_MS=180000,360000,720000,900000  # 3→6→12→15 min per attempt
   ```
3. Restart dashboard → boot runs prod `all` once (if `RUN_ON_START`), then every 1h; each run posts Adaptive Card (pass/fail + break snippet + report link). Scheduled failures retry once after the delay.

### B) Q2T-only Teams bot (group chat manual trigger)

New bot under `teams-bot/` (not Jira). @mention:

| Phrase | Runs |
|--------|------|
| `run prod all` | All curated suites, production |
| `run uat flights` / `run prod hotels` | All suites in that service |
| `run prod dom flight` | Dom Official (Q2T) |
| `run uat int official` | Int Official (Mybiz) |
| `help` | Phrase + suite list |

API (same as B2B automation contract):

| Method | Path |
|--------|------|
| POST | `/api/bot/trigger` `{ "message", "callbackUrl" }` |
| GET | `/api/bot/status/:jobId` · `/api/bot/results/:jobId` · `/api/bot/help` |

### C) Prod all-suites every 3 hours

On deploy host: `SCHEDULE_PROD_ALL_ENABLED=true`, `SCHEDULE_PROD_ALL_HOURS=1`, `SCHEDULE_PROD_ALL_RUN_ON_START=true` → ~15s after dashboard boot posts `testSuite=all` `environment=production`, then every 1h. On fail: retry after 5m, again after 5m, final after 10m; Teams failure card only if final retry also fails. After a failure card, the next scheduled run that ends green (first try or after its own retries) posts one **healthy again** card, then stays silent until the next failure. After a **new image/container deploy**, the first completed run (pass or fail) posts one **deploy workflow** card (detected via `Q2T_IMAGE` / `DOCKER_IMAGE` or container hostname); later greens stay silent again. Retries re-run only the suites that failed, and each retry escalates Playwright timeouts (any fail reason): test 3→6→12→15 min, action (click/fill) 10s→1m→3m→5m, navigation 30s→1m→3m→8m. Hourly ticks are skipped while a run or its retry chain is still going. The fail card lists LOB / suite / why for each break. (`npm run dashboard:8001` also sets schedule flags.) Results go to Teams via **A)** webhook. Prod Submit stays blocked by `prod-submit-guard`.

Smoke:
```bash
curl -s http://10.212.125.210:8001/api/bot/help
curl -s -X POST http://10.212.125.210:8001/api/bot/trigger \
  -H 'Content-Type: application/json' \
  -d '{"message":"run uat int official"}'
```

## Quick Start

### Start the Dashboard

```bash
npm run dashboard
```

Or:

```bash
node dashboard/server.js
```

The dashboard will be available at: **http://localhost:3002**

### Using the Dashboard

1. **Select Environment**: Choose Staging, UAT, or Production
2. **Select Browser**: Pick your target browser
3. **Select Test Suite**: Choose which tests to run
4. **Configure Options** (Optional):
   - Custom credentials
   - Workers count
   - Retries
   - Headed mode
   - Flow debug mode (Guide / Dynamic / Capture)
   - Allure report generation
5. **Click "Run Tests"**: Watch the tests execute in real-time
6. **View Reports**: Access HTML and Allure reports directly from the dashboard

## Environment Configurations

### Staging
- URL: `https://staging.quest2travel.org`
- Default Username: `mmtsiddhant_employe`
- Default Password: `Quest@2025`

### UAT
- URL: `https://corporate.quest2travel.org`
- API URL: `https://corporate-api.quest2travel.org`
- Default Username: `mmtharshit`
- Default Password: `P@55word`

### Production
- URL: `https://corporate.quest2travel.in`
- API URL: `https://corporate-api.quest2travel.in`
- Default Username: `mmttest_mmt`
- Default Password: `Quest@2025`

## API Endpoints

### GET `/api/config`
Get available configurations (environments, browsers, test suites)

### POST `/api/test/run`
Start a test run with the provided configuration

**Request Body:**
```json
{
  "environment": "uat",
  "browser": "chromium",
  "testSuite": "login",
  "customUsername": "optional",
  "customPassword": "optional",
  "workers": 4,
  "retries": 1,
  "headed": true,
  "generateAllure": true
}
```

### GET `/api/test/status/:testId`
Get the status of a running test

### POST `/api/test/stop/:testId`
Stop a running test

### GET `/api/test/runs`
Get history of all test runs

### GET `/api/reports`
Get links to available reports

## Test Suites

- **all**: All tests
- **login**: Login UI and API tests
- **dashboard**: Dashboard UI and API tests
- **requisition**: Requisition UI and API tests
- **e2e**: End-to-end tests
- **api**: All API tests
- **ui**: All UI tests
- **advanced**: Advanced features tests

## Browser Options

- **chromium**: Chromium browser (default)
- **firefox**: Firefox browser
- **webkit**: WebKit (Safari) browser
- **mobile-chrome**: Mobile Chrome emulation
- **mobile-safari**: Mobile Safari emulation

## Tips

1. **Custom Credentials**: Click "Use Custom Credentials" to override default credentials for any environment
2. **Parallel Execution**: Increase workers for faster execution (be careful with API rate limits)
3. **Headed Mode**: Enable to see the browser during test execution (useful for debugging)
4. **Allure Reports**: Generate detailed Allure reports for comprehensive test analysis
5. **Stop Tests**: Use the "Stop Test" button to cancel a running test execution

## Troubleshooting

### Port Already in Use
If port 3001 is already in use, set a custom port:
```bash
PORT=3002 node dashboard/server.js
```

### Tests Not Starting
- Check that Playwright is installed: `npx playwright install`
- Verify environment files exist (`.env.staging`, `.env.uat`, `.env.production`)
- Check server logs: `cat dashboard/server.log`

### Reports Not Loading
- Ensure tests have completed successfully
- Check that report directories exist (`playwright-report`, `allure-report`)
- Verify file permissions

## Architecture

The dashboard consists of:
- **Express Server** (`server.js`): Handles API requests and serves static files
- **Web UI** (`public/index.html`): Beautiful, responsive dashboard interface
- **Test Execution**: Spawns Playwright test processes based on user configuration

## Security Notes

- The dashboard runs on localhost by default
- Credentials are passed via environment variables
- No authentication is implemented (add if exposing to network)

