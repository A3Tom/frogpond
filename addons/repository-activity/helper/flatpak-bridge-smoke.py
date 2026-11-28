"""Private-session smoke probe; invoked by flatpak.test.mjs, never installs profiles."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import struct
import subprocess
import sys

from gi.repository import Gio, GLib

artifacts, root, extension_id = sys.argv[1:]
origin = f"chrome-extension://{extension_id}/"
launcher = Path(artifacts) / f"frogpond-repositories-chrome-{extension_id}"
request = json.dumps({"version": 1, "action": "scan", "root": root}).encode()
frame = struct.pack("=I", len(request)) + request


def scan():
    result = subprocess.run([str(launcher), origin], input=frame, capture_output=True, timeout=13)
    assert result.returncode == 0, "The private bridge transport failed."
    assert len(result.stdout) >= 4, "The bridge did not deliver a native response."
    length, = struct.unpack("=I", result.stdout[:4])
    assert length == len(result.stdout) - 4, "Native stdout contains extra transport output."
    payload = json.loads(result.stdout[4:])
    assert payload.get("kind") == "local", "The bridge did not return local repository data."
    assert len(payload["repositories"]) == 1, "The fixed host did not scan the fixture repository."


# The first calls must activate the service, forward both native pipes and keep
# each call alive until its own bounded Node scanner has finished.
with ThreadPoolExecutor(max_workers=2) as pool:
    list(pool.map(lambda _: scan(), range(2)))

connection = Gio.bus_get_sync(Gio.BusType.SESSION, None)
input_fd, input_writer = os.pipe()
output_reader, output_fd = os.pipe()
try:
    descriptors = Gio.UnixFDList.new()
    descriptors.append(input_fd)
    descriptors.append(output_fd)
    try:
        connection.call_with_unix_fd_list_sync(
            "com.frogpond.Repositories", "/com/frogpond/Repositories",
            "com.frogpond.Repositories", "Scan",
            GLib.Variant("(shh)", ("chrome-extension://" + "b" * 32 + "/", 0, 1)),
            GLib.VariantType.new("()"), Gio.DBusCallFlags.NONE, 3000, descriptors, None)
        raise AssertionError("The service accepted an unregistered extension origin.")
    except GLib.Error as error:
        assert "InvalidRequest" in str(error), "Origin rejection returned an unexpected error."
finally:
    for descriptor in (input_fd, input_writer, output_reader, output_fd):
        os.close(descriptor)

# Observe the one-shot idle timer through the bus instead of repeatedly probing
# the service (which would activate it again).
loop = GLib.MainLoop()
idle_exit = False


def changed(_connection, _sender, _path, _interface, _signal, parameters):
    global idle_exit
    name, old_owner, new_owner = parameters.unpack()
    if name == "com.frogpond.Repositories" and old_owner and not new_owner:
        idle_exit = True
        loop.quit()


subscription = connection.signal_subscribe(
    "org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged",
    "/org/freedesktop/DBus", "com.frogpond.Repositories", Gio.DBusSignalFlags.NONE,
    changed)
GLib.timeout_add_seconds(8, lambda: (loop.quit(), False)[1])
loop.run()
connection.signal_unsubscribe(subscription)
assert idle_exit, "The repository bridge did not exit when idle."
print("Private D-Bus activation, two native scans, origin rejection and idle exit passed.")
