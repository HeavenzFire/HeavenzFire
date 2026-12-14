self.onmessage = async event => {
  if (event.data?.type !== "telemetry-test") return;
  try {
    const response = await fetch("/telemetry/flush", {
      method: "POST",
      body: JSON.stringify({ source: "worker" })
    });
    self.postMessage({
      status: response.status,
      marker: response.headers.get("X-Integrity-Lab")
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
