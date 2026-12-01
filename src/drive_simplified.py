"""
Trajectory control for Lego Spike Prime (MicroPython).

Kinematics, encoder+gyro odometry, and tuning routines.

Units:
  - Distance: cm
  - Heading: radians (internal)
  - Motor position: degrees (int, from encoder API)
  - Velocity: deg/sec
  - Time: milliseconds (time.ticks_ms)
"""

import math
import time
from collections import namedtuple
import motor
from hub import motion_sensor

_DECIDEG_TO_RAD = math.pi / 1800.0
_TWO_PI = 2.0 * math.pi


def _wrap(a):
    """Wrap angle to [-pi, pi)."""
    while a >= math.pi:
        a -= _TWO_PI
    while a < -math.pi:
        a += _TWO_PI
    return a


Pose = namedtuple("Pose", ("x", "y", "theta"))


class Step:
    """Per-iteration context passed to controllers.

    Bundles the current timestamp and any future per-tick data (telemetry,
    sensor readings, etc.) into a single object.
    """

    def __init__(self):
        self.now = time.ticks_ms()


# ---------------------------------------------------------------------------
# Gyroscope
# ---------------------------------------------------------------------------


class Gyroscope:
    """Wrap-around-safe gyro yaw tracking.

    The Spike Prime gyro yaw wraps at +/-1800 decidegrees (+/-180 deg).
    This class accumulates small deltas between consecutive reads to track
    continuous rotation beyond 180 degrees.

    NOTE: if your gyro sign is inverted relative to your encoder convention,
    negate the return value of read() at the call site.
    """

    def __init__(self):
        self._prev_yaw = 0  # decidegrees
        self._accum = 0.0  # radians

    def reset(self):
        """Reset accumulated angle to zero, snapshot current yaw."""
        self._prev_yaw = motion_sensor.tilt_angles()[0]
        self._accum = 0.0

    def read(self):
        """Read gyro and return accumulated heading since last reset.

        Returns:
            Accumulated heading in radians.
        """
        yaw_now = motion_sensor.tilt_angles()[0]
        delta = yaw_now - self._prev_yaw
        # Handle wrap: yaw is in [-1800, 1800), so any jump > 1800
        # means we wrapped across the boundary
        if delta > 1800:
            delta -= 3600
        elif delta < -1800:
            delta += 3600
        self._prev_yaw = yaw_now
        self._accum += delta * _DECIDEG_TO_RAD
        return self._accum


# ---------------------------------------------------------------------------
# Kinematics
# ---------------------------------------------------------------------------


