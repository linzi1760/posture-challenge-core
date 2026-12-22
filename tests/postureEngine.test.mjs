import assert from "node:assert/strict";
import {
  assessCalibrationQuality,
  createAlertTracker,
  createCalibration,
  createDemoLandmarks,
  createEmptySessionStats,
  evaluatePosture,
  formatDuration,
  recordFrame,
  smoothScore,
  summarizeSession,
  updateAlertTracker
} from "../src/postureEngine.mjs";

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

const baseline = createDemoLandmarks("good");
const calibration = createCalibration(baseline, 0);

test("calibration from a complete sitting pose is valid", () => {
  assert.equal(calibration.valid, true);
  assert.equal(calibration.quality.valid, true);
  assert.ok(calibration.metrics.shoulderWidth > 0.1);
});

test("calibration quality rejects incomplete keypoints", () => {
  const incomplete = structuredClone(baseline);
  incomplete[23].visibility = 0.1;
  incomplete[24].visibility = 0.1;
  const quality = assessCalibrationQuality(incomplete);
  assert.equal(quality.valid, false);
  assert.equal(quality.advice, "");
  assert.ok(quality.missingPoints.includes("左髋"));
  assert.ok(quality.missingPoints.includes("右髋"));
});

test("score smoothing limits abrupt display jumps", () => {
  assert.equal(smoothScore(null, 100), 100);
  assert.equal(smoothScore(100, 40, { alpha: 1, maxStep: 7 }), 93);
  assert.equal(smoothScore(50, 90, { alpha: 0.25, maxStep: 20 }), 60);
});

test("baseline pose scores high and has no active issue", () => {
  const result = evaluatePosture(baseline, calibration, { sensitivity: 3 });
  assert.ok(result.score >= 95);
  assert.equal(result.activeIssues.length, 0);
});

test("low head posture is detected", () => {
  const result = evaluatePosture(createDemoLandmarks("lowHead"), calibration, { sensitivity: 3 });
  assert.ok(result.activeIssues.some((issue) => issue.key === "lowHead"));
  assert.ok(result.score < 90);
});

test("shoulder tilt posture is detected", () => {
  const result = evaluatePosture(createDemoLandmarks("shoulderTilt"), calibration, {
    sensitivity: 3
  });
  assert.ok(result.activeIssues.some((issue) => issue.key === "shoulderTilt"));
});

test("side leaning head posture is detected", () => {
  const result = evaluatePosture(createDemoLandmarks("sideLean"), calibration, { sensitivity: 3 });
  assert.ok(result.activeIssues.some((issue) => issue.key === "sideLean"));
});

test("forward leaning or moving too close is detected", () => {
  const result = evaluatePosture(createDemoLandmarks("forwardLean"), calibration, {
    sensitivity: 3
  });
  assert.ok(result.activeIssues.some((issue) => issue.key === "forwardLean"));
});

test("mild move toward the screen is detected with default sensitivity", () => {
  const landmarks = structuredClone(baseline);
  landmarks[11].x = 0.411;
  landmarks[12].x = 0.589;
  landmarks[0].z = -0.025;
  landmarks[7].z = -0.025;
  landmarks[8].z = -0.025;
  const result = evaluatePosture(landmarks, calibration, { sensitivity: 3 });
  assert.ok(result.activeIssues.some((issue) => issue.key === "forwardLean"));
});

test("alert tracker waits for persistent issues before alerting", () => {
  const tracker = createAlertTracker();
  const result = evaluatePosture(createDemoLandmarks("lowHead"), calibration, { sensitivity: 3 });
  const first = updateAlertTracker(tracker, result.activeIssues, 1000, 8000);
  const second = updateAlertTracker(tracker, result.activeIssues, 7000, 8000);
  const third = updateAlertTracker(tracker, result.activeIssues, 9200, 8000);
  assert.equal(first.alerts.length, 0);
  assert.equal(second.alerts.length, 0);
  assert.equal(third.alerts.length, 1);
  assert.equal(tracker.alertCount, 1);
});

test("session summary tracks good ratio and worst issue", () => {
  const stats = createEmptySessionStats(0);
  recordFrame(stats, evaluatePosture(baseline, calibration), 1000);
  recordFrame(stats, evaluatePosture(createDemoLandmarks("lowHead"), calibration), 2000);
  recordFrame(stats, evaluatePosture(createDemoLandmarks("lowHead"), calibration), 3000);
  const summary = summarizeSession(stats);
  assert.equal(summary.goodRatio, 33);
  assert.equal(summary.worstIssueKey, "lowHead");
  assert.ok(summary.averageScore < 100);
});

test("duration formatting uses minute and second pairs", () => {
  assert.equal(formatDuration(61000), "01:01");
});
