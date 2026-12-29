'use strict';

/** Clamp a value between a minimum and maximum. */
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Bottom-right resting place for the floating square inside a display work area. */
function defaultOverlayPosition(workArea, size, margin = 24) {
  return {
    x: workArea.x + workArea.width - size.width - margin,
    y: workArea.y + workArea.height - size.height - margin,
  };
}

/** Keep the whole collapsed square inside the visible work area. */
function fitPosition(position, size, workArea, margin = 8) {
  return {
    x: Math.round(clamp(position.x, workArea.x + margin, workArea.x + workArea.width - size.width - margin)),
    y: Math.round(clamp(position.y, workArea.y + margin, workArea.y + workArea.height - size.height - margin)),
  };
}

/**
 * Expand up and to the left of the resting square so the bottom-right corner
 * stays in the same place. Clamp the result so the panel never leaves the screen.
 */
function expandedBounds(base, collapsed, expanded, workArea, margin = 8) {
  const width = Math.min(expanded.width, Math.max(collapsed.width, workArea.width - margin * 2));
  const height = Math.min(expanded.height, Math.max(collapsed.height, workArea.height - margin * 2));
  return {
    x: Math.round(clamp(base.x + collapsed.width - width, workArea.x + margin, workArea.x + workArea.width - width - margin)),
    y: Math.round(clamp(base.y + collapsed.height - height, workArea.y + margin, workArea.y + workArea.height - height - margin)),
    width,
    height,
  };
}

module.exports = { clamp, defaultOverlayPosition, expandedBounds, fitPosition };