class TankKinematics:
    """Two-wheel differential drive kinematics.

    Kinematics protocol (duck-typing):
      reset()                          — reset encoder baselines
      read_deltas() -> (dx, dy, dtheta) — pose delta in robot-local frame
      set_velocities(vf, vl, omega) — set motor velocities from robot-frame command
    """

    def __init__(
        self, wheel_radius, wheel_base, left_port, right_port, left_dir=1, right_dir=1
    ):
        """
        Args:
            wheel_radius: wheel radius in cm
            wheel_base:   distance between wheel centres in cm
            left_port:    hub port constant for the left motor
            right_port:   hub port constant for the right motor
            left_dir:     +1 or -1 to invert left motor direction
            right_dir:    +1 or -1 to invert right motor direction
        """
        self.wheel_radius = wheel_radius
        self.wheel_base = wheel_base
        self.left_port = left_port
        self.right_port = right_port
        self.left_dir = left_dir
        self.right_dir = right_dir

        # Precompute: cm of travel per motor degree
        self._cm_per_deg = wheel_radius * math.pi / 180.0
        # Precompute inverse: motor degrees per cm of travel
        self._deg_per_cm = 180.0 / (wheel_radius * math.pi)

        self._prev_left = 0
        self._prev_right = 0

    def reset(self):
        """Reset encoder baselines to current position."""
        motor.reset_relative_position(self.left_port, 0)
        motor.reset_relative_position(self.right_port, 0)
        self._prev_left = 0
        self._prev_right = 0

    def read_deltas(self):
        """Read encoders, compute delta since last call.

        Returns:
            (dx, dy, dtheta) in robot-local frame (cm, cm, radians).
            dy is always 0 for tank drive (cannot strafe).
        """
        cur_left = motor.relative_position(self.left_port)
        cur_right = motor.relative_position(self.right_port)

        dl = (cur_left - self._prev_left) * self._cm_per_deg * self.left_dir
        dr = (cur_right - self._prev_right) * self._cm_per_deg * self.right_dir

        self._prev_left = cur_left
        self._prev_right = cur_right

        dx = (dl + dr) / 2.0
        dtheta = (dr - dl) / self.wheel_base

        return (dx, 0.0, dtheta)

    def set_velocities(self, vf: float, vl: float, omega: float):
        """Set motor velocities from a robot-frame velocity command.

        Converts (forward, lateral, angular) velocities to per-wheel
        deg/sec and drives the motors.

        Args:
            vf:    forward velocity in cm/s
            vl:    lateral velocity in cm/s (ignored — tank cannot strafe)
            omega: angular velocity in rad/s
        """
        arc_left = vf - (omega * self.wheel_base / 2.0)
        arc_right = vf + (omega * self.wheel_base / 2.0)

        left_dps = arc_left * self._deg_per_cm * self.left_dir
        right_dps = arc_right * self._deg_per_cm * self.right_dir

        motor.run(self.left_port, int(left_dps))
        motor.run(self.right_port, int(right_dps))

    def stop(self):
        """Stop both motors."""
        motor.stop(self.left_port)
        motor.stop(self.right_port)

    def tune_wheel_radius(self, num_rotations=10, velocity=360):
        """Drive straight to calibrate wheel radius.

        Drives both motors forward for num_rotations full wheel rotations,
        then stops. Measure the actual distance travelled with a ruler.

        10 rotations at radius ~2.8cm gives ~176cm of travel. With 2mm ruler
        precision that's <0.1% measurement error.

        Args:
            num_rotations:  number of full wheel rotations to drive
            velocity:       motor velocity in deg/sec
        """
        target_deg = num_rotations * 360

        print("Wheel radius tuning")
        print(
            "Driving forward for {} rotations ({} deg)...".format(
                num_rotations, target_deg
            )
        )

        # Reset encoders
        motor.reset_relative_position(self.left_port, 0)
        motor.reset_relative_position(self.right_port, 0)

        # Start both motors (non-blocking)
        motor.run(self.left_port, velocity * self.left_dir)
        motor.run(self.right_port, velocity * self.right_dir)

        # Poll until both motors have reached target
        while True:
            left_pos = motor.relative_position(self.left_port)
            right_pos = motor.relative_position(self.right_port)
            avg_pos = (abs(left_pos) + abs(right_pos)) / 2
            if avg_pos >= target_deg:
                break

        motor.stop(self.left_port)
        motor.stop(self.right_port)

        left_final = motor.relative_position(self.left_port)
        right_final = motor.relative_position(self.right_port)
        print("Done. Left: {} deg, Right: {} deg".format(left_final, right_final))
        print("Measure the distance travelled with a ruler (cm).")
        print("wheel_radius = MEASURED_CM / ({} * 2 * math.pi)".format(num_rotations))

    def tune_wheel_base(self, wheel_radius, num_rotations=10, velocity=200):
        """Spin in place to calibrate wheel base.

        Requires a calibrated wheel_radius from tune_wheel_radius() first.

        Spins the robot in place continuously, polling the gyro to detect
        the target rotation. Low velocity (200 deg/sec default) to minimise
        gyro lag.

        Args:
            wheel_radius:   calibrated wheel radius in cm
            num_rotations:  number of full robot rotations
            velocity:       motor velocity in deg/sec (keep low)

        Returns:
            Calibrated wheel base in cm.
        """
        target_rad = 2.0 * math.pi * num_rotations

        cm_per_deg = wheel_radius * math.pi / 180.0
        gyro = Gyroscope()

        print("Wheel base tuning")
        print("Spinning {} robot rotations...".format(num_rotations))

        # Reset encoders and gyro
        motor.reset_relative_position(self.left_port, 0)
        motor.reset_relative_position(self.right_port, 0)
        gyro.reset()

        # Spin in place: left backward, right forward
        motor.run(self.left_port, -velocity * self.left_dir)
        motor.run(self.right_port, velocity * self.right_dir)

        # Poll until gyro reaches target
        while abs(gyro.read()) < target_rad:
            pass

        motor.stop(self.left_port)
        motor.stop(self.right_port)

        # Read final values
        left_final = abs(motor.relative_position(self.left_port))
        right_final = abs(motor.relative_position(self.right_port))
        total_gyro_angle = abs(gyro.read())

        # wheel_base = total_wheel_arc / total_gyro_angle
        # total_wheel_arc is sum of both wheels; for in-place spin both
        # arcs are equal, so total = 2 * single_arc, and
        # wheel_base = 2 * single_arc / gyro_angle = total_arc / gyro_angle
        total_wheel_arc = (left_final + right_final) * cm_per_deg

        if total_gyro_angle > 0:
            wheel_base = total_wheel_arc / total_gyro_angle
        else:
            print("ERROR: no gyro rotation detected")
            return 0.0

        print("Calibrated wheel base: {:.4f} cm".format(wheel_base))
        print(
            "Total gyro: {:.1f} deg, total arc: {:.1f} cm".format(
                math.degrees(total_gyro_angle), total_wheel_arc
            )
        )

        return wheel_base


