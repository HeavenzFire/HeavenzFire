# IOT-15 Robotics — ROS 2 simulation-first integration

**Status:** safety-gate prototype and ROS 2 simulation adapter scaffold. Not safety-rated; not approved for physical actuation.

## Scope
- Pure-Python fail-closed motion gate, independent of ROS 2 and vendor hardware.
- Optional ROS 2 rclpy adapter for joint-state observation and simulation trajectory publication.
- Explicit per-joint position, velocity, and effort bounds.
- Latched emergency stop, operator-authorized reset, state freshness watchdog, and command validation.
- CI runs deterministic unit tests only; it never connects to a robot or publishes to a physical controller.

## Safety boundary
This work is simulation only. The ROS 2 adapter requires simulation_only=true and raises during startup if false. Launch only in an isolated simulator namespace with simulated joint_states and simulated trajectory controller. Do not bridge this topic to physical hardware. A software gate is not a substitute for a safety-rated E-stop circuit, safety PLC, guarded workspace, risk assessment, or vendor safety controller. No physical arm, gripper, mobile base, or actuator has been commissioned or tested.

## ROS 2 integration
1. Install a supported ROS 2 distribution with rclpy, sensor_msgs, and trajectory_msgs.
2. Place this package in a ROS 2 Python workspace or add the repository root to PYTHONPATH.
3. Start a simulator and its simulated joint-state publisher/controller in an isolated namespace.
4. Configure joint_names, limits_json, state_topic, and command_topic for that simulator. Supply lower, upper, max_velocity, and max_effort for every joint.
5. Keep simulation_only=true. operator_authorized defaults to false and must be deliberately enabled for a supervised simulation session.
6. Call reset_for_simulation only after confirming the simulator's E-stop state. This scaffold does not infer physical E-stop status.

Example limits JSON: {"joint_1":{"lower":-1.0,"upper":1.0,"max_velocity":1.0,"max_effort":2.0}}

## Local tests
From repository root: python -m unittest robotics.iot15.test_safety -v

ROS 2 runtime tests require a separately provisioned simulator and are not represented as passing in ordinary CI.

## Deferred before any hardware work
- Identify exact Zach-owned arm, firmware, safety controller, end effector, and vendor interface.
- Complete formal hazard analysis and risk assessment for the actual cell.
- Validate hardwired E-stop, protective stop, safe torque off, guarding, and restart prevention independently of this software.
- Add vendor-specific adapter only behind a separately reviewed hardware authorization boundary.
- Conduct simulation and hardware-in-the-loop validation under qualified supervision; no production deployment from this branch.
