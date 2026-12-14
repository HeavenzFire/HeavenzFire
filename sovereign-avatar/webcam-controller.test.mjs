import test from "node:test";
import assert from "node:assert/strict";
import { LocalWebcamController } from "./webcam-controller.mjs";

test("webcam remains off until explicit enable", () => {
  let requested = false;
  const controller = new LocalWebcamController({
    mediaDevices: { getUserMedia: async () => { requested = true; return { getTracks: () => [] }; } },
    videoElement: { play: async () => {}, pause() {}, srcObject: null }
  });
  assert.equal(controller.active, false);
  assert.equal(requested, false);
});
test("disable stops every track and clears the video element", () => {
  let stopped = 0;
  const video = { play: async () => {}, pause() {}, srcObject: null };
  const controller = new LocalWebcamController({
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() { stopped++; } }] }) },
    videoElement: video
  });
  controller.stream = { getTracks: () => [{ stop() { stopped++; } }] };
  controller.active = true;
  controller.disable();
  assert.equal(stopped, 1);
  assert.equal(controller.active, false);
  assert.equal(video.srcObject, null);
});
