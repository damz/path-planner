import driveSimplifiedPy from "./drive_simplified.py?raw"
import type { RobotConfig } from "./types"

function kinematicsSnippet(robot: RobotConfig): string {
  return `k = TankKinematics(
    wheel_radius=${robot.wheelRadius},
    wheel_base=${robot.wheelBase},
    left_port=hub.port.${robot.leftPort},
    right_port=hub.port.${robot.rightPort},
    left_dir=${robot.leftDir},
    right_dir=${robot.rightDir},
)`
}

export function generateRadiusCode(robot: RobotConfig, numRotations: number, velocity: number): string {
  return `${driveSimplifiedPy}
import hub

${kinematicsSnippet({ ...robot, wheelRadius: 1, wheelBase: 1 })}
k.tune_wheel_radius(num_rotations=${numRotations}, velocity=${velocity})
`
}

export function generateBaseCode(robot: RobotConfig, numRotations: number, velocity: number): string {
  return `${driveSimplifiedPy}
import hub

${kinematicsSnippet({ ...robot, wheelBase: 1 })}
wb = k.tune_wheel_base(wheel_radius=${robot.wheelRadius}, num_rotations=${numRotations}, velocity=${velocity})
print("wheel_base =", wb)
`
}

export function generateFullCode(robot: RobotConfig): string {
  return `${driveSimplifiedPy}
import hub

${kinematicsSnippet(robot)}
o = Odometry(k)
`
}

export function computeWheelRadius(measuredCm: number, numRotations: number): number {
  return measuredCm / (numRotations * 2 * Math.PI)
}
