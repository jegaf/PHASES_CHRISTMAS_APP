"""Runs android/app/src/main/python/android_bridge.py the way Java does: start() once, then call(line)
for each command (one per stdin line). Replies: {"reply": "..."}; events: {"event": {...}}."""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "fakejava"))
sys.path.insert(0, os.path.join(HERE, "..", "android", "app", "src", "main", "python"))
sys.stdin.reconfigure(encoding="utf-8"); sys.stdout.reconfigure(encoding="utf-8")
import android_bridge  # noqa: E402

info = android_bridge.start(sys.argv[1], sys.argv[2])
print(json.dumps({"ready": info}), flush=True)
for line in sys.stdin:
    if line.strip():
        print(json.dumps({"reply": android_bridge.call(line)}), flush=True)
