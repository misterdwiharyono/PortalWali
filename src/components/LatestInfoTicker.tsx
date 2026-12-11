import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Gauge, Megaphone, Pause, Play } from 'lucide-react';
import type { RunningTextSpeed } from '../types';

interface LatestInfoTickerProps {
  label?: string;
  text: string;
  updatedAt?: string | null;
  defaultSpeed?: RunningTextSpeed;
  pauseOnHover?: boolean;
  variant?: 'hero' | 'dashboard' | 'banner';
  readOnly?: boolean;
}

const SPEED_ORDER: RunningTextSpeed[] = ['lambat', 'sedang', 'cepat'];

const SPEED_LABELS: Record<RunningTextSpeed, string> = {
  lambat: 'Lambat',
  sedang: 'Sedang',
  cepat: 'Cepat',
};

const SPEED_SECONDS_PER_CHAR: Record<RunningTextSpeed, number> = {
  lambat: 0.42,
  sedang: 0.26,
  cepat: 0.15,
};

const DURATION_BUCKETS = [12, 16, 22, 28, 36, 46, 60, 76, 92] as const;

function getDurationClass(charLength: number, speed: RunningTextSpeed): string {
  const rawSeconds = Math.max(
    12,
    Math.min(92, Math.round(charLength * SPEED_SECONDS_PER_CHAR[speed])),
  );
  let closest: number = DURATION_BUCKETS[0];
  let bestDiff = Math.abs(rawSeconds - closest);
  for (const bucket of DURATION_BUCKETS) {
    const diff = Math.abs(rawSeconds - bucket);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = bucket;
    }
  }
  return `raporku-dur-${closest}`;
}

function getNextSpeed(current: RunningTextSpeed): RunningTextSpeed {
  const idx = SPEED_ORDER.indexOf(current);
  return SPEED_ORDER[(idx + 1) % SPEED_ORDER.length];
}

