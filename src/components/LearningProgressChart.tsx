import { useMemo, useState } from 'react';
import { mapGradesToAsasSlots } from '../constants/asasSubjects';
import type { LearningProgressPoint, SubjectGrade } from '../types';

interface LearningProgressChartProps {
  grades: SubjectGrade[];
  raporPublished: boolean;
  progressHistory: LearningProgressPoint[];
  compact?: boolean;
}

export function LearningProgressChart({
  grades,
  raporPublished,
  progressHistory,
  compact = false,
}: LearningProgressChartProps) {
  const [mode, setMode] = useState<'subjects' | 'trend'>('subjects');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const asasSlots = useMemo(() => mapGradesToAsasSlots(grades), [grades]);
  const filledGrades = useMemo(
    () => asasSlots.map((s) => s.grade).filter((g): g is SubjectGrade => g !== null),
    [asasSlots],
  );

  const asasSummary = useMemo(() => {
    if (!raporPublished || filledGrades.length === 0) return null;
    const scores = filledGrades.map((g) => g.finalScore);
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    const highest = Math.max(...scores);
    const lowest = Math.min(...scores);
    const passed = filledGrades.filter((g) => g.finalScore >= g.kkm).length;
    return {
      avg: avg.toFixed(1),
      highest,
      lowest,
      passed,
      total: asasSlots.length,
    };
  }, [raporPublished, filledGrades, asasSlots.length]);

  const sortedHistory = progressHistory.slice(-8);
  const width = 680;
  const height = compact ? 210 : 260;
  const padLeft = 42;
  const padRight = 24;
  const padTop = 22;
  const padBottom = 34;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minScore = 60;
  const maxScore = 100;

  const getX = (index: number, count: number) => {
    if (count <= 1) return padLeft + plotW / 2;
    return padLeft + (index / (count - 1)) * plotW;
  };

  const getY = (score: number) => {
    const clamped = Math.max(minScore, Math.min(maxScore, score));
    return padTop + ((maxScore - clamped) / (maxScore - minScore)) * plotH;
  };

  const linePoints = sortedHistory.map((pt, idx) => ({
    x: getX(idx, sortedHistory.length),
    y: getY(pt.averageScore),
    pt,
  }));

  const polylinePath = linePoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    linePoints.length > 1
      ? `M ${linePoints[0].x},${padTop + plotH} ` +
        linePoints.map((p) => `L ${p.x},${p.y}`).join(' ') +
        ` L ${linePoints[linePoints.length - 1].x},${padTop + plotH} Z`
      : '';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Grafik Hasil ASAS Semester Ganjil
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Pembandingan capaian 10 mata pelajaran ASAS terhadap batas KKM dan tren rata-rata
          </p>
        </div>

        <div
          className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start"
          role="tablist"
          aria-label="Mode tampilan grafik"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'subjects'}
            onClick={() => setMode('subjects')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'subjects'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Per Mapel ASAS
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'trend'}
            onClick={() => setMode('trend')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'trend'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tren Nilai
          </button>
        </div>
      </div>

      {mode === 'subjects' ? (
        <div className="pt-5">
          {!raporPublished ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Grafik per mata pelajaran ASAS akan tampil setelah hasil ASAS Semester Ganjil dipublikasikan oleh wali kelas.
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {asasSlots.map(({ def, grade }) => {
                  const score = grade?.finalScore ?? null;
                  const kkm = grade?.kkm ?? def.defaultKkm;
                  const passed = score !== null && score >= kkm;

                  return (
                    <div key={def.code} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-4 text-xs">
                        <span className="font-medium text-slate-800 truncate" title={def.fullName}>
                          {def.code}
                        </span>
                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                          <span className="text-slate-400">KKM {kkm}</span>
                          {score !== null ? (
                            <span className="font-semibold text-slate-900">
                              {score} ({grade?.predicate ?? 'C'})
                            </span>
                          ) : (
                            <span className="text-slate-400">Belum diinput</span>
                          )}
                        </div>
                      </div>
                      <div className="relative h-2.5 bg-slate-100 rounded-md overflow-hidden">
                        <div
                          className={`h-full rounded-md transition-all duration-300 ${
                            score === null
                              ? 'bg-slate-200'
                              : passed
                              ? 'bg-blue-700'
                              : 'bg-amber-600'
                          }`}
                          style={{
                            width: `${score !== null ? Math.min(100, Math.max(0, score)) : 0}%`,
                          }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-slate-900/40"
                          style={{ left: `${kkm}%` }}
                          title={`Batas KKM ${kkm}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {!compact && asasSummary && (
                <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <div className="text-xs text-slate-500">Rata-Rata ASAS</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                      {asasSummary.avg}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Nilai Tertinggi</div>
                    <div className="mt-1 text-lg font-semibold text-emerald-700 font-mono tabular-nums">
                      {asasSummary.highest}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Nilai Terendah</div>
                    <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                      {asasSummary.lowest}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Ketuntasan KKM</div>
                    <div className="mt-1 text-lg font-semibold text-blue-700 font-mono tabular-nums">
                      {asasSummary.passed} / {asasSummary.total}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="pt-5">
          {sortedHistory.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Belum ada riwayat perkembangan nilai yang tercatat.
            </div>
          ) : (
            <div className="relative">
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto overflow-visible"
                role="img"
                aria-label="Grafik tren rata-rata nilai siswa"
              >
                <defs>
                  <linearGradient id="progressAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {[60, 70, 80, 90, 100].map((tick) => {
                  const y = getY(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={width - padRight}
                        y2={y}
                        stroke={tick === 75 ? '#D97706' : '#E2E8F0'}
                        strokeWidth={1}
                        strokeDasharray={tick === 75 ? '4 4' : undefined}
                      />
                      <text
                        x={padLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-400 text-[11px] font-mono tabular-nums"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                <line
                  x1={padLeft}
                  y1={getY(75)}
                  x2={width - padRight}
                  y2={getY(75)}
                  stroke="#D97706"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight}
                  y={getY(75) - 5}
                  textAnchor="end"
                  className="fill-amber-700 text-[10px] font-medium"
                >
                  KKM 75
                </text>

                {areaPath && <path d={areaPath} fill="url(#progressAreaGrad)" />}

                {linePoints.length > 1 && (
                  <polyline
                    fill="none"
                    stroke="#1D4ED8"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={polylinePath}
                  />
                )}

                {linePoints.map((p, idx) => {
                  const isHovered = hoveredIdx === idx;
                  return (
                    <g
                      key={p.pt.id}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={isHovered ? 6 : 4}
                        fill="#FFFFFF"
                        stroke="#1D4ED8"
                        strokeWidth={2.5}
                      />
                      <text
                        x={p.x}
                        y={height - 10}
                        textAnchor="middle"
                        className="fill-slate-500 text-[11px]"
                      >
                        {p.pt.label}
                      </text>
                      {isHovered && (
                        <g>
                          <rect
                            x={Math.min(width - 96, Math.max(8, p.x - 44))}
                            y={Math.max(4, p.y - 36)}
                            width={88}
                            height={26}
                            rx={6}
                            fill="#0F172A"
                          />
                          <text
                            x={Math.min(width - 52, Math.max(52, p.x))}
                            y={Math.max(21, p.y - 19)}
                            textAnchor="middle"
                            className="fill-white text-[11px] font-mono tabular-nums font-medium"
                          >
                            {p.pt.label}: {p.pt.averageScore.toFixed(1)}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
