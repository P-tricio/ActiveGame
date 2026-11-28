import type { LaneConfig, TrackingSample } from '../types';

/**
 * Dibuja la cámara espejada con el carril útil configurable y el punto de tracking en vivo.
 */
export function renderCalibrationPreview(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement | null,
  lane: LaneConfig,
  sample: TrackingSample,
  cameraReady: boolean
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  const targetW = Math.max(320, Math.round(rect.width || 640));
  const targetH = Math.max(180, Math.round(rect.height || 360));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (cameraReady && video && video.readyState >= 2) {
    ctx.save();
    // Espejado horizontal para que el usuario se vea como en un espejo
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.fillStyle = '#141210';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#A8A194';
    ctx.font = '600 15px "Chakra Petch", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Pulsa "Jugar con cámara" para activar la vista en vivo', w * 0.5, h * 0.5, w - 24);
  }

  // Zonas fuera del carril útil
  const leftBound = Math.max(0, lane.laneCenter - lane.laneWidth * 0.5) * w;
  const rightBound = Math.min(1, lane.laneCenter + lane.laneWidth * 0.5) * w;

  ctx.fillStyle = 'rgba(20, 18, 16, 0.62)';
  if (leftBound > 0) ctx.fillRect(0, 0, leftBound, h);
  if (rightBound < w) ctx.fillRect(rightBound, 0, w - rightBound, h);

  // Límites naranja señal del carril útil
  ctx.strokeStyle = '#FF521B';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(leftBound, 0);
  ctx.lineTo(leftBound, h);
  ctx.moveTo(rightBound, 0);
  ctx.lineTo(rightBound, h);
  ctx.stroke();
  ctx.setLineDash([]);

  // Línea central del carril
  const centerX = lane.laneCenter * w;
  ctx.strokeStyle = 'rgba(239, 236, 228, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(centerX, 0);
  ctx.lineTo(centerX, h);
  ctx.stroke();

  // Puntos detectados (hombros/caderas y punto activo)
  const { overlayPoints } = sample;
  const drawJoint = (pt: { x: number; y: number } | null, color: string, r = 5) => {
    if (!pt) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.x * w, pt.y * h, r, 0, Math.PI * 2);
    ctx.fill();
  };

  drawJoint(overlayPoints.leftShoulder, 'rgba(235, 184, 61, 0.9)');
  drawJoint(overlayPoints.rightShoulder, 'rgba(235, 184, 61, 0.9)');
  drawJoint(overlayPoints.leftHip, 'rgba(105, 222, 110, 0.92)');
  drawJoint(overlayPoints.rightHip, 'rgba(16, 185, 129, 0.9)');
  drawJoint(overlayPoints.leftWrist, 'rgba(56, 189, 248, 0.92)', 6);
  drawJoint(overlayPoints.rightWrist, 'rgba(56, 189, 248, 0.92)', 6);
  drawJoint(overlayPoints.leftFoot, 'rgba(255, 82, 27, 0.92)', 6);
  drawJoint(overlayPoints.rightFoot, 'rgba(255, 82, 27, 0.92)', 6);

  if (overlayPoints.activeMid) {
    const px = overlayPoints.activeMid.x * w;
    const py = overlayPoints.activeMid.y * h;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.fillStyle =
      sample.source === 'hips' ? '#10B981' : sample.source === 'shoulders' ? '#F59E0B' : '#EF4444';
    ctx.beginPath();
    ctx.arc(px, py, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
