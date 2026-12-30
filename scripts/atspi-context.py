#!/usr/bin/env python3
"""OpenWisper text-field watcher for Linux.

Uses the AT-SPI accessibility bus to find the focused, editable text field and
prints one JSON line per change:

    {"supported":true,"field":{"x":0,"y":0,"width":0,"height":0,"role":"ENTRY","app":"app name"}}
    {"supported":true,"field":null}

When AT-SPI is not available it prints {"supported":false,"reason":"..."} and
exits. This helper never reads the text in the field. It only reads the role,
the state and the rectangle of the focused object.
"""

import json
import sys


def emit(payload):
    print(json.dumps(payload, separators=(",", ":")), flush=True)


try:
    import gi

    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi, GLib
except Exception:
    emit({"supported": False, "reason": "atspi-unavailable"})
    sys.exit(0)

PASSWORD_ROLES = {"PASSWORD_TEXT"}


def rect_of(obj):
    try:
        ext = obj.get_extents(Atspi.CoordType.SCREEN)
    except Exception:
        return None
    if ext is None:
        return None
    try:
        x, y, width, height = ext.x, ext.y, ext.width, ext.height
    except Exception:
        try:
            x, y, width, height = ext
        except Exception:
            return None
    values = (x, y, width, height)
    if not all(isinstance(value, (int, float)) for value in values):
        return None
    if width <= 0 or height <= 0:
        return None
    return {"x": int(x), "y": int(y), "width": int(width), "height": int(height)}


def app_name_of(obj):
    try:
        app = obj.get_application()
        if app is None:
            return ""
        return app.get_name() or ""
    except Exception:
        return ""


def field_of(obj):
    if obj is None:
        return None
    try:
        role = obj.get_role_name() or ""
        if role in PASSWORD_ROLES:
            return None
        states = obj.get_state_set()
        if not states.contains(Atspi.StateType.EDITABLE):
            return None
        if not states.contains(Atspi.StateType.SHOWING):
            return None
        rect = rect_of(obj)
        if rect is None:
            parent = obj.get_parent()
            for _ in range(3):
                if parent is None:
                    break
                rect = rect_of(parent)
                if rect is not None:
                    break
                parent = parent.get_parent()
        if rect is None:
            return None
        rect["role"] = role
        rect["app"] = app_name_of(obj)
        return rect
    except Exception:
        return None


last_payload = [None]


def publish(field):
    payload = {"supported": True, "field": field}
    key = json.dumps(payload, sort_keys=True)
    if key == last_payload[0]:
        return
    last_payload[0] = key
    emit(payload)


focus_counter = [0]


def on_event(event):
    try:
        if getattr(event, "type", "") != "object:state-changed:focused":
            return
        if event.detail1 == 1:
            focus_counter[0] += 1
            publish(field_of(event.source))
        else:
            token = focus_counter[0]

            def later():
                # Clear only when focus did not land on another object in the meantime.
                if focus_counter[0] == token:
                    publish(None)
                return False

            GLib.timeout_add(120, later)
    except Exception:
        pass


def main():
    emit({"supported": True, "field": None})
    try:
        listener = Atspi.EventListener.new(on_event)
        listener.register("object:state-changed:focused")
    except Exception:
        emit({"supported": False, "reason": "listener-failed"})
        return 1
    GLib.MainLoop().run()
    return 0


if __name__ == "__main__":
    sys.exit(main() or 0)
