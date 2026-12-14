/**
 * Opt-in, in-browser webcam controller. No upload, recording, storage or
 * background acquisition. The host must supply an explicit user gesture.
 */
export class LocalWebcamController {
  constructor({ mediaDevices = globalThis.navigator?.mediaDevices, videoElement,
    onState = () => {} } = {}) {
    if (!mediaDevices?.getUserMedia || !videoElement) throw new TypeError("WEBCAM_DEPENDENCIES_REQUIRED");
    this.mediaDevices = mediaDevices;
    this.video = videoElement;
    this.onState = onState;
    this.stream = null;
    this.active = false;
  }

  async enableFromUserGesture({ width = 1280, height = 720, frameRate = 30 } = {}) {
    if (this.active) return { active: true, alreadyActive: true };
    this.onState({ state: "requesting_permission" });
    try {
      const stream = await this.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: frameRate, max: 30 } }
      });
      this.stream = stream;
      this.video.srcObject = stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      this.active = true;
      for (const track of stream.getVideoTracks()) track.addEventListener("ended", () => this.disable());
      this.onState({ state: "active", localOnly: true, recording: false });
      return { active: true, localOnly: true };
    } catch (error) {
      this.disable();
      this.onState({ state: "unavailable", reason: error?.name ?? "UNKNOWN" });
      throw error;
    }
  }

  disable() {
    for (const track of this.stream?.getTracks?.() ?? []) track.stop();
    this.stream = null;
    this.video.pause?.();
    this.video.srcObject = null;
    this.active = false;
    this.onState({ state: "off" });
  }
}
