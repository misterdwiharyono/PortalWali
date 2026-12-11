import { useMemo, useState } from 'react';
import {
  Activity,
  Atom,
  BookHeart,
  BookMarked,
  BookOpen,
  Calculator,
  Clock,
  Feather,
  Globe,
  GraduationCap,
  Landmark,
  Palette,
} from 'lucide-react';
import {
  ASAS_SUBJECTS,
  getAsasRatingLabel,
  mapGradesToAsasSlots,
  type AsasSubjectCode,
} from '../constants/asasSubjects';
import type { LearningProgressPoint, SubjectGrade } from '../types';
import { LearningProgressChart } from './LearningProgressChart';

interface SubjectScoreCardsProps {
  grades: SubjectGrade[];
  raporPublished: boolean;
  progressHistory: LearningProgressPoint[];
  onOpenGradesTab: () => void;
}

function getAsasSubjectVisual(code: AsasSubjectCode) {
  switch (code) {
    case 'PAI':
      return { iconBg: 'bg-emerald-600', barBg: 'bg-emerald-600', Icon: BookMarked };
    case 'Pancasila':
      return { iconBg: 'bg-indigo-600', barBg: 'bg-indigo-600', Icon: Landmark };
    case 'Bahasa Indonesia':
      return { iconBg: 'bg-teal-600', barBg: 'bg-teal-600', Icon: BookOpen };
    case 'Matematika':
      return { iconBg: 'bg-blue-600', barBg: 'bg-blue-600', Icon: Calculator };
    case 'IPAS':
      return { iconBg: 'bg-violet-600', barBg: 'bg-violet-600', Icon: Atom };
    case 'Seni':
      return { iconBg: 'bg-orange-500', barBg: 'bg-orange-500', Icon: Palette };
    case 'PJOK':
      return { iconBg: 'bg-rose-600', barBg: 'bg-rose-600', Icon: Activity };
    case 'Bahasa Inggris':
      return { iconBg: 'bg-amber-500', barBg: 'bg-amber-500', Icon: Globe };
    case 'Bahasa Jawa':
      return { iconBg: 'bg-amber-700', barBg: 'bg-amber-700', Icon: Feather };
    case 'BTQ':
      return { iconBg: 'bg-emerald-700', barBg: 'bg-emerald-700', Icon: BookHeart };
    default:
      return { iconBg: 'bg-cyan-600', barBg: 'bg-cyan-600', Icon: GraduationCap };
  }
}

