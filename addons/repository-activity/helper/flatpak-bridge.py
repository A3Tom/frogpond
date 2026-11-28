#!/usr/bin/python3
"""On-demand D-Bus transport for the fixed, read-only repository native host.

The browser receives permission to this one interface, never permission to spawn
arbitrary host commands. Native framing and scan validation remain in host.mjs.
"""
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import threading

from gi.repository import Gio, GLib

BUS_NAME = "com.frogpond.Repositories"
OBJECT_PATH = "/com/frogpond/Repositories"
INTERFACE = """<node><interface name="com.frogpond.Repositories">
<method name="Scan"><arg name="origin" type="s" direction="in"/>
<arg name="input" type="h" direction="in"/>
<arg name="output" type="h" direction="in"/>
</method></interface></node>"""
MAX_ACTIVE = 8
IDLE_SECONDS = 5
PROCESS_SECONDS = 10
ORIGIN = re.compile(r"chrome-extension://[a-p]{32}/\Z")


def configuration(filename):
    with open(filename, "rb") as stream:
        raw = stream.read(8193)
    if len(raw) > 8192:
        raise ValueError("Unsupported bridge configuration.")
    value = json.loads(raw)
    if (not isinstance(value, dict) or value.get("version") != 1
            or not isinstance(value.get("nodeExecutable"), str)
            or not os.path.isabs(value["nodeExecutable"])
            or not isinstance(value.get("allowedOrigins"), list)
            or not 1 <= len(value["allowedOrigins"]) <= 32
            or any(not isinstance(origin, str) or not ORIGIN.fullmatch(origin)
                   for origin in value["allowedOrigins"])):
        raise ValueError("Unsupported bridge configuration.")
    return value


class Bridge:
    def __init__(self, config):
        self.config = config
        self.loop = GLib.MainLoop()
        self.connection = None
        self.registration = None
        self.idle_timer = None
        self.active = 0
        self.children = set()
        self.children_lock = threading.Lock()
        self.stopping = False
        self.owner = Gio.bus_own_name(
            Gio.BusType.SESSION, BUS_NAME, Gio.BusNameOwnerFlags.NONE,
            self.bus_acquired, self.name_acquired, self.name_lost)

    def bus_acquired(self, connection, _name):
        self.connection = connection
        info = Gio.DBusNodeInfo.new_for_xml(INTERFACE).interfaces[0]
        self.registration = connection.register_object(
            OBJECT_PATH, info, self.method_call, None, None)

    def name_acquired(self, _connection, _name):
        self.schedule_idle_exit()

    def name_lost(self, _connection, _name):
        self.loop.quit()

    def schedule_idle_exit(self):
        if self.idle_timer is not None:
            GLib.source_remove(self.idle_timer)
        self.idle_timer = GLib.timeout_add_seconds(IDLE_SECONDS, self.idle_exit)

    def idle_exit(self):
        self.idle_timer = None
        if self.active == 0:
            self.loop.quit()
        return GLib.SOURCE_REMOVE

    def method_call(self, _connection, _sender, _path, _interface,
                    method, parameters, invocation):
        descriptors = []
        try:
            origin, input_index, output_index = parameters.unpack()
            fd_list = invocation.get_message().get_unix_fd_list()
            if (method != "Scan" or origin not in self.config["allowedOrigins"]
                    or fd_list is None or fd_list.get_length() != 2
                    or input_index == output_index
                    or sorted([input_index, output_index]) != [0, 1]):
                raise ValueError("Invalid repository helper request.")
            if self.active >= MAX_ACTIVE:
                invocation.return_dbus_error(
                    BUS_NAME + ".Busy", "The repository helper is busy. Try again shortly.")
                return
            # UnixFDList.get duplicates each descriptor. Only the worker owns
            # these copies; no other caller can select a host path or command.
            descriptors.append(fd_list.get(input_index))
            descriptors.append(fd_list.get(output_index))
        except Exception:
            for descriptor in descriptors:
                os.close(descriptor)
            invocation.return_dbus_error(
                BUS_NAME + ".InvalidRequest", "Invalid repository helper request.")
            return
        self.active += 1
        if self.idle_timer is not None:
            GLib.source_remove(self.idle_timer)
            self.idle_timer = None
        try:
            threading.Thread(target=self.scan, args=(invocation, descriptors), daemon=True).start()
        except Exception:
            for descriptor in descriptors:
                os.close(descriptor)
            self.complete(invocation, False)

    def scan(self, invocation, descriptors):
        child = None
        succeeded = False
        try:
            environment = dict(os.environ)
            # A desktop service must not acquire extra Node behaviour from
            # shell tooling; the registered Node executable runs only host.mjs.
            environment.pop("NODE_OPTIONS", None)
            environment.pop("NODE_PATH", None)
            with self.children_lock:
                if self.stopping:
                    raise RuntimeError("The repository bridge is stopping.")
                child = subprocess.Popen(
                    [self.config["nodeExecutable"], str(Path(__file__).resolve().with_name("host.mjs"))],
                    stdin=descriptors[0], stdout=descriptors[1], stderr=subprocess.DEVNULL,
                    env=environment, close_fds=True, start_new_session=True)
                self.children.add(child)
            try:
                succeeded = child.wait(timeout=PROCESS_SECONDS) == 0
            except subprocess.TimeoutExpired:
                self.stop_child(child)
        except Exception:
            pass
        finally:
            if child is not None:
                with self.children_lock:
                    self.children.discard(child)
            for descriptor in descriptors:
                os.close(descriptor)
            GLib.idle_add(self.complete, invocation, succeeded)

    @staticmethod
    def stop_child(child):
        if child.poll() is None:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        child.wait()

    def complete(self, invocation, succeeded):
        # Keep the gdbus native shim alive until host.mjs has written its frame.
        if succeeded:
            invocation.return_value(GLib.Variant("()", ()))
        else:
            invocation.return_dbus_error(
                BUS_NAME + ".Failed", "The repository helper could not complete the request.")
        self.active -= 1
        if self.active == 0:
            self.schedule_idle_exit()
        return GLib.SOURCE_REMOVE

    def run(self):
        try:
            self.loop.run()
        finally:
            Gio.bus_unown_name(self.owner)
            if self.connection is not None and self.registration is not None:
                self.connection.unregister_object(self.registration)
            with self.children_lock:
                self.stopping = True
                children = list(self.children)
            for child in children:
                self.stop_child(child)


def main():
    if len(sys.argv) != 2:
        raise ValueError("Unsupported bridge configuration.")
    bridge = Bridge(configuration(sys.argv[1]))
    for value in (signal.SIGTERM, signal.SIGINT):
        GLib.unix_signal_add(GLib.PRIORITY_DEFAULT, value, lambda: (bridge.loop.quit(), False)[1])
    bridge.run()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never publish configuration paths, subprocess errors, or scan input.
        sys.stderr.write("The Frogpond repository bridge could not start.\n")
        sys.exit(1)
