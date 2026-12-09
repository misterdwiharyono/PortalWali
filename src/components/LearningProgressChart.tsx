import { useState } from 'react';
import type {
  LearningProgressPoint,
  LearningScoreEntry,
  SubjectGrade,
} from '../types';

interface LearningProgressChartProps {
  grades: SubjectGrade[];
  learningScores: LearningScoreEntry[];
  raporPublished: boolean;
  progressHistory: LearningProgressPoint[];
  compact?: boolean;
}

export function LearningProgressChart({
  grades,
  learningScores,
  raporPublished,
  progressHistory,
  compact = false,
}: LearningProgressChartProps) {
  const [mode, setMode] = useState<'trend' | 'subjects'>('trend');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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

  const componentAverages =
    raporPublished && grades.length > 0
      ? [
          {
            label: 'Tugas',
            value: Number(
              (grades.reduce((acc, g) => acc + g.tugas, 0) / grades.length).toFixed(1),
            ),
          },
          {
            label: 'Ulangan Harian',
            value: Number(
              (grades.reduce((acc, g) => acc + g.uh, 0) / grades.length).toFixed(1),
            ),
          },
          {
            label: 'UTS',
            value: Number(
              (grades.reduce((acc, g) => acc + g.uts, 0) / grades.length).toFixed(1),
            ),
          },
          {
            label: 'UAS',
            value: Number(
              (grades.reduce((acc, g) => acc + g.uas, 0) / grades.length).toFixed(1),
            ),
          },
        ]
      : [];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-100">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Grafik Perkembangan Belajar
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Pemantauan rata-rata capaian pembelajaran dan perbandingan terhadap KKM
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
            aria-selected={mode === 'trend'}
            onClick={() => setMode('trend')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'trend'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tren Semester
          </button>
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
            {raporPublished && grades.length > 0 ? 'Per Mapel Rapor' : '10 Nilai Masuk'}
          </button>
        </div>
      </div>

      {mode === 'trend' ? (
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

                {/* KKM Reference Line at 75 */}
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

          {!compact && componentAverages.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4">
              {componentAverages.map((comp) => (
                <div key={comp.label}>
                  <div className="text-xs text-slate-500">{comp.label}</div>
                  <div className="mt-1 text-lg font-semibold text-slate-900 font-mono tabular-nums">
                    {comp.value.toFixed(1)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : raporPublished && grades.length > 0 ? (
        <div className="pt-5 space-y-3">
          {grades.map((g) => {
            const passed = g.finalScore >= g.kkm;
            return (
              <div key={g.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <span className="font-medium text-slate-800 truncate">{g.subject}</span>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-slate-400">KKM {g.kkm}</span>
                    <span className="font-semibold text-slate-900">
                      {g.finalScore} ({g.predicate})
                    </span>
                  </div>
                </div>
                <div className="relative h-2.5 bg-slate-100 rounded-md overflow-hidden">
                  <div
                    className={`h-full rounded-md transition-all duration-300 ${
                      passed ? 'bg-blue-700' : 'bg-amber-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, g.finalScore))}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/40"
                    style={{ left: `${g.kkm}%` }}
                    title={`Batas KKM ${g.kkm}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="pt-5 space-y-3">
          {learningScores.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Belum ada nilai pembelajaran yang diinput oleh guru.
            </div>
          ) : (
            learningScores.slice(0, 10).map((item) => {
              const passed = item.score >= item.kkm;
              return (
                <div key={item.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-4 text-xs">
                    <span className="font-medium text-slate-800 truncate">
                      {item.subject} · {item.assessmentType} ({item.title})
                    </span>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-slate-400">KKM {item.kkm}</span>
                      <span className="font-semibold text-slate-900">{item.score}</span>
                    </div>
                  </div>
                  <div className="relative h-2.5 bg-slate-100 rounded-md overflow-hidden">
                    <div
                      className={`h-full rounded-md transition-all duration-300 ${
                        passed ? 'bg-blue-700' : 'bg-amber-600'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, item.score))}%` }}
                    />
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-slate-900/40"
                      style={{ left: `${item.kkm}%` }}
                      title={`Batas KKM ${item.kkm}`}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