# ---------------------------------------------------------------------------
# Odometry
# ---------------------------------------------------------------------------


class Odometry:
    """Geometry-agnostic pose tracking with sensor fusion.

    Uses a complementary filter blending encoder-derived heading with gyro
    heading. Gyro is more reliable for heading (no wheel slip). Midpoint
    integration for better accuracy when turning.
    """

    def __init__(self, kinematics, gyro_weight=0.7):
        """
        Args:
            kinematics:   object implementing the kinematics protocol
            gyro_weight:  weight for gyro heading in complementary filter
                          (0.0 = pure encoder, 1.0 = pure gyro)
        """
        self.kinematics = kinematics
        self.gyro_weight = gyro_weight

        self.x = 0.0
        self.y = 0.0
        self.theta = 0.0

        self._gyro_baseline = 0  # decidegrees at last reset

    def reset(self, pose=None):
        """Reset pose and sensor baselines.

        Args:
            pose: initial Pose(x, y, theta), defaults to origin.
        """
        if pose is None:
            pose = Pose(0.0, 0.0, 0.0)
        self.x = pose.x
        self.y = pose.y
        self.theta = pose.theta

        self.kinematics.reset()
        self._gyro_baseline = (
            motion_sensor.tilt_angles()[0] - self.theta / _DECIDEG_TO_RAD
        )

    def update(self, step: Step) -> Pose:
        """Read sensors, fuse heading, integrate pose.

        Call this in your main loop as fast as possible. Faster polling gives
        finer arc slicing and better accuracy, but correctness doesn't depend
        on a fixed rate.

        Returns:
            (x, y, theta) current world-frame pose in (cm, cm, radians).
        """
        dx, dy, dtheta_enc = self.kinematics.read_deltas()

        # Gyro absolute heading (wraps at +/-180 deg from baseline)
        gyro_theta = (
            motion_sensor.tilt_angles()[0] - self._gyro_baseline
        ) * _DECIDEG_TO_RAD

        # Encoder-based absolute heading
        enc_theta = self.theta + dtheta_enc

        # Complementary filter via shortest angular difference
        # NOTE: if gyro reports clockwise as positive but encoders report
        # counter-clockwise as positive (or vice-versa), negate gyro_theta.
        diff = _wrap(gyro_theta - enc_theta)
        fused_theta = _wrap(enc_theta + self.gyro_weight * diff)

        # Midpoint integration: use heading at the midpoint of the arc
        dtheta = _wrap(fused_theta - self.theta)
        mid_theta = self.theta + dtheta / 2.0
        cos_mid = math.cos(mid_theta)
        sin_mid = math.sin(mid_theta)

        self.x += dx * cos_mid - dy * sin_mid
        self.y += dx * sin_mid + dy * cos_mid
        self.theta = fused_theta

        return Pose(self.x, self.y, self.theta)

    def pose(self) -> Pose:
        """Return current pose without updating."""
        return Pose(self.x, self.y, self.theta)


# ---------------------------------------------------------------------------
# Graceful controller (Park & Kuipers, pedestrian navigation)
# ---------------------------------------------------------------------------


