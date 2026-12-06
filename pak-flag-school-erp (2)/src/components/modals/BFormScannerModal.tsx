import React, {useEffect, useState} from 'react';
import {
  Camera,
  Check,
  Crop,
  FileText,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  type CropRectPercent,
  type DocumentEnhanceMode,
  estimateDataUrlKb,
  processBFormDocument,
  readRawFileAsDataUrl,
} from '../../lib/imageTools';

interface BFormScannerModalProps {
  open: boolean;
  initialDataUrl: string;
  studentName?: string;
  onSave: (processedDataUrl: string) => void;
  onClose: () => void;
}

const DEFAULT_CROP: CropRectPercent = {left: 0, right: 0, top: 0, bottom: 0};

export const BFormScannerModal: React.FC<BFormScannerModalProps> = ({
  open,
  initialDataUrl,
  studentName,
  onSave,
  onClose,
}) => {
  const [sourceUrl, setSourceUrl] = useState(initialDataUrl);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [enhanceMode, setEnhanceMode] = useState<DocumentEnhanceMode>('clear-color');
  const [crop, setCrop] = useState<CropRectPercent>(DEFAULT_CROP);
  const [showCropControls, setShowCropControls] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(initialDataUrl);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isPdfSource = sourceUrl.startsWith('data:application/pdf');

  useEffect(() => {
    if (!open) return;
    setSourceUrl(initialDataUrl);
    setPreviewUrl(initialDataUrl);
    setRotationDeg(0);
    setCrop(DEFAULT_CROP);
    setEnhanceMode('clear-color');
    setShowCropControls(false);
    setErrorMsg('');
  }, [open, initialDataUrl]);

  useEffect(() => {
    if (!open || !sourceUrl) {
      setPreviewUrl('');
      return;
    }
    if (isPdfSource) {
      setPreviewUrl(sourceUrl);
      return;
    }
    if (!sourceUrl.startsWith('data:image/')) return;

    let cancelled = false;
    setProcessing(true);
    const timer = window.setTimeout(() => {
      void processBFormDocument(sourceUrl, {
        rotationDeg,
        enhanceMode,
        crop,
        maxDataUrlChars: 340000,
      })
        .then((out) => {
          if (!cancelled) {
            setPreviewUrl(out);
            setErrorMsg('');
          }
        })
        .catch(() => {
          if (!cancelled) {
            setErrorMsg('Unable to process document image. Try capturing again.');
          }
        })
        .finally(() => {
          if (!cancelled) setProcessing(false);
        });
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, sourceUrl, isPdfSource, rotationDeg, enhanceMode, crop]);

  if (!open) return null;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await readRawFileAsDataUrl(file);
      if (file.type === 'application/pdf' || raw.startsWith('data:application/pdf')) {
        if (raw.length > 350000) {
          setErrorMsg(
            `Selected PDF is ~${estimateDataUrlKb(raw)} KB, which exceeds the 260 KB Firestore limit. Please photograph the B-Form with the rear camera or choose an image/smaller PDF.`,
          );
          return;
        }
        setSourceUrl(raw);
        setErrorMsg('');
        return;
      }
      if (!raw.startsWith('data:image/')) {
        setErrorMsg('Unsupported file format. Choose an image or PDF under 260 KB.');
        return;
      }
      setSourceUrl(raw);
      setRotationDeg(0);
      setCrop(DEFAULT_CROP);
      setErrorMsg('');
    } catch {
      setErrorMsg('Could not read the selected B-Form file.');
    }
  };

  const handleSaveScan = async () => {
    if (!sourceUrl) {
      setErrorMsg('Scan or upload a B-Form document first.');
      return;
    }
    if (isPdfSource) {
      onSave(sourceUrl);
      onClose();
      return;
    }
    setProcessing(true);
    try {
      const optimized = await processBFormDocument(sourceUrl, {
        rotationDeg,
        enhanceMode,
        crop,
        maxDataUrlChars: 340000,
      });
      onSave(optimized);
      onClose();
    } catch {
      setErrorMsg('Failed to compress and save B-Form scan.');
    } finally {
      setProcessing(false);
    }
  };

  const kb = estimateDataUrlKb(previewUrl || sourceUrl);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-4 no-print">
      <div className="w-full sm:max-w-2xl max-h-[94vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              B-Form Document Scanner{studentName ? ` · ${studentName}` : ''}
            </h3>
            <p className="text-[11px] text-slate-500">
              Rear camera capture, rotate/crop, contrast enhancer &amp; auto-compression (&lt;350 KB)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close B-Form scanner"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Capture / Upload Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-[#0B1F3A] text-white px-3 py-2.5 text-xs font-bold hover:bg-[#13315C] cursor-pointer">
              <Camera className="w-4 h-4 text-amber-300" />
              <span>Scan with Rear Camera</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFilePick}
                className="hidden"
              />
            </label>
            <label className="min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer">
              <Upload className="w-4 h-4 text-emerald-600" />
              <span>Gallery / Image / PDF</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={handleFilePick}
                className="hidden"
              />
            </label>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Document Preview */}
          <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 min-h-[220px] max-h-[340px] flex items-center justify-center overflow-hidden p-2">
            {isPdfSource ? (
              <div className="text-center space-y-2 py-8">
                <FileText className="w-12 h-12 text-red-600 mx-auto" />
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  PDF Document Ready ({kb} KB)
                </div>
                <div className="text-[11px] text-slate-500">
                  Private staff-only B-Form PDF attached and within cloud storage size limits.
                </div>
              </div>
            ) : previewUrl ? (
              <img
                src={previewUrl}
                alt="B-Form Scan Preview"
                referrerPolicy="no-referrer"
                className="max-h-[316px] w-auto object-contain rounded-lg shadow-xs"
              />
            ) : (
              <div className="text-center py-10 px-4 text-xs text-slate-400 space-y-1.5">
                <Camera className="w-8 h-8 mx-auto opacity-50" />
                <div>Capture a clear photo of the student&apos;s NADRA B-Form / CRC.</div>
              </div>
            )}
            {processing && (
              <div className="absolute inset-0 bg-slate-950/45 flex items-center justify-center text-xs font-semibold text-white">
                Enhancing &amp; Compressing...
              </div>
            )}
          </div>

          {/* Scan Enhancer Controls (Image sources) */}
          {sourceUrl && !isPdfSource && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                  <span>Document Scan Enhancer</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                  Compressed: {kb} KB / 350 KB max
                </span>
              </div>

              {/* Filter Mode Segmented Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800">
                {(
                  [
                    {id: 'original', label: 'Original'},
                    {id: 'clear-color', label: 'Clear Document'},
                    {id: 'bw-contrast', label: 'B&W Contrast'},
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setEnhanceMode(mode.id)}
                    className={`min-h-[38px] rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      enhanceMode === mode.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {/* Rotate + Crop Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setRotationDeg((prev) => (((prev + 270) % 360) as 0 | 90 | 180 | 270))
                  }
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Rotate Left</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRotationDeg((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270))
                  }
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate Right</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCropControls((v) => !v)}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    showCropControls
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>{showCropControls ? 'Hide Crop' : 'Trim Edges / Crop'}</span>
                </button>
              </div>

              {showCropControls && (
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                  {(
                    [
                      ['top', 'Top Trim'],
                      ['bottom', 'Bottom Trim'],
                      ['left', 'Left Trim'],
                      ['right', 'Right Trim'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <div className="flex justify-between font-semibold text-slate-600 dark:text-slate-300">
                        <span>{label}</span>
                        <span className="font-mono">{crop[key]}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        step={1}
                        value={crop[key]}
                        onChange={(e) => setCrop({...crop, [key]: Number(e.target.value)})}
                        className="w-full accent-amber-600 cursor-pointer"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!sourceUrl || processing}
            onClick={() => void handleSaveScan()}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Save B-Form Scan</span>
          </button>
        </div>
      </div>
    </div>
  );
};