function formatUpdatedLabel(iso?: string | null): string | null {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

export function LatestInfoTicker({
  label = 'INFO PENTING',
  text,
  updatedAt,
  defaultSpeed = 'sedang',
  pauseOnHover = true,
  variant = 'hero',
  readOnly = false,
}: LatestInfoTickerProps) {
  const [speed, setSpeed] = useState<RunningTextSpeed>(defaultSpeed);
  const [paused, setPaused] = useState(false);
  const [touchHolding, setTouchHolding] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setSpeed(defaultSpeed);
  }, [defaultSpeed]);

  const items = useMemo(() => {
    return text
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }, [text]);

  if (items.length === 0) return null;

  const cleanLabel = label.trim() || 'INFO PENTING';
  const joinedText = items.join('   ◆   ');
  const durationClass = getDurationClass(joinedText.length, speed);
  const updatedDisplay = formatUpdatedLabel(updatedAt);
  const effectivePaused = paused || touchHolding;

  if (readOnly) {
    return (
      <div
        role="region"
        aria-label="Info terbaru dari wali kelas"
        className={`raporku-marquee-wrap ${pauseOnHover ? 'raporku-marquee-hover-pause' : ''} flex items-stretch overflow-hidden bg-amber-300 text-slate-950 select-none`}
      >
        <div className="bg-red-700 text-white px-2.5 sm:px-3 py-1.5 flex items-center gap-1.5 shrink-0">
          <Megaphone className="w-3 h-3 shrink-0" />
          <span className="font-display text-[10px] sm:text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
            {cleanLabel}
          </span>
        </div>

        <div className="flex-1 min-w-0 overflow-hidden flex items-center py-1.5 px-2.5 sm:px-3 bg-amber-300">
          <div className={`animate-raporku-marquee ${durationClass} items-center`}>
            <div className="flex items-center shrink-0 pr-8 text-[11px] sm:text-xs font-semibold text-slate-950 whitespace-nowrap">
              {items.map((item, idx) => (
                <span key={`ro-a-${idx}`} className="inline-flex items-center">
                  {idx > 0 && (
                    <span aria-hidden="true" className="mx-2.5 text-red-700 font-bold">
                      ◆
                    </span>
                  )}
                  <span>{item}</span>
                </span>
              ))}
              <span aria-hidden="true" className="ml-8 text-red-700 font-bold">
                ◆
              </span>
            </div>

            <div
              aria-hidden="true"
              className="raporku-marquee-clone flex items-center shrink-0 pr-8 text-[11px] sm:text-xs font-semibold text-slate-950 whitespace-nowrap"
            >
              {items.map((item, idx) => (
                <span key={`ro-b-${idx}`} className="inline-flex items-center">
                  {idx > 0 && (
                    <span className="mx-2.5 text-red-700 font-bold">◆</span>
                  )}
                  <span>{item}</span>
                </span>
              ))}
              <span className="ml-8 text-red-700 font-bold">◆</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const containerVariantClass =
    variant === 'hero'
      ? 'border-amber-200 shadow-[0_10px_28px_-8px_rgba(251,191,36,0.55)]'
      : variant === 'dashboard'
        ? 'border-amber-400 shadow-sm'
        : 'border-amber-400 shadow-sm';

  return (
    <div
      role="region"
      aria-label="Info terbaru dari wali kelas"
      className={`raporku-marquee-wrap ${pauseOnHover ? 'raporku-marquee-hover-pause' : ''} ${effectivePaused ? 'raporku-marquee-paused' : ''} rounded-xl overflow-hidden border ${containerVariantClass} bg-amber-300 text-slate-950`}
    >
      {/* Mobile Header Tag Row (< sm): full-width label so scrolling track gets 100% width below */}
      <div className="sm:hidden bg-red-700 text-white px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Megaphone className="w-3.5 h-3.5 shrink-0" />
          <span className="font-display text-[11px] font-bold uppercase tracking-wider truncate">
            {cleanLabel}
          </span>
        </div>
        <span className="text-[11px] font-medium text-amber-100 whitespace-nowrap shrink-0">
          {effectivePaused ? 'Dijeda' : `Kecepatan: ${SPEED_LABELS[speed]}`}
        </span>
      </div>

      {/* Main Broadcast Row (Full width track on mobile; 3-zone single row on sm+) */}
      <div className="flex items-stretch">
        {/* Desktop Urgent Label Block (sm+) */}
        <div className="hidden sm:flex bg-red-700 text-white px-3.5 py-2.5 items-center gap-1.5 shrink-0">
          <Megaphone className="w-4 h-4 shrink-0" />
          <span className="font-display text-xs font-bold uppercase tracking-wider whitespace-nowrap">
            {cleanLabel}
          </span>
        </div>

        {/* Highlighted Running Text Track */}
        <div
          className="flex-1 min-w-0 overflow-hidden flex items-center py-2.5 sm:py-2 px-3 bg-amber-300 cursor-pointer select-none"
          onClick={() => setExpanded((prev) => !prev)}
          onTouchStart={() => {
            if (pauseOnHover) setTouchHolding(true);
          }}
          onTouchEnd={() => setTouchHolding(false)}
          onTouchCancel={() => setTouchHolding(false)}
          title={
            pauseOnHover
              ? 'Klik untuk baca detail atau arahkan kursor untuk menjeda teks berjalan'
              : 'Klik untuk melihat detail pengumuman'
          }
        >
          <div className={`animate-raporku-marquee ${durationClass} items-center`}>
            <div className="flex items-center shrink-0 pr-10 text-[13px] font-semibold text-slate-950 whitespace-nowrap">
              {items.map((item, idx) => (
                <span key={`a-${idx}`} className="inline-flex items-center">
                  {idx > 0 && (
                    <span aria-hidden="true" className="mx-3 text-red-700 font-bold">
                      ◆
                    </span>
                  )}
                  <span>{item}</span>
                </span>
              ))}
              <span aria-hidden="true" className="ml-10 text-red-700 font-bold">
                ◆
              </span>
            </div>

            <div
              aria-hidden="true"
              className="raporku-marquee-clone flex items-center shrink-0 pr-10 text-[13px] font-semibold text-slate-950 whitespace-nowrap"
            >
              {items.map((item, idx) => (
                <span key={`b-${idx}`} className="inline-flex items-center">
                  {idx > 0 && (
                    <span className="mx-3 text-red-700 font-bold">◆</span>
                  )}
                  <span>{item}</span>
                </span>
              ))}
              <span className="ml-10 text-red-700 font-bold">◆</span>
            </div>
          </div>
        </div>

        {/* Desktop Interactive Controls (Speed, Pause/Resume & Expand Detail) */}
        <div className="hidden sm:flex items-stretch border-l border-amber-500/40 bg-amber-400/65 shrink-0">
          <button
            type="button"
            onClick={() => setSpeed((prev) => getNextSpeed(prev))}
            aria-label={`Ubah kecepatan running text (saat ini ${SPEED_LABELS[speed]})`}
            title={`Kecepatan: ${SPEED_LABELS[speed]} (klik untuk ubah)`}
            className="px-2.5 py-2 text-[11px] font-bold text-slate-950 hover:bg-amber-400 transition-colors inline-flex items-center gap-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950"
          >
            <Gauge className="w-3.5 h-3.5" />
            <span>{SPEED_LABELS[speed]}</span>
          </button>
          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            aria-label={paused ? 'Lanjutkan teks berjalan' : 'Jeda teks berjalan'}
            title={paused ? 'Lanjutkan teks berjalan' : 'Jeda teks berjalan'}
            className="px-2.5 py-2 border-l border-amber-500/40 text-slate-950 hover:bg-amber-400 transition-colors inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{paused ? 'Putar' : 'Jeda'}</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Tutup detail info terbaru' : 'Lihat detail info terbaru'}
            className="px-2.5 py-2 border-l border-amber-500/40 text-[11px] font-bold text-slate-950 hover:bg-amber-400 transition-colors inline-flex items-center gap-1 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-950"
          >
            <span>{expanded ? 'Tutup' : 'Detail'}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Thumb-Friendly Control Strip (< sm): 44px+ hit targets */}
      <div className="sm:hidden grid grid-cols-3 divide-x divide-amber-500/40 border-t border-amber-500/40 bg-amber-400/70">
        <button
          type="button"
          onClick={() => setPaused((prev) => !prev)}
          className="min-h-[44px] px-2 text-xs font-bold text-slate-950 active:bg-amber-400 inline-flex items-center justify-center gap-1.5"
        >
          {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          <span>{paused ? 'Putar' : 'Jeda'}</span>
        </button>
        <button
          type="button"
          onClick={() => setSpeed((prev) => getNextSpeed(prev))}
          className="min-h-[44px] px-2 text-xs font-bold text-slate-950 active:bg-amber-400 inline-flex items-center justify-center gap-1.5"
        >
          <Gauge className="w-3.5 h-3.5" />
          <span>{SPEED_LABELS[speed]}</span>
        </button>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="min-h-[44px] px-2 text-xs font-bold text-slate-950 active:bg-amber-400 inline-flex items-center justify-center gap-1"
        >
          <span>{expanded ? 'Tutup' : 'Baca Penuh'}</span>
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="px-3.5 py-3 bg-amber-50 text-slate-900 border-t border-amber-400/50 text-xs sm:text-[13px] space-y-2.5">
          {items.length === 1 ? (
            <p className="font-medium leading-relaxed">{items[0]}</p>
          ) : (
            <ul className="space-y-1.5 list-disc list-inside font-medium leading-relaxed">
              {items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}

          <div className="pt-2 border-t border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-slate-700 mr-1">Kecepatan baca:</span>
              {SPEED_ORDER.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSpeed(opt)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                    speed === opt
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {SPEED_LABELS[opt]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
              <span>
                {pauseOnHover ? 'Jeda otomatis saat disentuh/hover' : 'Berjalan terus saat hover'}
              </span>
              {updatedDisplay && <span>Diperbarui: {updatedDisplay}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
