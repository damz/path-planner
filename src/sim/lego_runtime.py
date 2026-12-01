"""
The Spike Prime runtime modules, for the simulator (MicroPython).

Installs `motor`, `hub`, `runloop` and `time` in `sys.modules`, with the names,
constants and call signatures a program sees on the hub. The physical robot is
in the host: `_sim_host` offers motors, a gyro and a virtual clock, and nothing
else.

Not simulated: sensors that read the world (color, distance, force), the motor
pair API, and the hub's display, sound and buttons, which do nothing.
"""

import sys

import _sim_host as _host

_PORT_COUNT = 6
_TICKS_PERIOD = 1 << 30
_TICKS_HALF = 1 << 29
_POLL_MS = 10


class _Module:
    def __init__(self, name, members):
        self.__name__ = name
        for key in members:
            setattr(self, key, members[key])


def _install(name, members):
    sys.modules[name] = _Module(name, members)
    return sys.modules[name]


def _check_port(port):
    if not isinstance(port, int) or not 0 <= port < _PORT_COUNT:
        raise ValueError("invalid port: {}".format(port))


# ---------------------------------------------------------------------------
# time
# ---------------------------------------------------------------------------


def _ticks_ms():
    return _host.clock_ms() % _TICKS_PERIOD


def _ticks_us():
    return (_host.clock_ms() * 1000) % _TICKS_PERIOD


def _ticks_diff(a, b):
    return ((a - b + _TICKS_HALF) % _TICKS_PERIOD) - _TICKS_HALF


def _ticks_add(a, b):
    return (a + b) % _TICKS_PERIOD


def _sleep(seconds):
    _host.sleep_ms(int(seconds * 1000))


def _sleep_ms(ms):
    _host.sleep_ms(int(ms))


def _sleep_us(us):
    _host.sleep_ms(int(us) // 1000)


def _time():
    return _host.now_ms() // 1000


_install(
    "time",
    {
        "ticks_ms": _ticks_ms,
        "ticks_us": _ticks_us,
        "ticks_diff": _ticks_diff,
        "ticks_add": _ticks_add,
        "sleep": _sleep,
        "sleep_ms": _sleep_ms,
        "sleep_us": _sleep_us,
        "time": _time,
    },
)

# ---------------------------------------------------------------------------
# runloop
# ---------------------------------------------------------------------------


async def _runloop_sleep_ms(duration):
    _host.sleep_ms(int(duration))


async def _runloop_until(function, timeout=0):
    waited = 0
    while not function():
        if timeout and waited >= timeout:
            return
        _host.sleep_ms(_POLL_MS)
        waited += _POLL_MS


def _runloop_run(*coroutines):
    """Drive each coroutine to completion, one after the other."""
    for coroutine in coroutines:
        try:
            while True:
                coroutine.send(None)
        except StopIteration:
            pass


_install(
    "runloop",
    {"sleep_ms": _runloop_sleep_ms, "until": _runloop_until, "run": _runloop_run},
)

# ---------------------------------------------------------------------------
# motor
# ---------------------------------------------------------------------------

_COAST = 0
_BRAKE = 1
_READY = 0


def _motor_run(port, velocity, *, acceleration=1000):
    _check_port(port)
    _host.set_motor_speed(port, velocity)


def _motor_stop(port, *, stop=_BRAKE):
    _check_port(port)
    _host.set_motor_speed(port, 0)


def _motor_velocity(port):
    _check_port(port)
    return _host.motor_velocity(port)


def _motor_relative_position(port):
    _check_port(port)
    return _host.motor_position(port)


def _motor_reset_relative_position(port, position):
    _check_port(port)
    _host.reset_motor_position(port, position)


def _motor_absolute_position(port):
    _check_port(port)
    return ((_host.motor_position(port) + 180) % 360) - 180


async def _motor_run_for_degrees(
    port, degrees, velocity, *, stop=_BRAKE, acceleration=1000, deceleration=1000
):
    _check_port(port)
    start = _host.motor_position(port)
    direction = -1 if (degrees < 0) != (velocity < 0) else 1
    _host.set_motor_speed(port, abs(velocity) * direction)
    while abs(_host.motor_position(port) - start) < abs(degrees):
        _host.sleep_ms(_POLL_MS)
    _host.set_motor_speed(port, 0)
    return _READY


async def _motor_run_for_time(
    port, duration, velocity, *, stop=_BRAKE, acceleration=1000, deceleration=1000
):
    _check_port(port)
    _host.set_motor_speed(port, velocity)
    _host.sleep_ms(int(duration))
    _host.set_motor_speed(port, 0)
    return _READY


_install(
    "motor",
    {
        "COAST": _COAST,
        "BRAKE": _BRAKE,
        "HOLD": 2,
        "CONTINUE": 3,
        "SMART_COAST": 4,
        "SMART_BRAKE": 5,
        "READY": _READY,
        "RUNNING": 1,
        "STALLED": 2,
        "CANCELLED": 3,
        "ERROR": 4,
        "DISCONNECTED": 5,
        "CLOCKWISE": 0,
        "COUNTERCLOCKWISE": 1,
        "SHORTEST_PATH": 2,
        "LONGEST_PATH": 3,
        "run": _motor_run,
        "stop": _motor_stop,
        "velocity": _motor_velocity,
        "relative_position": _motor_relative_position,
        "reset_relative_position": _motor_reset_relative_position,
        "absolute_position": _motor_absolute_position,
        "run_for_degrees": _motor_run_for_degrees,
        "run_for_time": _motor_run_for_time,
    },
)

# ---------------------------------------------------------------------------
# hub
# ---------------------------------------------------------------------------

_yaw_offset = 0


def _wrap_decidegrees(value):
    return ((value + 1800) % 3600) - 1800


def _tilt_angles():
    return (_wrap_decidegrees(_host.yaw_decidegrees() + _yaw_offset), 0, 0)


def _reset_yaw(angle):
    global _yaw_offset
    _yaw_offset = angle - _host.yaw_decidegrees()


def _nothing(*args, **kwargs):
    return None


def _button_pressed(button):
    return 0


_install(
    "hub",
    {
        "port": _Module("port", {"A": 0, "B": 1, "C": 2, "D": 3, "E": 4, "F": 5}),
        "motion_sensor": _Module(
            "motion_sensor",
            {"tilt_angles": _tilt_angles, "reset_yaw": _reset_yaw},
        ),
        "light_matrix": _Module(
            "light_matrix",
            {
                "write": _nothing,
                "show_image": _nothing,
                "set_pixel": _nothing,
                "show": _nothing,
                "clear": _nothing,
            },
        ),
        "sound": _Module("sound", {"beep": _nothing, "stop": _nothing}),
        "button": _Module(
            "button", {"LEFT": 1, "RIGHT": 2, "pressed": _button_pressed}
        ),
    },
)
