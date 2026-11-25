// SuperPNJ — components/qr/index.ts — ekspor publik modul QR presensi.
export { QrDisplay, default as QrDisplayDefault } from './QrDisplay'
export { ManualCodeInput } from './ManualCodeInput'
export { QrScannerView } from './QrScanner'
export {
  MANUAL_CODE_ALPHABET,
  AMBIGUOUS_CHARS,
  MANUAL_CODE_LENGTH,
  GRACE_PERIOD_SECONDS,
  normalizeManualCode,
  findAmbiguousChars,
  validateManualCode,
  isValidManualCode,
  isWithinGracePeriod,
  gracePeriodEnd,
} from './manualCode'
export {
  buildAttendUrl,
  buildCheckinBody,
  parseScannedText,
  parseAttendQuery,
  checkinPath,
  mapCheckinError,
} from './qrPayload'
export type { CheckinBody, CheckinSource, CheckinErrorKind, MappedCheckinError } from './qrPayload'
export {
  cameraContext,
  isCameraContextSupported,
  isCameraDeniedError,
  CAMERA_DENIED_BANNER,
  MANUAL_ONLY_MESSAGE,
} from './cameraSupport'
export type { CameraContext } from './cameraSupport'
