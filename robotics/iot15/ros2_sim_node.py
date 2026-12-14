""""ROS 2 simulation-only command gate; never connects to physical hardware."""
try:
    import rclpy
    from rclpy.node import Node
    from sensor_msgs.msg import JointState
    from trajectory_msgs.msg import JointTrajectory, JointTrajectoryPoint
except ImportError as exc:
    raise RuntimeError("ROS 2 dependencies missing; install a supported ROS 2 Python environment") from exc
from .safety import JointLimit, JointSample, MotionRequest, SafetyGate

class IOT15SimulationNode(Node):
    def __init__(self):
        super().__init__("iot15_robotics_sim_gate")
        self.declare_parameter("simulation_only", True)
        self.declare_parameter("operator_authorized", False)
        self.declare_parameter("joint_names", ["joint_1", "joint_2", "joint_3", "joint_4", "joint_5", "joint_6"])
        self.declare_parameter("limits_json", "{}")
        self.declare_parameter("state_topic", "/simulation/joint_states")
        self.declare_parameter("command_topic", "/simulation/joint_trajectory_controller/joint_trajectory")
        if not bool(self.get_parameter("simulation_only").value): raise RuntimeError("physical actuation is disabled by IOT-15 policy")
        state_topic = str(self.get_parameter("state_topic").value)
        command_topic = str(self.get_parameter("command_topic").value)
        if not state_topic.startswith("/simulation/") or not command_topic.startswith("/simulation/"):
            raise RuntimeError("IOT-15 ROS topics must remain under the /simulation/ namespace")
        import json
        names = list(self.get_parameter("joint_names").value)
        raw = json.loads(str(self.get_parameter("limits_json").value))
        limits = []
        for name in names:
            item = raw.get(name)
            if not isinstance(item, dict): raise RuntimeError("missing explicit limits for " + name)
            limits.append(JointLimit(name, float(item["lower"]), float(item["upper"]), float(item["max_velocity"]), float(item["max_effort"])))
        self._names = names
        self._gate = SafetyGate(limits)
        self._sub = self.create_subscription(JointState, state_topic, self._on_state, 10)
        self._pub = self.create_publisher(JointTrajectory, command_topic, 10)
        self.get_logger().warning("SIMULATION ONLY: topics are restricted to /simulation/")
    def _on_state(self, msg):
        index = {name: i for i, name in enumerate(msg.name)}
        if any(name not in index for name in self._names): self._gate.emergency_stop("joint_name_mismatch"); return
        samples = []
        for name in self._names:
            i = index[name]
            if i >= len(msg.position) or i >= len(msg.velocity) or i >= len(msg.effort): self._gate.emergency_stop("incomplete_joint_state"); return
            samples.append(JointSample(msg.position[i], msg.velocity[i], msg.effort[i]))
        result = self._gate.observe_state(samples, self.get_clock().now().nanoseconds / 1e9)
        if not result.allowed: self.get_logger().error("motion inhibited: " + result.reason)
    def reset_for_simulation(self, physical_estop_released: bool):
        return self._gate.reset(operator_authorized=bool(self.get_parameter("operator_authorized").value), physical_estop_released=physical_estop_released, state_valid=True).allowed
    def publish_simulated_target(self, positions, velocities, efforts):
        now = self.get_clock().now().nanoseconds / 1e9
        req = MotionRequest(tuple(positions), tuple(velocities), tuple(efforts), bool(self.get_parameter("operator_authorized").value), simulation_only=True)
        result = self._gate.authorize(req, now_s=now)
        if not result.allowed: self.get_logger().warning("trajectory rejected: " + result.reason); return False
        msg = JointTrajectory(); msg.joint_names = self._names
        point = JointTrajectoryPoint(); point.positions = positions; point.velocities = velocities; point.effort = efforts
        point.time_from_start.sec = 1; msg.points = [point]; self._pub.publish(msg)
        return True

def main(args=None):
    rclpy.init(args=args); node = IOT15SimulationNode()
    try: rclpy.spin(node)
    finally: node.destroy_node(); rclpy.shutdown()

if __name__ == "__main__": main()
