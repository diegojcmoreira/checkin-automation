#!/usr/bin/env bash
set -e
npm install
if [[ "$OSTYPE" == "darwin"* ]]; then
  npm run build:mac
else
  npm run build:linux
fi
