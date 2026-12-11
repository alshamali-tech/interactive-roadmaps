import { describe, it, expect } from 'vitest';
import type { Lesson, Module, Track } from './schema';
import { validateDAG } from './schema';
import { tracks } from './graph';

describe('Data Schema Validation', () => {
  it('valid Lesson object matches TypeScript interface', () => {
    const lesson: Lesson = {
      id: 'lesson-1',
      title: 'Introduction to Variables',
      prerequisites: [],
      metadata: {
        difficulty: 'beginner',
        estimatedMinutes: 15,
        tags: ['variables', 'basics'],
        version: '1.0.0'
      },
      content: {
        markdown: '# Variables\nLearn about variables',
        widgets: []
      }
    };

    expect(lesson.id).toBe('lesson-1');
    expect(lesson.metadata.difficulty).toBe('beginner');
    expect(lesson.content.markdown).toContain('Variables');
  });

  it('Lesson without required metadata fields fails validation', () => {
    const invalidLesson: Lesson = {
      id: 'lesson-1',
      title: 'Test',
      prerequisites: [],
      // @ts-expect-error - This should fail because metadata.difficulty is required
      metadata: {
        estimatedMinutes: 10,
        tags: [],
        version: '1.0.0'
      },
      content: { markdown: '', widgets: [] }
    };

    // This test passes if TypeScript catches the error above
    expect(invalidLesson).toBeDefined();
  });

  it('valid Module contains an array of Lessons', () => {
    const module: Module = {
      id: 'module-1',
      title: 'Basics',
      description: 'Learn the basics',
      lessons: [
        {
          id: 'lesson-1',
          title: 'Lesson 1',
          prerequisites: [],
          metadata: {
            difficulty: 'beginner',
            estimatedMinutes: 10,
            tags: [],
            version: '1.0.0'
          },
          content: { markdown: '', widgets: [] }
        }
      ]
    };

    expect(module.lessons).toHaveLength(1);
    expect(module.lessons[0].id).toBe('lesson-1');
  });

  it('valid Track contains an array of Modules', () => {
    const track: Track = {
      id: 'track-1',
      title: 'Software Engineering',
      description: 'Learn software engineering',
      modules: [
        {
          id: 'module-1',
          title: 'Module 1',
          description: 'First module',
          lessons: []
        }
      ]
    };

    expect(track.modules).toHaveLength(1);
    expect(track.modules[0].id).toBe('module-1');
  });
});

/**
 * validateDAG existed for a long time with no caller anywhere — not even a test —
 * so nothing ever checked the curriculum that actually ships. These cases give it
 * a real job: a typo'd prerequisite in authored content currently produces a
 * permanently locked lesson rather than a failure.
 */
describe('Shipped curriculum graph integrity', () => {
  it('every prerequisite resolves to a real lesson id', () => {
    const result = validateDAG(tracks);
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('has no duplicate lesson ids across tracks', () => {
    const ids = tracks
      .flatMap((track) => track.modules)
      .flatMap((mod) => mod.lessons)
      .map((lesson) => lesson.id);

    const duplicates = ids.filter(
      (id, index) => ids.indexOf(id) !== index
    );

    // Duplicate ids break progress tracking: completing one marks the other done.
    expect([...new Set(duplicates)]).toEqual([]);
  });

  it('detects a prerequisite pointing at a lesson that does not exist', () => {
    const broken: Track = {
      id: 't1',
      title: 'T',
      description: 'D',
      modules: [
        {
          id: 'm1',
          title: 'M',
          description: 'D',
          lessons: [
            {
              id: 'a',
              title: 'A',
              description: '',
              prerequisites: ['missing-lesson'],
              metadata: {
                difficulty: 'beginner',
                estimatedMinutes: 5,
                tags: [],
                version: '1.0.0',
              },
              content: { markdown: 'A', widgets: [] },
            },
          ],
        },
      ],
    };

    const result = validateDAG([broken]);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('missing-lesson');
  });

  it('detects a prerequisite cycle, which would lock both lessons forever', () => {
    const lesson = (id: string, prerequisites: string[]): Lesson => ({
      id,
      title: id,
      description: '',
      prerequisites,
      metadata: {
        difficulty: 'beginner',
        estimatedMinutes: 5,
        tags: [],
        version: '1.0.0',
      },
      content: { markdown: id, widgets: [] },
    });

    const cyclic: Track = {
      id: 't1',
      title: 'T',
      description: 'D',
      modules: [
        {
          id: 'm1',
          title: 'M',
          description: 'D',
          lessons: [lesson('a', ['b']), lesson('b', ['a'])],
        },
      ],
    };

    const result = validateDAG([cyclic]);
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ').toLowerCase()).toContain('circular dependency');
  });

  it('keeps every lesson long enough to be worth opening', () => {
    const short = tracks
      .flatMap((track) => track.modules)
      .flatMap((mod) => mod.lessons)
      .filter((lesson) => lesson.metadata.estimatedMinutes < 3);

    expect(short.map((lesson) => lesson.id)).toEqual([]);
  });
});
