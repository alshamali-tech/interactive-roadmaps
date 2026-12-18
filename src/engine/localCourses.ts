import Dexie, { type Table } from 'dexie';
import type { GeneratedCourse } from './generatorSchema';
import type { StageOutputRecord } from './generationHistory';

export interface CustomCourse extends GeneratedCourse {
  id: string; // e.g., 'custom-1698765432'
  createdAt: Date;
}

class LocalCoursesDB extends Dexie {
  courses!: Table<CustomCourse, string>;
  /**
   * S8: per-stage raw output journal, keyed `${lessonId}:${stage}`, so an
   * interrupted or failed generation can resume without re-paying for stages that
   * already succeeded. Cleared when a lesson assembles cleanly.
   */
  stageOutputs!: Table<StageOutputRecord, string>;

  constructor() {
    super('AiAcademyLocalCourses');
    this.version(1).stores({
      courses: 'id, createdAt, title' // Primary key and indexed props
    });
    // v2 adds the stage journal; `courses` keeps its existing definition.
    this.version(2).stores({
      courses: 'id, createdAt, title',
      stageOutputs: 'id, lessonId, savedAt',
    });
  }
}

export const db = new LocalCoursesDB();

/**
 * @param id optional stable id. `put` makes this an upsert, so callers that need
 * "one record per thing" (e.g. re-previewing the same MCP draft) can pass a derived id
 * instead of accumulating timestamp-keyed duplicates.
 */
export async function saveGeneratedCourse(
  course: GeneratedCourse,
  id?: string
): Promise<string> {
  // Same reasoning as studyStore's ids: a bare millisecond timestamp collides when
  // two saves land in the same tick, and `put` would silently overwrite the earlier
  // course while its progress keys (`custom:<id>:<lesson>`) stayed behind.
  const courseId = id ?? `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const existing = id ? await db.courses.get(id) : undefined;
  const courseToSave: CustomCourse = {
    ...course,
    id: courseId,
    // Keep the original date on update so a re-preview does not jump to the top of the list.
    createdAt: existing?.createdAt ?? new Date(),
  };

  await db.courses.put(courseToSave);
  return courseId;
}

export async function getAllCustomCourses(): Promise<CustomCourse[]> {
  return await db.courses.orderBy('createdAt').reverse().toArray();
}

export async function getCustomCourseById(id: string): Promise<CustomCourse | undefined> {
  return await db.courses.get(id);
}

export async function deleteCustomCourse(id: string): Promise<void> {
  await db.courses.delete(id);
}
