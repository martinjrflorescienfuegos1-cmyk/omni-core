#!/usr/bin/env bash
cd "$(dirname "$0")"
npm install --omit=dev
node agent.js
