import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllCustomCourses, deleteCustomCourse } from '@/engine/localCourses';
import { clearLessonHistory, pruneHistory } from '@/engine/generationHistory';
import { isDraftPreview } from '@/engine/mcpBridge';
import { McpDraftsPanel } from '@/components/core/McpDraftsPanel';
import { LearningStatsPanel } from '@/components/core/LearningStatsPanel';
import type { CustomCourse } from '@/engine/localCourses';
import { BookOpen, Clock, Trash2, Plus } from 'lucide-react';
import { usePageMeta } from '@/hooks/usePageMeta';

export function MyCourses() {
  const navigate = useNavigate();
  const [courses, setCourses] = useState<CustomCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const aliveRef = useRef(true);

  usePageMeta({
    title: 'My Courses · Interactive Roadmaps',
    description:
      'Courses you generated from your own notes, docs and articles — stored locally in this browser, ready offline.',
  });

  useEffect(() => {
    aliveRef.current = true;

    const run = async () => {
      try {
        const allCourses = await getAllCustomCourses();
        if (aliveRef.current) setCourses(allCourses);
      } catch (err) {
        console.error('Failed to load courses:', err);
      } finally {
        if (aliveRef.current) setLoading(false);
      }
    };

    void run();
    // Age out abandoned stage journals (S8) — nothing else calls this.
    void pruneHistory();

    return () => {
      aliveRef.current = false;
    };
  }, []);

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`Are you sure you want to delete "${title}"?`)) {
      return;
    }

    try {
      // Delete the S8 stage journal for this course's lessons too — removing only
      // the course row left those IndexedDB records orphaned permanently.
      const target = courses.find((c) => c.id === id);
      if (target) {
        await Promise.all(target.lessons.map((lesson) => clearLessonHistory(lesson.id)));
      }
      await deleteCustomCourse(id);
      setCourses(courses.filter((c) => c.id !== id));
    } catch (err) {
      console.error('Failed to delete course:', err);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-8">
        <div className="flex items-center justify-center py-12">
          <div className="text-muted-foreground">Loading your courses...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8">
        <div>
          <h1 className="text-2xl sm:text-4xl font-bold mb-2">My Custom Courses</h1>
          <p className="text-muted-foreground">
            Courses you've generated from articles, documentation, and notes
          </p>
        </div>
        <button
          onClick={() => navigate('/generate')}
          className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition-colors"
        >
          <Plus size={18} />
          Generate New Course
        </button>
      </div>

      {/* What this browser recorded about your learning */}
      <div className="mb-8">
        <LearningStatsPanel />
      </div>

      {/* MCP drafts the agent has not promoted yet; hidden when the bridge is off */}
      <div className="mb-8">
        <McpDraftsPanel />
      </div>

      {courses.length === 0 ? (
        <div className="text-center py-16">
          <BookOpen className="mx-auto mb-4 text-muted-foreground" size={64} />
          <h2 className="text-2xl font-semibold mb-2">No courses yet</h2>
          <p className="text-muted-foreground mb-6">
            Generate your first interactive course from any article or documentation
          </p>
          <button
            onClick={() => navigate('/generate')}
            className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-primary-foreground rounded-lg font-semibold hover:bg-primary/90 transition-colors"
          >
            <Plus size={20} />
            Generate Your First Course
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map((course) => (
            <div
              key={course.id}
              className="bg-card border border-border rounded-lg overflow-hidden hover:shadow-lg transition-shadow"
            >
              <div className="p-6">
                <h3 className="text-xl font-semibold mb-2 line-clamp-2">
                  {course.title}
                  {isDraftPreview(course.id) && (
                    <span className="ml-2 align-middle rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-700 dark:text-amber-300">
                      draft preview
                    </span>
                  )}
                </h3>
                {course.description && (
                  <p className="text-sm text-muted-foreground mb-4 line-clamp-2">
                    {course.description}
                  </p>
                )}

                <div className="flex items-center gap-4 text-xs text-muted-foreground mb-4">
                  <div className="flex items-center gap-1">
                    <BookOpen size={14} />
                    <span>{course.lessons.length} lessons</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Clock size={14} />
                    <span>{new Date(course.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => navigate(`/course/${course.id}`)}
                    className="flex-1 py-2 px-4 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition-colors"
                  >
                    Open Course
                  </button>
                  <button
                    onClick={() => handleDelete(course.id, course.title)}
                    className="py-2 px-3 bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90 transition-colors"
                    title="Delete course"
                    aria-label={`Delete ${course.title}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
