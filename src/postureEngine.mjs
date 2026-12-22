export const LANDMARK = Object.freeze({
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24
});

export const ISSUE_META = Object.freeze({
  lowHead: {
    label: "低头",
    weight: 22,
    advice: "抬高视线，让屏幕上沿接近眼平线。"
  },
  sideLean: {
    label: "头部偏移",
    weight: 14,
    advice: "让鼻尖回到双肩中线附近。"
  },
  shoulderTilt: {
    label: "肩膀倾斜",
    weight: 16,
    advice: "放松两侧肩膀，检查鼠标和扶手高度。"
  },
  forwardLean: {
    label: "离屏幕过近",
    weight: 18,
    advice: "背部靠回椅背，拉开眼睛和屏幕距离。"
  },
  outOfFrame: {
    label: "识别不稳定",
    weight: 24,
    advice: "让头部和双肩完整出现在画面里。"
  }
});

export const DEFAULT_THRESHOLDS = Object.freeze({
  lowHead: 0.18,
  sideLean: 0.14,
  shoulderTilt: 0.12,
  forwardLean: 0.1,
  minConfidence: 0.55
});

const IMPORTANT_POINTS = [
  LANDMARK.nose,
  LANDMARK.leftEar,
  LANDMARK.rightEar,
  LANDMARK.leftShoulder,
  LANDMARK.rightShoulder,
  LANDMARK.leftHip,
  LANDMARK.rightHip
];

export const CALIBRATION_POINTS = Object.freeze([
  { key: "nose", label: "鼻尖", index: LANDMARK.nose },
  { key: "leftEar", label: "左耳", index: LANDMARK.leftEar },
  { key: "rightEar", label: "右耳", index: LANDMARK.rightEar },
  { key: "leftShoulder", label: "左肩", index: LANDMARK.leftShoulder },
  { key: "rightShoulder", label: "右肩", index: LANDMARK.rightShoulder },
  { key: "leftHip", label: "左髋", index: LANDMARK.leftHip },
  { key: "rightHip", label: "右髋", index: LANDMARK.rightHip }
]);

export function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

function pointVisibility(point) {
  if (!point) return 0;
  if (typeof point.visibility === "number") return point.visibility;
  if (typeof point.presence === "number") return point.presence;
  return 1;
}

function validPoint(point) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function average(points) {
  const usable = points.filter(validPoint);
  if (!usable.length) return null;
  return usable.reduce(
    (sum, point) => ({
      x: sum.x + point.x / usable.length,
      y: sum.y + point.y / usable.length,
      z: sum.z + (Number.isFinite(point.z) ? point.z : 0) / usable.length,
      visibility: sum.visibility + pointVisibility(point) / usable.length
    }),
    { x: 0, y: 0, z: 0, visibility: 0 }
  );
}

