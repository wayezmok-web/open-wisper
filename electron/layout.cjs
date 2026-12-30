'use strict';

/** Clamp a value between a minimum and maximum. */
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Bottom-right resting place inside a display work area. */
function defaultOverlayPosition(workArea, size, margin = 24) {
  return {
    x: workArea.x + workArea.width - size.width - margin,
    y: workArea.y + workArea.height - size.height - margin,
  };
}

/** Keep a window fully inside the visible work area. */
function fitPosition(position, size, workArea, margin = 8) {
  return {
    x: Math.round(clamp(position.x, workArea.x + margin, workArea.x + workArea.width - size.width - margin)),
    y: Math.round(clamp(position.y, workArea.y + margin, workArea.y + workArea.height - size.height - margin)),
  };
}

/**
 * Place the bubble next to the focused text field. It sits just below the field,
 * aligned with the field's right edge. If there is no room below, it moves above
 * the field. The result stays inside the work area.
 */
function bubbleNearField(field, windowSize, workArea, margin = 8) {
  const gap = 6;
  const minX = workArea.x + margin;
  const maxX = workArea.x + workArea.width - windowSize.width - margin;
  const minY = workArea.y + margin;
  const maxY = workArea.y + workArea.height - windowSize.height - margin;

  let x = field.x + field.width - windowSize.width;
  let y = field.y + field.height + gap;

  if (y > maxY) {
    const above = field.y - gap - windowSize.height;
    y = above >= minY ? above : maxY;
  }

  return {
    x: Math.round(clamp(x, minX, maxX)),
    y: Math.round(clamp(y, minY, maxY)),
  };
}

/**
 * Grow an expanded panel out of the collapsed bubble. The top-right corner of
 * the expanded panel stays where the bubble's top-right corner was, so the bar
 * grows to the left and down from the bubble.
 */
function anchorBounds(point, size, targetSize, workArea, margin = 8) {
  const width = Math.min(targetSize.width, Math.max(size.width, workArea.width - margin * 2));
  const height = Math.min(targetSize.height, Math.max(size.height, workArea.height - margin * 2));
  return {
    x: Math.round(
      clamp(point.x + size.width - width, workArea.x + margin, workArea.x + workArea.width - width - margin),
    ),
    y: Math.round(clamp(point.y, workArea.y + margin, workArea.y + workArea.height - height - margin)),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/** Center a panel in a work area. */
function centerPosition(workArea, size, margin = 8) {
  const width = Math.min(size.width, workArea.width - margin * 2);
  const height = Math.min(size.height, workArea.height - margin * 2);
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width: Math.round(width),
    height: Math.round(height),
  };
}

module.exports = {
  clamp,
  defaultOverlayPosition,
  fitPosition,
  bubbleNearField,
  anchorBounds,
  centerPosition,
};
