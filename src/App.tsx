import { lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from '@/components/layout/Layout';
import { Home } from '@/pages/Home';

/**
 * Every page except the landing route is code-split.
 *
 * Home is the only route a first-time visitor needs, and it pulls in nothing
 * heavier than the layout. The lesson and generator pages carry the markdown
 * pipeline, the widget registry and IndexedDB — most of what used to sit in one
 * ~1.5 MB entry chunk. The matching Suspense boundary is inside `Layout`, around
 * its `<Outlet />`, so fetching a page chunk never takes the sidebar and header
 * with it. (It cannot sit on individual routes here: a nested `<Route>` renders
 * through the parent's outlet, so wrapping elements at this level would mount
 * every lazy page at once.)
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
const Study = lazy(() => import('@/pages/Study').then((m) => ({ default: m.Study })));
const Review = lazy(() => import('@/pages/Review').then((m) => ({ default: m.Review })));
const Glossary = lazy(() => import('@/pages/Glossary').then((m) => ({ default: m.Glossary })));
const TrackMap = lazy(() => import('@/pages/TrackMap').then((m) => ({ default: m.TrackMap })));

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/track/:trackId" element={<Home />} />
        <Route path="/track/:trackId/map" element={<TrackMap />} />
        <Route path="/lesson/:lessonId" element={<Lesson />} />
        <Route path="/study" element={<Study />} />
        <Route path="/review" element={<Review />} />
        <Route path="/glossary" element={<Glossary />} />
        <Route path="/generate" element={<CourseGenerator />} />
        <Route path="/my-courses" element={<MyCourses />} />
        <Route path="/course/:courseId" element={<CustomCourse />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default App;