class GracefulController:
    """Feedback pose-to-pose navigation using Park-Kuipers control law.

    Navigates through a list of (x, y, heading) target poses generating
    smooth paths via feedback — no pre-planned trajectory required.
    """

    def __init__(
        self,
        odometry: Odometry,
        kinematics: TankKinematics,
        poses: "list[Pose]",
        v_max: float,
        k1: float = 1.0,
        k2: float = 3.0,
        beta: float = 0.4,
        lam: float = 2.0,
        r_thresh: float = 2.0,
        reverse: bool = False,
    ):
        self._odom = odometry
        self._kin = kinematics
        self._poses = poses
        self._idx = 0
        self.v_max = v_max
        self.k1 = k1
        self.k2 = k2
        self.beta = beta
        self.lam = lam
        self.r_thresh = r_thresh
        self.reverse = reverse

    def update(self, step: Step) -> bool:
        """Advance one control step.

        Returns:
            True if still navigating, False when the final target is reached.
        """
        if self._idx >= len(self._poses):
            return False

        x, y, theta_robot = self._odom.pose()
        xt, yt, theta_target = self._poses[self._idx]
        last = self._idx == len(self._poses) - 1

        dx = xt - x
        dy = yt - y
        r = math.sqrt(dx * dx + dy * dy)

        # Target switching
        if last:
            if r < self.r_thresh / 3.0:
                self._kin.stop()
                self._idx += 1
                return False
        else:
            if r < self.r_thresh:
                self._idx += 1
                return True

        # Egocentric polar coordinates
        # In reverse, run the controller in a "virtual forward" frame where
        # both robot and target headings are flipped by pi. The controller
        # converges normally, then we negate v at the end.
        los = math.atan2(dy, dx)
        if self.reverse:
            delta = _wrap(theta_robot + math.pi - los)
            theta = _wrap(theta_target + math.pi - los)
        else:
            delta = _wrap(theta_robot - los)
            theta = _wrap(theta_target - los)

        # Curvature (eq 14)
        k1_theta = self.k1 * theta
        kappa = -(1.0 / r) * (
            self.k2 * (delta - math.atan2(-k1_theta, 1.0))
            + (1.0 + self.k1 / (1.0 + k1_theta * k1_theta)) * math.sin(delta)
        )

        # Velocity (eq 15 + distance slowdown for final target)
        v = self.v_max / (1.0 + self.beta * abs(kappa) ** self.lam)
        if last:
            v = min(v, self.v_max * r / self.r_thresh)

        # omega uses positive v so steering direction is preserved
        omega = kappa * v
        if self.reverse:
            v = -v
        self._kin.set_velocities(v, 0.0, omega)
        return True

    def run(self) -> None:
        """Drive odometry and controller in a loop until the final pose is reached."""
        while True:
            step = Step()
            self._odom.update(step)
            if not self.update(step):
                break


# ---------------------------------------------------------------------------
# Manual movements (odometry-updated)
# ---------------------------------------------------------------------------


