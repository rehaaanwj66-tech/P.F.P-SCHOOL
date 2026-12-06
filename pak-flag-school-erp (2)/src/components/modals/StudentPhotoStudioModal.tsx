import React, {useEffect, useState} from 'react';
import {Camera, Check, Image as ImageIcon, RotateCw, Sparkles, Upload, X} from 'lucide-react';
import {
  estimateDataUrlKb,
  PASSPORT_BLUE_PRESETS,
  processStudentPassportPhoto,
  readRawFileAsDataUrl,
} from '../../lib/imageTools';

interface StudentPhotoStudioModalProps {
  open: boolean;
  initialDataUrl: string;
  studentName?: string;
  defaultApplyBlueBg?: boolean;
  onSave: (processedDataUrl: string) => void;
  onClose: () => void;
}

export const StudentPhotoStudioModal: React.FC<StudentPhotoStudioModalProps> = ({
  open,
  initialDataUrl,
  studentName,
  defaultApplyBlueBg = true,
  onSave,
  onClose,
}) => {
  const [sourceUrl, setSourceUrl] = useState(initialDataUrl);
  const [applyBlueBg, setApplyBlueBg] = useState(defaultApplyBlueBg);
  const [bgColorHex, setBgColorHex] = useState<string>(PASSPORT_BLUE_PRESETS[0].hex);
  const [threshold, setThreshold] = useState(38);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [previewUrl, setPreviewUrl] = useState(initialDataUrl);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setSourceUrl(initialDataUrl);
    setPreviewUrl(initialDataUrl);
    setApplyBlueBg(defaultApplyBlueBg);
    setRotationDeg(0);
    setErrorMsg('');
  }, [open, initialDataUrl, defaultApplyBlueBg]);

  useEffect(() => {
    if (!open || !sourceUrl || !sourceUrl.startsWith('data:image/')) {
      setPreviewUrl('');
      return;
    }
    let cancelled = false;
    setProcessing(true);
    const timer = window.setTimeout(() => {
      void processStudentPassportPhoto(sourceUrl, {
        applyBlueBg,
        bgColorHex,
        threshold,
        rotationDeg,
      })
        .then((out) => {
          if (!cancelled) {
            setPreviewUrl(out);
            setErrorMsg('');
          }
        })
        .catch(() => {
          if (!cancelled) {
            setErrorMsg('Could not process this image. Please capture or choose another photo.');
          }
        })
        .finally(() => {
          if (!cancelled) setProcessing(false);
        });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, sourceUrl, applyBlueBg, bgColorHex, threshold, rotationDeg]);

  if (!open) return null;

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await readRawFileAsDataUrl(file);
      if (!raw.startsWith('data:image/')) {
        setErrorMsg('Please select a valid image photo.');
        return;
      }
      setSourceUrl(raw);
      setRotationDeg(0);
      setErrorMsg('');
    } catch {
      setErrorMsg('Failed to read photo from device.');
    }
  };

  const handleRotate = () => {
    setRotationDeg((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270));
  };

  const handleApplyAndSave = async () => {
    if (!sourceUrl) {
      setErrorMsg('Capture or upload a student photo first.');
      return;
    }
    setProcessing(true);
    try {
      const finalImg = await processStudentPassportPhoto(sourceUrl, {
        applyBlueBg,
        bgColorHex,
        threshold,
        rotationDeg,
      });
      onSave(finalImg);
      onClose();
    } catch {
      setErrorMsg('Failed to save processed student photo.');
    } finally {
      setProcessing(false);
    }
  };

  const kb = estimateDataUrlKb(previewUrl || sourceUrl);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-xs p-0 sm:p-4 no-print">
      <div className="w-full sm:max-w-xl max-h-[94vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              Student Photo Studio{studentName ? ` · ${studentName}` : ''}
            </h3>
            <p className="text-[11px] text-slate-500">
              Capture portrait &amp; apply one-tap Passport Blue background offline
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo studio"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Capture / Upload Source Controls */}
          <div className="grid grid-cols-3 gap-2">
            <label className="min-h-[44px] flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-center">
              <Camera className="w-4 h-4 text-[#0B5ED7]" />
              <span>Front Cam</span>
              <input
                type="file"
                accept="image/*"
                capture="user"
                onChange={handleFilePick}
                className="hidden"
              />
            </label>
            <label className="min-h-[44px] flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-center">
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>Rear Cam</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFilePick}
                className="hidden"
              />
            </label>
            <label className="min-h-[44px] flex flex-col sm:flex-row items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-center">
              <Upload className="w-4 h-4 text-amber-600" />
              <span>Gallery</span>
              <input type="file" accept="image/*" onChange={handleFilePick} className="hidden" />
            </label>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Live Passport Preview + Controls */}
          <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
            <div className="flex flex-col items-center gap-2 shrink-0">
              <div className="relative w-40 h-48 rounded-2xl overflow-hidden border-2 border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center shadow-sm">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Passport preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center px-3 text-xs text-slate-400 space-y-1.5">
                    <ImageIcon className="w-7 h-7 mx-auto opacity-60" />
                    <div>Tap Camera or Gallery above</div>
                  </div>
                )}
                {processing && (
                  <div className="absolute inset-0 bg-slate-950/40 flex items-center justify-center text-[11px] font-semibold text-white">
                    Processing...
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500">
                <span>5:6 Passport</span>
                <span>·</span>
                <span>{kb} KB</span>
              </div>
              <button
                type="button"
                disabled={!sourceUrl}
                onClick={handleRotate}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate 90°</span>
              </button>
            </div>

            <div className="flex-1 w-full space-y-4">
              {/* One-Tap Blue Background Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#0B5ED7]" />
                    Apply Blue Background
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    On-device studio portrait cutout
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setApplyBlueBg((v) => !v)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    applyBlueBg
                      ? 'bg-[#0B5ED7] text-white shadow-sm'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {applyBlueBg ? 'Blue BG: ON' : 'Original BG'}
                </button>
              </div>

              {/* Presets & Threshold */}
              <div className={`space-y-3 transition-opacity ${applyBlueBg ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Background Preset
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-500 cursor-pointer">
                      <span>Custom</span>
                      <input
                        type="color"
                        value={bgColorHex}
                        onChange={(e) => setBgColorHex(e.target.value)}
                        className="w-6 h-6 rounded border border-slate-300 cursor-pointer"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {PASSPORT_BLUE_PRESETS.map((preset) => {
                      const active = bgColorHex.toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setBgColorHex(preset.hex)}
                          className={`min-h-[40px] flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-all cursor-pointer ${
                            active
                              ? 'border-[#0B5ED7] bg-sky-50 dark:bg-sky-950/50 text-slate-900 dark:text-white'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span
                            className="w-4 h-4 rounded shrink-0 border border-black/15"
                            style={{backgroundColor: preset.hex}}
                          />
                          <span className="truncate">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label className="font-semibold text-slate-700 dark:text-slate-300">
                      Edge Threshold
                    </label>
                    <span className="font-mono tabular-nums text-slate-500">{threshold}</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={85}
                    step={1}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    className="w-full accent-[#0B5ED7] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Strict (Keep Hair/Collar)</span>
                    <span>Wider Cutout</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Bottom CTA */}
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
            onClick={() => void handleApplyAndSave()}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#0B5ED7] px-5 py-2 text-xs font-bold text-white hover:bg-[#094DB3] disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{applyBlueBg ? 'Save Passport Blue Photo' : 'Save Student Photo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
