/** Normalized endpoints shared by native preview and offscreen export. */
export function gradientEndpoints(width: number, height: number, angleDegrees = 90) {
  const angle = angleDegrees * Math.PI / 180;
  const half = Math.max(width, height) / 2;
  const x = Math.cos(angle) * half / width;
  const y = Math.sin(angle) * half / height;
  return { start: { x: 0.5 - x, y: 0.5 - y }, end: { x: 0.5 + x, y: 0.5 + y } };
}
