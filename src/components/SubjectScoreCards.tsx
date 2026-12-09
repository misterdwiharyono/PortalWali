import { useMemo, useState } from 'react';
import {
  Activity,
  Atom,
  BookMarked,
  BookOpen,
  Calculator,
  Globe,
  GraduationCap,
  Landmark,
  Palette,
} from 'lucide-react';
import type {
  LearningProgressPoint,
  LearningScoreEntry,
  SubjectGrade,
} from '../types';
import { LearningProgressChart } from './LearningProgressChart';

interface SubjectScoreCardsProps {
  learningScores: LearningScoreEntry[];
  grades: SubjectGrade[];
  raporPublished: boolean;
  progressHistory: LearningProgressPoint[];
  onOpenGradesTab: (subTab: 'learning' | 'rapor') => void;
}

interface SubjectCardItem {
  key: string;
  subject: string;
  displaySubject: string;
  score: number;
  kkm: number;
  subtitle: string;
  ratingLabel: string;
  badgeText: string;
  badgeTone: string;
  timestamp: string;
}

function getRatingLabel(score: number, kkm: number): string {
  if (score >= 90) return 'Sangat Baik';
  if (score >= 80) return 'Baik';
  if (score >= kkm) return 'Cukup';
  return 'Perlu Bimbingan';
}

function getDisplaySubjectName(subject: string): string {
  const lower = subject.trim().toLowerCase();
  if (lower.includes('ilmu pengetahuan alam dan sosial') || lower === 'ipas') {
    return 'IPAS';
  }
  if (lower.includes('seni budaya dan prakarya') || lower === 'sbdp') {
    return 'Seni Budaya (SBdP)';
  }
  if (lower.includes('pendidikan agama dan budi pekerti')) {
    return 'Pendidikan Agama';
  }
  return subject.trim();
}

function getSubjectVisual(subject: string) {
  const lower = subject.toLowerCase();
  if (lower.includes('matematika')) {
    return { iconBg: 'bg-blue-600', barBg: 'bg-blue-600', Icon: Calculator };
  }
  if (lower.includes('ipas') || lower.includes('ipa') || lower.includes('fisika') || lower.includes('sains')) {
    return { iconBg: 'bg-violet-600', barBg: 'bg-violet-600', Icon: Atom };
  }
  if (lower.includes('indonesia')) {
    return { iconBg: 'bg-teal-600', barBg: 'bg-teal-600', Icon: BookOpen };
  }
  if (lower.includes('inggris')) {
    return { iconBg: 'bg-amber-500', barBg: 'bg-amber-500', Icon: Globe };
  }
  if (lower.includes('pancasila') || lower.includes('ppkn') || lower.includes('ips')) {
    return { iconBg: 'bg-indigo-600', barBg: 'bg-indigo-600', Icon: Landmark };
  }
  if (lower.includes('agama') || lower.includes('pai')) {
    return { iconBg: 'bg-emerald-600', barBg: 'bg-emerald-600', Icon: BookMarked };
  }
  if (lower.includes('pjok') || lower.includes('olahraga')) {
    return { iconBg: 'bg-rose-600', barBg: 'bg-rose-600', Icon: Activity };
  }
  if (lower.includes('seni') || lower.includes('sbdp')) {
    return { iconBg: 'bg-orange-500', barBg: 'bg-orange-500', Icon: Palette };
  }
  return { iconBg: 'bg-cyan-600', barBg: 'bg-cyan-600', Icon: GraduationCap };
}

