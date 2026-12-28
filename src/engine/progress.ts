/**
 * Progress Store — Zustand + localStorage persistence
 *
 * Tracks which lessons the user has completed.
 *
 * OPEN CURRICULUM POLICY: no lesson is ever locked. Prerequisites are
 * recommendations, not gates — a senior engineer must be able to open any
 * lesson directly. `getLessonStatus` therefore returns only 'completed' or
 * 'available' for a lesson that exists ('locked' survives in the type solely
 * for the not-found case and older callers). Use `getPrereqGap` to render the
 * advisory "recommended first" hints.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { tracks } from '@/curriculum/graph';

export type LessonStatus = 'locked' | 'available' | 'completed';

interface ProgressState {
  /** IDs of lessons the user has marked as complete */
  completedLessons: string[];

  /** Mark a lesson as completed (no-op if already completed) */
  markComplete: (lessonId: string) => void;

  /** Remove a lesson from completed (useful for testing/reset) */
  markIncomplete: (lessonId: string) => void;

  /** Reset all progress */
  resetProgress: () => void;

  /**
   * Returns the status of a given lesson:
   * - 'completed' if already in completedLessons
   * - 'available' otherwise (open curriculum — prerequisites never lock)
   * - 'locked' only when the lesson id does not exist in the curriculum
   */
  getLessonStatus: (lessonId: string) => LessonStatus;

  /**
   * Prerequisites of this lesson the learner has not completed yet.
   * Advisory only — shown as "recommended first", never as a lock.
   */
  getPrereqGap: (lessonId: string) => string[];
}

export const useProgressStore = create<ProgressState>()(
  persist(
    (set, get) => ({
      completedLessons: [],

      markComplete: (lessonId: string) =>
        set((state) => ({
          completedLessons: state.completedLessons.includes(lessonId)
            ? state.completedLessons
            : [...state.completedLessons, lessonId],
        })),

      markIncomplete: (lessonId: string) =>
        set((state) => ({
          completedLessons: state.completedLessons.filter((id) => id !== lessonId),
        })),

      resetProgress: () => set({ completedLessons: [] }),

      getLessonStatus: (lessonId: string): LessonStatus => {
        const { completedLessons } = get();

        // Already done?
        if (completedLessons.includes(lessonId)) return 'completed';

        // Open curriculum: every existing lesson is available. Prerequisites
        // are surfaced separately (getPrereqGap) as recommendations.
        for (const track of tracks) {
          for (const mod of track.modules) {
            for (const lesson of mod.lessons) {
              if (lesson.id === lessonId) return 'available';
            }
          }
        }

        // Lesson not found — the only 'locked' left (renders as unavailable).
        return 'locked';
      },

      getPrereqGap: (lessonId: string): string[] => {
        const { completedLessons } = get();
        for (const track of tracks) {
          for (const mod of track.modules) {
            for (const lesson of mod.lessons) {
              if (lesson.id === lessonId) {
                return lesson.prerequisites.filter(
                  (prereq) => !completedLessons.includes(prereq)
                );
              }
            }
          }
        }
        return [];
      },
    }),
    {
      name: 'interactive-roadmaps-progress',
    }
  )
);