function distance(a, b) {
  if (!validPoint(a) || !validPoint(b)) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function landmark(landmarks, index) {
  return Array.isArray(landmarks) ? landmarks[index] : undefined;
}

export function assessCalibrationQuality(landmarks, options = {}) {
  const minConfidence = options.minConfidence ?? 0.72;
  const minShoulderWidth = options.minShoulderWidth ?? 0.07;
  const metrics = extractMetrics(landmarks);
  const missingPoints = CALIBRATION_POINTS.filter(({ index }) => {
    const point = landmark(landmarks, index);
    return !validPoint(point) || pointVisibility(point) < minConfidence;
  }).map(({ label }) => label);
  const valid =
    missingPoints.length === 0 &&
    metrics.confidence >= minConfidence &&
    metrics.shoulderWidth >= minShoulderWidth;
  const rating = valid && metrics.confidence >= 0.88 ? "excellent" : valid ? "usable" : "poor";
  const message = valid
    ? rating === "excellent"
      ? "校准质量优秀"
      : "校准质量可用"
    : missingPoints.length
      ? `关键点不完整：${missingPoints.join("、")}`
      : "距离或光线不足，双肩宽度识别偏低";
  const advice = valid
    ? "可以开始记录坐姿变化"
    : "";

  return {
    valid,
    rating,
    message,
    advice,
    missingPoints,
    metrics
  };
}

export function extractMetrics(landmarks) {
  const leftShoulder = landmark(landmarks, LANDMARK.leftShoulder);
  const rightShoulder = landmark(landmarks, LANDMARK.rightShoulder);
  const shoulderCenter = average([leftShoulder, rightShoulder]);
  const headCenter = average([
    landmark(landmarks, LANDMARK.nose),
    landmark(landmarks, LANDMARK.leftEar),
    landmark(landmarks, LANDMARK.rightEar)
  ]);
  const hipCenter = average([
    landmark(landmarks, LANDMARK.leftHip),
    landmark(landmarks, LANDMARK.rightHip)
  ]);
  const shoulderWidth = distance(leftShoulder, rightShoulder);
  const safeWidth = shoulderWidth || 0.001;
  const confidence =
    IMPORTANT_POINTS.reduce((sum, index) => sum + pointVisibility(landmark(landmarks, index)), 0) /
    IMPORTANT_POINTS.length;

  if (!shoulderCenter || !headCenter || shoulderWidth <= 0) {
    return {
      confidence: 0,
      shoulderWidth: 0,
      neckDrop: 0,
      headOffsetX: 0,
      shoulderTilt: 0,
      torsoLeanX: 0,
      headZ: 0
    };
  }

  return {
    confidence,
    shoulderWidth,
    neckDrop: (headCenter.y - shoulderCenter.y) / safeWidth,
    headOffsetX: (headCenter.x - shoulderCenter.x) / safeWidth,
    shoulderTilt: ((leftShoulder?.y ?? 0) - (rightShoulder?.y ?? 0)) / safeWidth,
    torsoLeanX: hipCenter ? (shoulderCenter.x - hipCenter.x) / safeWidth : 0,
    headZ: headCenter.z || 0,
    shoulderZ:
      ((Number.isFinite(leftShoulder?.z) ? leftShoulder.z : 0) +
        (Number.isFinite(rightShoulder?.z) ? rightShoulder.z : 0)) /
      2
  };
}

export function tuneThresholds(sensitivity = 3) {
  const level = clamp(Number(sensitivity) || 3, 1, 5);
  const multiplier = 1.2 - (level - 1) * 0.1;
  return {
    ...DEFAULT_THRESHOLDS,
    lowHead: DEFAULT_THRESHOLDS.lowHead * multiplier,
    sideLean: DEFAULT_THRESHOLDS.sideLean * multiplier,
    shoulderTilt: DEFAULT_THRESHOLDS.shoulderTilt * multiplier,
    forwardLean: DEFAULT_THRESHOLDS.forwardLean * multiplier
  };
}

export function createCalibration(landmarks, createdAt = Date.now()) {
  const quality = assessCalibrationQuality(landmarks);
  const metrics = extractMetrics(landmarks);
  return {
    createdAt,
    quality,
    metrics,
    valid: quality.valid
  };
}

export function smoothScore(previousScore, nextScore, options = {}) {
  if (!Number.isFinite(nextScore)) return previousScore ?? null;
  if (!Number.isFinite(previousScore)) return Math.round(nextScore);
  const alpha = options.alpha ?? 0.32;
  const maxStep = options.maxStep ?? 7;
  const blended = previousScore + (nextScore - previousScore) * alpha;
  const delta = clamp(blended - previousScore, -maxStep, maxStep);
  return Math.round(previousScore + delta);
}

function issueFromValue(key, value, threshold) {
  const severity = clamp(value / threshold, 0, 1.6);
  const active = value >= threshold;
  return {
    key,
    label: ISSUE_META[key].label,
    value,
    threshold,
    severity,
    active,
    advice: ISSUE_META[key].advice
  };
}

export function evaluatePosture(landmarks, calibration, options = {}) {
  const thresholds = options.thresholds || tuneThresholds(options.sensitivity);
  const metrics = extractMetrics(landmarks);
  const base = calibration?.metrics || metrics;
  const values = {
    lowHead: Math.max(0, metrics.neckDrop - base.neckDrop),
    sideLean: Math.abs(metrics.headOffsetX - base.headOffsetX),
    shoulderTilt: Math.abs(metrics.shoulderTilt - base.shoulderTilt),
    forwardLean: Math.max(
      0,
      (metrics.shoulderWidth - base.shoulderWidth) / Math.max(base.shoulderWidth, 0.001),
      Math.abs(metrics.torsoLeanX - base.torsoLeanX) * 0.95,
      (base.headZ - metrics.headZ) * 1.8,
      (base.shoulderZ - metrics.shoulderZ) * 1.2
    )
  };

  const issues = [
    issueFromValue("lowHead", values.lowHead, thresholds.lowHead),
    issueFromValue("sideLean", values.sideLean, thresholds.sideLean),
    issueFromValue("shoulderTilt", values.shoulderTilt, thresholds.shoulderTilt),
    issueFromValue("forwardLean", values.forwardLean, thresholds.forwardLean)
  ];

  if (metrics.confidence < thresholds.minConfidence || metrics.shoulderWidth < 0.04) {
    issues.push({
      key: "outOfFrame",
      label: ISSUE_META.outOfFrame.label,
      value: 1,
      threshold: 1,
      severity: 1,
      active: true,
      advice: ISSUE_META.outOfFrame.advice
    });
  }

  const activeIssues = issues.filter((issue) => issue.active);
  const penalty = issues.reduce((sum, issue) => {
    const softStart = 0.55;
    const softSeverity = clamp((issue.severity - softStart) / (1.35 - softStart), 0, 1.25);
    return sum + ISSUE_META[issue.key].weight * softSeverity;
  }, 0);
  const score = Math.round(clamp(100 - penalty, 0, 100));

  return {
    score,
    metrics,
    issues,
    activeIssues,
    primaryIssue: activeIssues[0] || null,
    status: activeIssues.length ? "needsAttention" : "good"
  };
}

export function createAlertTracker() {
  return {
    activeSince: {},
    lastAlertAt: {},
    alertCount: 0
  };
}

export function updateAlertTracker(tracker, activeIssues, now = Date.now(), delayMs = 10000) {
  const activeKeys = new Set(activeIssues.map((issue) => issue.key));
  for (const issue of activeIssues) {
    if (!tracker.activeSince[issue.key]) {
      tracker.activeSince[issue.key] = now;
    }
  }
  for (const key of Object.keys(tracker.activeSince)) {
    if (!activeKeys.has(key)) {
      delete tracker.activeSince[key];
    }
  }

  const alerts = activeIssues.filter((issue) => {
    const since = tracker.activeSince[issue.key] || now;
    const lastAlertAt = tracker.lastAlertAt[issue.key] || 0;
    const persistent = now - since >= delayMs;
    const cooledDown = !lastAlertAt || now - lastAlertAt >= Math.max(delayMs, 12000);
    if (persistent && cooledDown) {
      tracker.lastAlertAt[issue.key] = now;
      tracker.alertCount += 1;
      return true;
    }
    return false;
  });

  return {
    alerts,
    activeForMs: Object.fromEntries(
      Object.entries(tracker.activeSince).map(([key, since]) => [key, now - since])
    )
  };
}

export function createEmptySessionStats(startedAt = Date.now()) {
  return {
    startedAt,
    lastRecordedAt: startedAt,
    frames: 0,
    scoreSum: 0,
    goodFrames: 0,
    goodStreakMs: 0,
    issueCounts: {},
    latestScore: null
  };
}

export function recordFrame(stats, evaluation, now = Date.now()) {
  const delta = Math.max(0, now - (stats.lastRecordedAt || now));
  stats.lastRecordedAt = now;
  stats.frames += 1;
  stats.scoreSum += evaluation.score;
  stats.latestScore = evaluation.score;
  if (!evaluation.activeIssues.length) {
    stats.goodFrames += 1;
    stats.goodStreakMs += delta;
  } else {
    stats.goodStreakMs = 0;
  }
  for (const issue of evaluation.activeIssues) {
    stats.issueCounts[issue.key] = (stats.issueCounts[issue.key] || 0) + 1;
  }
  return stats;
}

export function summarizeSession(stats) {
  const averageScore = stats.frames ? Math.round(stats.scoreSum / stats.frames) : null;
  const goodRatio = stats.frames ? Math.round((stats.goodFrames / stats.frames) * 100) : 0;
  const worstIssueKey =
    Object.entries(stats.issueCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return {
    averageScore,
    goodRatio,
    worstIssueKey,
    worstIssueLabel: worstIssueKey ? ISSUE_META[worstIssueKey].label : "暂无",
    goodStreakMs: stats.goodStreakMs
  };
}

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export function createDemoLandmarks(phase = "good") {
  const landmarks = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.97
  }));
  const shoulderWidth = phase === "forwardLean" ? 0.21 : 0.16;
  const leftX = 0.5 - shoulderWidth / 2;
  const rightX = 0.5 + shoulderWidth / 2;
  const shoulderYLeft = phase === "shoulderTilt" ? 0.405 : 0.45;
  const shoulderYRight = phase === "shoulderTilt" ? 0.47 : 0.45;
  const headOffset = phase === "sideLean" ? 0.035 : 0;
  const headDrop = phase === "lowHead" ? 0.052 : 0;
  const torsoOffset = phase === "forwardLean" ? 0.035 : 0;

  landmarks[LANDMARK.leftShoulder] = {
    x: leftX,
    y: shoulderYLeft,
    z: 0,
    visibility: 0.98
  };
  landmarks[LANDMARK.rightShoulder] = {
    x: rightX,
    y: shoulderYRight,
    z: 0,
    visibility: 0.98
  };
  landmarks[LANDMARK.leftHip] = {
    x: 0.45 - torsoOffset,
    y: 0.68,
    z: 0,
    visibility: 0.95
  };
  landmarks[LANDMARK.rightHip] = {
    x: 0.55 - torsoOffset,
    y: 0.68,
    z: 0,
    visibility: 0.95
  };
  landmarks[LANDMARK.nose] = {
    x: 0.5 + headOffset,
    y: 0.29 + headDrop,
    z: phase === "forwardLean" ? -0.08 : 0,
    visibility: 0.98
  };
  landmarks[LANDMARK.leftEar] = {
    x: 0.47 + headOffset,
    y: 0.32 + headDrop,
    z: phase === "forwardLean" ? -0.08 : 0,
    visibility: 0.95
  };
  landmarks[LANDMARK.rightEar] = {
    x: 0.53 + headOffset,
    y: 0.32 + headDrop,
    z: phase === "forwardLean" ? -0.08 : 0,
    visibility: 0.95
  };
  return landmarks;
}
