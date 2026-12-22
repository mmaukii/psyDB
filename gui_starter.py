
import tkinter as tk
from tkinter import messagebox
import subprocess
import webbrowser
import os
import signal
import time
from pathlib import Path

BASE = Path("/Users/Usa/Nextcloud/Aktuelles/psyDB/psyDB")
server = None

def start_server():
    global server
    if server is not None and server.poll() is None:
        return
    try:
        server = subprocess.Popen(
            [str(BASE / "venv/bin/python"), str(BASE / "app.py")],
            cwd=BASE,
            start_new_session=True
        )
        status.set("Server gestartet")
        start_btn.config(state="disabled")
    except Exception as e:
        messagebox.showerror("Fehler beim Start", str(e))

def open_browser():
    webbrowser.open("http://127.0.0.1:5000/")

def stop_server_process_group():
    if server is None:
        return

    process_group_id = server.pid
    try:
        # Auch dann signalisieren, wenn der von Popen gestartete Flask-Prozess
        # bereits beendet ist, der Werkzeug-ReLoader aber noch weiterläuft.
        os.killpg(process_group_id, signal.SIGTERM)
    except ProcessLookupError:
        return

    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        try:
            os.killpg(process_group_id, 0)
        except ProcessLookupError:
            break
        time.sleep(0.1)
    else:
        try:
            os.killpg(process_group_id, signal.SIGKILL)
        except ProcessLookupError:
            pass

    try:
        server.wait(timeout=1)
    except subprocess.TimeoutExpired:
        pass


def close_app():
    try:
        stop_server_process_group()
    except OSError as e:
        messagebox.showerror("Fehler beim Beenden", str(e))
    finally:
        root.destroy()

root = tk.Tk()
root.title("psyDB")
root.geometry("300x180")

status = tk.StringVar(value="Server nicht gestartet")
tk.Label(root, textvariable=status).pack(pady=10)

start_btn = tk.Button(root, text="Server starten",
                      command=start_server, width=25)
start_btn.pack(pady=5)

tk.Button(root, text="Im Browser öffnen",
          command=open_browser, width=25).pack(pady=5)

tk.Button(root, text="Beenden",
          command=close_app, width=25).pack(pady=5)

root.protocol("WM_DELETE_WINDOW", close_app)
root.mainloop()
