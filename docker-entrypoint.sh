#!/bin/bash

# Docker entrypoint — dashboard mode starts Express; per-run Xvfb/noVNC is owned by
# dashboard/live-session-pool.js (multi-user headed streams).

set -e

echo "🚀 Starting Q2T Automation Framework..."

cd /app/q2t-automation || cd /app

export DISPLAY="${DISPLAY:-:99}"
export LIVE_VIEW_PORT_BASE="${LIVE_VIEW_PORT_BASE:-6080}"
export LIVE_VIEW_POOL_SIZE="${LIVE_VIEW_POOL_SIZE:-5}"
export LIVE_VIEW_ENABLED="${LIVE_VIEW_ENABLED:-true}"

if [ "${CI}" = "true" ] || [ "${CI}" = "1" ]; then
    echo "🔧 CI Mode detected - Running E2E tests..."
    export CI=true
    export NODE_ENV=test
    export ENV=${ENV:-staging}

    if [ -z "${BASE_URL}" ]; then
        case "${ENV}" in
            uat) export BASE_URL="https://corporate.quest2travel.org" ;;
            production|prod) export BASE_URL="https://corporate.quest2travel.in" ;;
            *) export BASE_URL="https://staging.quest2travel.org" ;;
        esac
    fi
    export API_BASE_URL="${API_BASE_URL:-$BASE_URL}"

    # Single CI job: one shared Xvfb is enough
    if command -v Xvfb >/dev/null 2>&1; then
      pkill -f "Xvfb ${DISPLAY}" >/dev/null 2>&1 || true
      Xvfb "${DISPLAY}" -screen 0 1920x1080x24 -ac -nolisten tcp >/tmp/xvfb.log 2>&1 &
      sleep 1
      echo "🖥️  CI Xvfb on DISPLAY=${DISPLAY}"
    fi

    if [ "${ENV}" = "uat" ]; then npm run test:uat
    elif [ "${ENV}" = "production" ]; then npm run test:prod
    else npm run test:staging
    fi
    TEST_EXIT_CODE=$?
    exit $TEST_EXIT_CODE
fi

# Deploy-host defaults: prod all ~15s after boot, then every 3h. Override with env=false/0 to disable.
# TEAMS_WEBHOOK_URL must still be injected by deploy (never bake secrets into the image).
export SCHEDULE_PROD_ALL_ENABLED="${SCHEDULE_PROD_ALL_ENABLED:-true}"
export SCHEDULE_PROD_ALL_HOURS="${SCHEDULE_PROD_ALL_HOURS:-1}"
export SCHEDULE_PROD_ALL_RUN_ON_START="${SCHEDULE_PROD_ALL_RUN_ON_START:-true}"
if [ -n "${TEAMS_WEBHOOK_URL:-}" ]; then
  export TEAMS_NOTIFY_ENABLED="${TEAMS_NOTIFY_ENABLED:-true}"
fi
if [ -z "${DASHBOARD_PUBLIC_URL:-}" ] && [ -n "${PORT:-}" ]; then
  # Best-effort when only PORT is set (host publish often differs; prefer explicit DASHBOARD_PUBLIC_URL).
  export DASHBOARD_PUBLIC_URL="http://127.0.0.1:${PORT}"
fi

echo "📊 Starting dashboard server on port ${PORT:-3002}..."
echo "   Schedule: ENABLED=${SCHEDULE_PROD_ALL_ENABLED} HOURS=${SCHEDULE_PROD_ALL_HOURS} RUN_ON_START=${SCHEDULE_PROD_ALL_RUN_ON_START}"
echo "   Teams notify: ${TEAMS_NOTIFY_ENABLED:-false} (webhook $([ -n "${TEAMS_WEBHOOK_URL:-}" ] && echo set || echo missing))"
echo "   Multi-user live view: up to ${LIVE_VIEW_POOL_SIZE} concurrent headed streams"
echo "   Publish ports: -p ${LIVE_VIEW_PORT_BASE}-$((LIVE_VIEW_PORT_BASE + LIVE_VIEW_POOL_SIZE - 1)):${LIVE_VIEW_PORT_BASE}-$((LIVE_VIEW_PORT_BASE + LIVE_VIEW_POOL_SIZE - 1))"
npm run dashboard:start &
sleep 3
if pgrep -f "node.*dashboard/server.js" > /dev/null; then
  echo "✅ Dashboard server started"
else
  echo "❌ Dashboard server failed to start"
  exit 1
fi
wait