export function SubjectScoreCards({
  grades,
  raporPublished,
  progressHistory,
  onOpenGradesTab,
}: SubjectScoreCardsProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'chart'>('cards');

  const slots = useMemo(() => mapGradesToAsasSlots(grades), [grades]);

  const maxScore = useMemo(() => {
    const scores = slots
      .map((s) => s.grade?.finalScore ?? -1)
      .filter((v) => v >= 0);
    return scores.length > 0 ? Math.max(...scores) : 0;
  }, [slots]);

  const filledCount = useMemo(
    () => slots.filter((s) => s.grade !== null).length,
    [slots],
  );

  if (viewMode === 'chart') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Grafik Hasil ASAS Semester Ganjil
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbandingan 10 mata pelajaran ASAS terhadap batas KKM
            </p>
          </div>
          <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className="px-3 py-1 text-xs font-medium rounded-md text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              10 Kartu ASAS
            </button>
            <button
              type="button"
              onClick={() => setViewMode('chart')}
              className="px-3 py-1 text-xs font-medium rounded-md bg-white text-slate-900 shadow-sm whitespace-nowrap"
            >
              Grafik
            </button>
          </div>
        </div>

        <LearningProgressChart
          grades={grades}
          raporPublished={raporPublished}
          progressHistory={progressHistory}
          compact
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Hasil Nilai ASAS Semester Ganjil
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {raporPublished
              ? `Menampilkan ${filledCount} dari ${ASAS_SUBJECTS.length} mata pelajaran ASAS yang telah terbit`
              : 'Nilai hasil ASAS Semester Ganjil akan tampil setelah dipublikasikan oleh wali kelas'}
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className="px-3 py-1 text-xs font-medium rounded-md bg-white text-slate-900 shadow-sm whitespace-nowrap"
          >
            10 Kartu ASAS
          </button>
          <button
            type="button"
            onClick={() => setViewMode('chart')}
            className="px-3 py-1 text-xs font-medium rounded-md text-slate-600 hover:text-slate-900 whitespace-nowrap"
          >
            Grafik
          </button>
        </div>
      </div>

      {!raporPublished ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="mx-auto w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-900">
              Hasil ASAS Semester Ganjil Belum Dipublikasikan
            </h4>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Wali kelas sedang merekap nilai hasil ASAS untuk 10 mata pelajaran (PAI, Pancasila, Bahasa Indonesia, Matematika, IPAS, Seni, PJOK, Bahasa Inggris, Bahasa Jawa, dan BTQ).
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {ASAS_SUBJECTS.map((s) => (
              <span
                key={s.code}
                className="px-2.5 py-1 rounded-md bg-slate-100 text-[11px] font-medium text-slate-600"
              >
                {s.code}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {slots.map(({ def, grade }) => {
            const visual = getAsasSubjectVisual(def.code);
            const SubjectIcon = visual.Icon;
            const score = grade?.finalScore ?? null;
            const kkm = grade?.kkm ?? def.defaultKkm;

            let ratingLabel = 'Menunggu input wali kelas';
            let badgeText = 'Belum Diinput';
            let badgeTone = 'bg-slate-100 text-slate-600';

            if (score !== null) {
              ratingLabel = `Nilai ASAS · ${getAsasRatingLabel(score, kkm)}`;
              if (score < kkm) {
                badgeText = 'Perlu Bimbingan';
                badgeTone = 'bg-rose-50 text-rose-700';
              } else if (score === maxScore && score >= 90) {
                badgeText = 'Tertinggi ASAS';
                badgeTone = 'bg-amber-50 text-amber-800';
              } else {
                badgeText = `Tuntas · Predikat ${grade?.predicate ?? 'C'}`;
                badgeTone = 'bg-emerald-50 text-emerald-700';
              }
            }

            return (
              <button
                key={def.code}
                type="button"
                onClick={onOpenGradesTab}
                className="group text-left bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all flex flex-col justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg ${visual.iconBg} text-white flex items-center justify-center shrink-0`}
                  >
                    <SubjectIcon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div
                      className="text-sm font-semibold text-slate-800 truncate group-hover:text-slate-950"
                      title={def.fullName}
                    >
                      {def.code}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {def.fullName}
                    </div>
                  </div>
                </div>

                <div className="mt-4 font-display text-4xl font-bold text-slate-900 font-mono tabular-nums tracking-tight leading-none">
                  {score !== null ? score : '-'}
                </div>

                <div className="mt-2 text-xs text-slate-500 truncate">
                  {ratingLabel}
                </div>

                <div className="mt-4 pt-1 flex items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium truncate ${badgeTone}`}
                  >
                    {badgeText}
                  </span>
                  <div
                    className="w-12 h-1.5 rounded-sm bg-slate-100 overflow-hidden shrink-0"
                    title={
                      score !== null
                        ? `Nilai ASAS ${score} / 100 (KKM ${kkm})`
                        : `KKM ${kkm}`
                    }
                  >
                    <div
                      className={`h-full rounded-sm ${visual.barBg} transition-all duration-300`}
                      style={{
                        width: `${score !== null ? Math.min(100, Math.max(8, score)) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {raporPublished && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <span className="text-slate-500">
            Seluruh 10 mata pelajaran ASAS Semester Ganjil ditampilkan
          </span>
          <button
            type="button"
            onClick={onOpenGradesTab}
            className="font-medium text-blue-700 hover:underline"
          >
            Buka tabel detail hasil ASAS
          </button>
        </div>
      )}
    </div>
  );
}