export function SubjectScoreCards({
  learningScores,
  grades,
  raporPublished,
  progressHistory,
  onOpenGradesTab,
}: SubjectScoreCardsProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'chart'>('cards');
  const [scoreSource, setScoreSource] = useState<'auto' | 'learning' | 'rapor'>('auto');
  const [showAllSubjects, setShowAllSubjects] = useState(false);

  const effectiveSource: 'learning' | 'rapor' = useMemo(() => {
    if (!raporPublished || grades.length === 0) return 'learning';
    if (scoreSource === 'learning' || scoreSource === 'rapor') return scoreSource;
    const latestLearningTime = learningScores[0]?.createdAt ?? '';
    const latestGradeTime = grades.reduce(
      (max, g) => (g.updatedAt > max ? g.updatedAt : max),
      '',
    );
    return latestLearningTime > latestGradeTime ? 'learning' : 'rapor';
  }, [raporPublished, grades, learningScores, scoreSource]);

  const cards: SubjectCardItem[] = useMemo(() => {
    if (effectiveSource === 'rapor' && raporPublished && grades.length > 0) {
      const sorted = [...grades].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const maxScore = Math.max(...sorted.map((g) => g.finalScore));

      return sorted.map((g) => {
        const ratingLabel = getRatingLabel(g.finalScore, g.kkm);
        let badgeText = 'Sesuai Target';
        let badgeTone = 'bg-blue-50 text-blue-700';

        if (g.finalScore < g.kkm) {
          badgeText = 'Perlu Bimbingan';
          badgeTone = 'bg-rose-50 text-rose-700';
        } else if (g.finalScore === maxScore && g.finalScore >= 90) {
          badgeText = 'Tertinggi di Rapor';
          badgeTone = 'bg-amber-50 text-amber-800';
        } else if (g.uas > g.tugas && g.tugas > 0) {
          const pct = ((g.uas - g.tugas) / g.tugas) * 100;
          badgeText = `+${pct.toFixed(1)}% peningkatan`;
          badgeTone = 'bg-emerald-50 text-emerald-700';
        }

        return {
          key: g.id,
          subject: g.subject,
          displaySubject: getDisplaySubjectName(g.subject),
          score: g.finalScore,
          kkm: g.kkm,
          subtitle: 'Nilai Akhir',
          ratingLabel,
          badgeText,
          badgeTone,
          timestamp: g.updatedAt,
        };
      });
    }

    // Group latest 10 classroom learning scores by subject (newest update first)
    const grouped = new Map<string, LearningScoreEntry[]>();
    const ordered = [...learningScores]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10);

    for (const entry of ordered) {
      const normKey = entry.subject.trim().toLowerCase();
      const bucket = grouped.get(normKey);
      if (bucket) {
        bucket.push(entry);
      } else {
        grouped.set(normKey, [entry]);
      }
    }

    const entriesList = Array.from(grouped.values());
    if (entriesList.length === 0) return [];

    const maxScore = Math.max(...entriesList.map((list) => list[0].score));

    return entriesList.map((list) => {
      const latest = list[0];
      const prev = list[1];
      const ratingLabel = getRatingLabel(latest.score, latest.kkm);

      let badgeText = 'Sesuai Target';
      let badgeTone = 'bg-blue-50 text-blue-700';

      if (latest.score < latest.kkm) {
        badgeText = 'Perlu Latihan';
        badgeTone = 'bg-rose-50 text-rose-700';
      } else if (prev && prev.score > 0 && latest.score !== prev.score) {
        const diffPct = ((latest.score - prev.score) / prev.score) * 100;
        const prevType = prev.assessmentType.toLowerCase();
        if (diffPct > 0) {
          badgeText = `+${diffPct.toFixed(1)}% dari ${prevType} lalu`;
          badgeTone = 'bg-emerald-50 text-emerald-700';
        } else {
          badgeText = `${diffPct.toFixed(1)}% dari ${prevType} lalu`;
          badgeTone = 'bg-amber-50 text-amber-800';
        }
      } else if (latest.score === maxScore && latest.score >= 90) {
        badgeText = 'Tertinggi Saat Ini';
        badgeTone = 'bg-amber-50 text-amber-800';
      }

      return {
        key: latest.id,
        subject: latest.subject,
        displaySubject: getDisplaySubjectName(latest.subject),
        score: latest.score,
        kkm: latest.kkm,
        subtitle: latest.assessmentType,
        ratingLabel,
        badgeText,
        badgeTone,
        timestamp: latest.createdAt,
      };
    });
  }, [effectiveSource, raporPublished, grades, learningScores]);

  if (viewMode === 'chart') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Grafik Perkembangan Belajar
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tren rata-rata capaian dan perbandingan KKM
            </p>
          </div>
          <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className="px-3 py-1 text-xs font-medium rounded-md text-slate-600 hover:text-slate-900 whitespace-nowrap"
            >
              Kartu Nilai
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
          learningScores={learningScores}
          raporPublished={raporPublished}
          progressHistory={progressHistory}
          compact
        />
      </div>
    );
  }

  const visibleCards = showAllSubjects ? cards : cards.slice(0, 4);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            {effectiveSource === 'rapor'
              ? 'Ringkasan Nilai Rapor Semester'
              : 'Nilai Terbaru per Mata Pelajaran'}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {effectiveSource === 'rapor'
              ? 'Nilai akhir resmi yang telah dipublikasikan oleh wali kelas'
              : 'Otomatis diperbarui sesuai input nilai terbaru dari guru kelas'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {raporPublished && grades.length > 0 && (
            <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setScoreSource('learning')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  effectiveSource === 'learning'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nilai Masuk
              </button>
              <button
                type="button"
                onClick={() => setScoreSource('rapor')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  effectiveSource === 'rapor'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Rapor Akhir
              </button>
            </div>
          )}

          <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className="px-3 py-1 text-xs font-medium rounded-md bg-white text-slate-900 shadow-sm whitespace-nowrap"
            >
              Kartu Nilai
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
      </div>

      {visibleCards.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          Belum ada nilai yang diinput oleh guru kelas.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {visibleCards.map((card) => {
            const visual = getSubjectVisual(card.subject);
            const SubjectIcon = visual.Icon;

            return (
              <button
                key={card.key}
                type="button"
                onClick={() =>
                  onOpenGradesTab(effectiveSource === 'rapor' ? 'rapor' : 'learning')
                }
                className="group text-left bg-white border border-slate-200 hover:border-slate-300 rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all flex flex-col justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg ${visual.iconBg} text-white flex items-center justify-center shrink-0`}
                  >
                    <SubjectIcon className="w-4 h-4" />
                  </div>
                  <div
                    className="text-sm font-semibold text-slate-800 truncate group-hover:text-slate-950"
                    title={card.subject}
                  >
                    {card.displaySubject}
                  </div>
                </div>

                <div className="mt-4 font-display text-4xl font-bold text-slate-900 font-mono tabular-nums tracking-tight leading-none">
                  {card.score}
                </div>

                <div className="mt-2 text-xs text-slate-500 truncate">
                  {card.subtitle} · {card.ratingLabel}
                </div>

                <div className="mt-4 pt-1 flex items-center justify-between gap-3">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium truncate ${card.badgeTone}`}
                  >
                    {card.badgeText}
                  </span>
                  <div
                    className="w-10 h-1.5 rounded-sm bg-slate-100 overflow-hidden shrink-0"
                    title={`Nilai ${card.score} / 100 (KKM ${card.kkm})`}
                  >
                    <div
                      className={`h-full rounded-sm ${visual.barBg} transition-all duration-300`}
                      style={{ width: `${Math.min(100, Math.max(8, card.score))}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {cards.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          {cards.length > 4 ? (
            <button
              type="button"
              onClick={() => setShowAllSubjects((prev) => !prev)}
              className="font-medium text-slate-700 hover:text-slate-950 hover:underline"
            >
              {showAllSubjects
                ? 'Tampilkan 4 mata pelajaran terbaru'
                : `Tampilkan semua (${cards.length} mata pelajaran)`}
            </button>
          ) : (
            <span className="text-slate-500">
              Menampilkan {cards.length} mata pelajaran terbaru
            </span>
          )}

          <button
            type="button"
            onClick={() =>
              onOpenGradesTab(effectiveSource === 'rapor' ? 'rapor' : 'learning')
            }
            className="font-medium text-blue-700 hover:underline"
          >
            Buka daftar 10 nilai lengkap
          </button>
        </div>
      )}
    </div>
  );
}
