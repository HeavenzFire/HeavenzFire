# IOT-15 Evidence Record

- Repository: HeavenzFire/HeavenzFire
- Workstream: IOT-15 Robotics
- Branch: feat/iot-15-ros2-robotics-sim-first-20261214
- Base: main
- Latest observed branch head before this evidence update: b6c4f6558ec644384284944995b4776c0cfac93f
- Scope: fail-closed Python motion gate; ROS 2 simulation-only adapter; unit tests; safety and integration notes.
- Hardware scope: Zach-owned devices only. No hardware was accessed or actuated.
- Network scope: no robot discovery, vendor endpoint, or remote device connection is implemented.
- CI run: https://github.com/HeavenzFire/HeavenzFire/actions/runs/49405352462
- CI-tested commit: c5909fa83b6d0a85cb6001699e41c555e12d9624
- Exact command: python -m unittest robotics.iot15.test_safety -v
- Observed result: 10 tests ran; all 10 passed; unittest reported OK; workflow run conclusion success.
- CI caveat: post-job checkout cleanup emitted an unrelated warning because repository submodule path planetary-mesh-global has no URL in .gitmodules. The test step itself completed successfully.
- Test scope: pure-Python gate only. The later ROS topic namespace restriction commit was not compiled or exercised by ROS 2 CI; no ROS simulator or hardware was provisioned.
- Independent review: Muse pending.
- Human approval: Zach pending.
- Merge status: not merged; main must remain unchanged.

## Known limitations
- Not a safety-rated system or certified robot controller.
- ROS 2 adapter is a simulation integration scaffold; it requires a separately provisioned ROS 2 simulator.
- ROS state and command topics are constrained to the /simulation/ namespace. This is a software guard, not a security boundary against privileged remapping or malicious ROS graph configuration.
- Software reset accepts an explicit physical_estop_released assertion; it does not read a physical E-stop circuit.
- No collision geometry, force/torque sensing, safe zones, tool-center-point calibration, or robot-specific kinematics are provided.
