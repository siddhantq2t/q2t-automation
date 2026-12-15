#!/bin/bash
# Script to zip Playwright HTML report for sharing in Jira

REPORT_DIR="playwright-report"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
ZIP_NAME="playwright-report-${TIMESTAMP}.zip"

if [ ! -d "$REPORT_DIR" ]; then
    echo "Error: $REPORT_DIR directory not found!"
    echo "Please run 'npx playwright show-report' first to generate the report."
    exit 1
fi

echo "Creating zip file: $ZIP_NAME"
zip -r "$ZIP_NAME" "$REPORT_DIR/"

if [ $? -eq 0 ]; then
    echo ""
    echo "✅ Success! Report zipped: $ZIP_NAME"
    echo ""
    echo "📋 Next steps for Jira:"
    echo "1. Upload $ZIP_NAME as an attachment to your Jira ticket"
    echo "2. In the ticket, mention: 'Extract the zip file and open index.html in a browser'"
    echo ""
    echo "💡 Alternative: Extract and host on a web server, then share the URL"
else
    echo "❌ Error creating zip file"
    exit 1
fi
