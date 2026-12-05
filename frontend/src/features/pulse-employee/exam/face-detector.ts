import { headPose, type FaceObservation } from './face-signals';

/**
 * Nhận diện khuôn mặt ngay trên trình duyệt bằng MediaPipe Face Landmarker. Chỉ tải mô hình (WASM + tệp .task) về máy; khung
 * hình camera không rời máy người làm bài để phân tích — chỉ kết quả (số khuôn mặt, hướng đầu) được dùng.
 * Thư viện được nạp động khi bắt đầu bài làm nên không nằm trong gói chính.
 */

export interface FaceDetector {
  /** Nhận diện một khung hình; timestamp (ms) phải tăng dần. */
  detect(video: HTMLVideoElement, timestamp: number): FaceObservation;
  close(): void;
}

const MEDIAPIPE_VERSION = '1.1.1';
const WASM_URL = import.meta.env.VITE_FACE_WASM_URL || `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = import.meta.env.VITE_FACE_MODEL_URL
  || 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
/**
 * Bộ đếm người thứ hai: BlazeFace "full range" (người ngồi xa camera tới vài mét). Mô hình khuôn mặt chính chỉ là loại tầm
 * gần và thu cả khung hình về 128 điểm ảnh, nên người ngồi phía sau, ngược sáng thường bị bỏ sót.
 */
const COUNT_MODEL_URL = import.meta.env.VITE_FACE_COUNT_MODEL_URL
  || 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_full_range/float16/1/blaze_face_full_range.tflite';

/** Tối đa số khuôn mặt cần đếm — đủ để biết "có người khác". */
const MAX_FACES = 3;
/** Ngưỡng của bộ đếm người: người ngồi sau, ngược sáng đạt ~0,5; khung không người / một người không vượt ngưỡng này. */
const COUNT_CONFIDENCE = 0.45;
/** Hai nửa khung hình chồng lên nhau (theo chiều ngang) — mỗi nửa được phóng to hơn khi đưa vào mô hình. */
const HALVES: [number, number][] = [[0, 0.625], [0.375, 0.625]];
const TILE_WIDTH = 256;
/** Bộ đếm người chạy thưa hơn mô hình chính (mỗi chừng này ms); giữa hai lần dùng lại số đếm gần nhất. */
const COUNT_EVERY_MS = 1000;

interface Box { x: number; y: number; w: number; h: number; score: number }

/** Gộp các khuôn mặt thấy ở cả hai nửa (tâm khung này nằm trong khung đã giữ). */
export function mergeFaceBoxes(boxes: Box[]): Box[] {
  const kept: Box[] = [];
  for (const box of [...boxes].sort((a, b) => b.score - a.score)) {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    if (!kept.some((k) => cx > k.x && cx < k.x + k.w && cy > k.y && cy < k.y + k.h)) kept.push(box);
  }
  return kept;
}

export async function loadFaceDetector(): Promise<FaceDetector> {
  const { FaceDetector: MpFaceDetector, FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const create = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numFaces: MAX_FACES,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFacialTransformationMatrixes: true,
  });
  const landmarker = await create('GPU').catch(() => create('CPU'));
  // Không tải được bộ đếm người thì vẫn nhận diện bằng mô hình chính.
  const createCounter = (delegate: 'GPU' | 'CPU') => MpFaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: COUNT_MODEL_URL, delegate },
    runningMode: 'IMAGE',
    minDetectionConfidence: COUNT_CONFIDENCE,
  });
  const counter = await createCounter('GPU').catch(() => createCounter('CPU')).catch(() => null);
  const tile = document.createElement('canvas');
  const context = tile.getContext('2d');
  let lastCount = 0;
  let lastCountAt = -Infinity;

  /** Số người bộ đếm thấy trên hai nửa khung hình (tăng tương phản nhẹ cho ảnh ngược sáng). */
  const countPeople = (video: HTMLVideoElement): number => {
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!counter || !context || !width || !height) return 0;
    const boxes: Box[] = [];
    for (const [start, share] of HALVES) {
      const sx = width * start;
      const sw = width * share;
      tile.width = TILE_WIDTH;
      tile.height = Math.round((TILE_WIDTH * height) / sw);
      context.filter = 'contrast(1.3)';
      context.drawImage(video, sx, 0, sw, height, 0, 0, tile.width, tile.height);
      context.filter = 'none';
      const scale = sw / tile.width;
      for (const detection of counter.detect(tile).detections) {
        const box = detection.boundingBox;
        if (!box) continue;
        boxes.push({
          x: sx + box.originX * scale,
          y: box.originY * scale,
          w: box.width * scale,
          h: box.height * scale,
          score: detection.categories[0]?.score ?? 0,
        });
      }
    }
    return mergeFaceBoxes(boxes).length;
  };

  return {
    detect(video, timestamp) {
      const result = landmarker.detectForVideo(video, timestamp);
      const main = result.faceLandmarks.length;
      const pose = main > 0 && result.facialTransformationMatrixes[0] ? headPose(result.facialTransformationMatrixes[0].data) : null;
      if (timestamp - lastCountAt >= COUNT_EVERY_MS || timestamp < lastCountAt) {
        lastCount = countPeople(video);
        lastCountAt = timestamp;
      }
      const faces = Math.max(main, lastCount);
      return { faces, yaw: pose?.yaw ?? null, pitch: pose?.pitch ?? null };
    },
    close() {
      landmarker.close();
      counter?.close();
    },
  };
}
