#!/usr/bin/env bash
# Test audio for the cuts: a VBR .mp3 whose tone tells the position (frequency = 300 + 5*t Hz).
# Noise in the middle third makes the bitrate vary, like in real songs. Usage: make-sweep.sh <out.mp3>
# (from the repository root, after `npm ci`)
set -euo pipefail
mkdir -p "$(dirname "$1")"
"$(node -p "require('ffmpeg-static')")" -v error -y -f lavfi \
  -i "aevalsrc='0.3*sin(2*PI*(300*t+2.5*t*t))+if(between(t,300,600),0.12*(random(0)-0.5),0)':s=44100:d=900" \
  -c:a libmp3lame -q:a 0 "$1"
ls -la "$1"
