#!/usr/bin/env bash
# Usage: PORT=3000 bash scripts/smoke.sh   (server must be running)
BASE="http://localhost:${PORT:-3000}"
JD="Senior iOS Developer. Swift, SwiftUI, Combine, Firebase, unit testing, REST APIs, MVVM, 5+ years."
CV="Senior iOS developer with 10 years in Swift and Objective-C. Core Data, Realm, BLE, Twilio Video, MVVM, TDD."
echo "== gap-analysis"
curl -s -X POST "$BASE/api/gap-analysis" -H "Content-Type: application/json" \
  -d "{\"jd\":\"$JD\",\"cv\":\"$CV\"}"; echo
echo "== history"
curl -s "$BASE/api/history"; echo
