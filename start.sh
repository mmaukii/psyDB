#!/bin/bash

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starte App aus: $SCRIPT_DIR"

"$SCRIPT_DIR/.venv/bin/python" "$SCRIPT_DIR/app.py"

echo "Programm beendet oder Fehler passiert"
read -p "ENTER zum Schließen..."