import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from '@/components/layout/Layout';
import { Home } from '@/pages/Home';

/**
 * Every page except the landing route is code-split.
 *
 * Home is the only route a first-time visitor needs, and it pulls in nothing
 * heavier than the layout. The lesson and generator pages carry the markdown
 * pipeline, the widget registry and IndexedDB — most of what used to sit in one
 * ~1.5 MB entry chunk.
 */
const Lesson = lazy(() => import('@/pages/Lesson').then((m) => ({ default: m.Lesson })));
const CourseGenerator = lazy(() =>
  import('@/pages/CourseGenerator').then((m) => ({ default: m.CourseGenerator }))
);
const MyCourses = lazy(() =>
  import('@/pages/MyCourses').then((m) => ({ default: m.MyCourses }))
);
const CustomCourse = lazy(() =>
  import('@/pages/CustomCourse').then((m) => ({ default: m.CustomCourse }))
);

function PageFallback() {
  return (
    <div
      className="flex items-center justify-center min-h-[50vh] text-sm text-muted-foreground"
      role="status"
    >
      Loading…
    </div>
  );
}

function App() {
  return (
    // One boundary above <Routes>: a nested <Route> only renders through its
    // parent's <Outlet />, so wrapping individual elements instead would mount
    // every lazy page at once.
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/track/:trackId" element={<Home />} />
          <Route path="/lesson/:lessonId" element={<Lesson />} />
          <Route path="/generate" element={<CourseGenerator />} />
          <Route path="/my-courses" element={<MyCourses />} />
          <Route path="/course/:courseId" element={<CustomCourse />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

export default App;