class Controller:
    """Persistent robot controller: graceful paths and manual movements.

    Holds the odometry, the kinematics and the default tuning. Every movement
    polls odometry while it runs, so the pose stays valid for the next one.
    Distances are in cm, angles in degrees (counter-clockwise positive,
    0 = +X axis, like the planner's theta).

        c = Controller(o, k, v_max=20)
        c.follow([Pose(50, 0, 0)])   # graceful path through poses
        c.straight(30)               # drive forward 30 cm
        c.straight(-10)              # drive back 10 cm
        c.rotate(90)                 # turn left 90 degrees
        c.rotate_to(0)               # face +X
    """

    def __init__(
        self,
        odometry: Odometry,
        kinematics: TankKinematics,
        v_max: float = 20.0,
        k1: float = 1.0,
        k2: float = 3.0,
        beta: float = 0.4,
        lam: float = 2.0,
        r_thresh: float = 2.0,
        v_min: float = 4.0,
        accel: float = 60.0,
        omega_max: float = 2.5,
        omega_min: float = 0.3,
        alpha: float = 8.0,
        heading_gain: float = 4.0,
        distance_tol: float = 0.3,
        angle_tol: float = 0.01,
    ):
        """
        Args:
            v_max, k1, k2, beta, lam, r_thresh: defaults for follow(); see
                          GracefulController. v_max also caps straight().
            v_min:        speed floor in cm/s, so the robot finishes the move
            accel:        acceleration and deceleration in cm/s^2
            omega_max:    top turn rate in rad/s
            omega_min:    turn rate floor in rad/s
            alpha:        turn acceleration and deceleration in rad/s^2
            heading_gain: rad/s of correction per rad of heading error
                          while driving straight
            distance_tol: stop within this distance of the target, cm
            angle_tol:    stop within this angle of the target, rad
        """
        self._odom = odometry
        self._kin = kinematics
        self.v_max = v_max
        self.k1 = k1
        self.k2 = k2
        self.beta = beta
        self.lam = lam
        self.r_thresh = r_thresh
        self.v_min = v_min
        self.accel = accel
        self.omega_max = omega_max
        self.omega_min = omega_min
        self.alpha = alpha
        self.heading_gain = heading_gain
        self.distance_tol = distance_tol
        self.angle_tol = angle_tol

    def follow(
        self,
        poses: "list[Pose]",
        reverse: bool = False,
        v_max: float = None,
        k1: float = None,
        k2: float = None,
        beta: float = None,
        lam: float = None,
        r_thresh: float = None,
    ) -> None:
        """Drive through `poses` with the graceful controller.

        Parameters left as None use the defaults given to the constructor.
        """
        GracefulController(
            self._odom,
            self._kin,
            poses,
            v_max=self.v_max if v_max is None else v_max,
            k1=self.k1 if k1 is None else k1,
            k2=self.k2 if k2 is None else k2,
            beta=self.beta if beta is None else beta,
            lam=self.lam if lam is None else lam,
            r_thresh=self.r_thresh if r_thresh is None else r_thresh,
            reverse=reverse,
        ).run()

    def straight(self, distance: float, v_max: float = None) -> None:
        """Drive straight by `distance` cm (negative drives backward).

        Holds the heading measured at the start of the move.
        """
        if v_max is None:
            v_max = self.v_max
        sign = 1.0 if distance >= 0 else -1.0
        target = abs(distance)

        start = self._odom.update(Step())
        ux = math.cos(start.theta)
        uy = math.sin(start.theta)
        t0 = time.ticks_ms()

        while True:
            step = Step()
            pose = self._odom.update(step)
            travelled = sign * ((pose.x - start.x) * ux + (pose.y - start.y) * uy)
            remaining = target - travelled
            if remaining <= self.distance_tol:
                break

            elapsed = time.ticks_diff(step.now, t0) / 1000.0
            speed = min(
                v_max,
                self.v_min + self.accel * elapsed,
                self.v_min + math.sqrt(2.0 * self.accel * remaining),
            )
            omega = self.heading_gain * _wrap(start.theta - pose.theta)
            self._kin.set_velocities(sign * speed, 0.0, omega)

        self._kin.stop()

    def rotate(self, degrees: float, omega_max: float = None) -> None:
        """Turn by `degrees` relative to the current heading.

        Positive turns counter-clockwise (left). Works beyond 180 degrees.
        """
        self._turn(math.radians(degrees), omega_max)

    def rotate_to(self, degrees: float, omega_max: float = None) -> None:
        """Turn to the absolute heading `degrees` by the shortest way."""
        current = self._odom.update(Step()).theta
        self._turn(_wrap(math.radians(degrees) - current), omega_max)

    def _turn(self, angle: float, omega_max: float = None) -> None:
        if omega_max is None:
            omega_max = self.omega_max
        sign = 1.0 if angle >= 0 else -1.0
        target = abs(angle)

        prev = self._odom.update(Step()).theta
        turned = 0.0

        while True:
            pose = self._odom.update(Step())
            turned += sign * _wrap(pose.theta - prev)
            prev = pose.theta
            remaining = target - turned
            if remaining <= self.angle_tol:
                break

            rate = min(
                omega_max,
                self.omega_min + math.sqrt(2.0 * self.alpha * remaining),
            )
            self._kin.set_velocities(0.0, 0.0, sign * rate)

        self._kin.stop()
