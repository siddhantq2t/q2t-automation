#!/bin/bash
# Start Q2T Automation Dashboard on port 3000

cd "$(dirname "$0")"
export PORT=3000
echo "🚀 Starting Q2T Automation Dashboard on port 3000..."
node dashboard/server.js

