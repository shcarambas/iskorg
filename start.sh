#!/bin/zsh
set -e
cd "$(dirname "$0")"
PORT="${PORT:-4173}"
echo "Starting UTBS OrgNexus on http://127.0.0.1:${PORT} ..."
exec ruby server.rb
