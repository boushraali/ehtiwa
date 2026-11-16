import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import "./styles.css";
import { ApiError } from "./lib/api";
import { AppLayout, PublicLayout, RequireAuth } from "./components/Layout";
import { Spinner } from "./components/ui";
import Home from "./pages/public/Home";
import { HowItWorks, LevelsPublic, NotFound, Privacy } from "./pages/public/Info";
import { Login, Register } from "./pages/public/Auth";

const Dashboard = lazy(() => import("./pages/app/Dashboard"));
const Children = lazy(() => import("./pages/app/Children"));
const Library = lazy(() => import("./pages/app/Library"));
const ActivityDetail = lazy(() => import("./pages/app/Library").then((m) => ({ default: m.ActivityDetail })));
const NewActivity = lazy(() => import("./pages/app/NewActivity"));
const Generate = lazy(() => import("./pages/app/Generate"));
const RunPage = lazy(() => import("./pages/app/Run"));
const Memories = lazy(() => import("./pages/app/Memories"));
const Community = lazy(() => import("./pages/app/Community"));
const FamilyProfile = lazy(() => import("./pages/app/Community").then((m) => ({ default: m.FamilyProfile })));
const Levels = lazy(() => import("./pages/app/Levels"));
const Report = lazy(() => import("./pages/app/Report"));
const Settings = lazy(() => import("./pages/app/Settings"));
const Admin = lazy(() => import("./pages/Admin"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Don't retry auth/permission/validation errors.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => window.scrollTo(0, 0), [pathname]);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScrollToTop />
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route index element={<Home />} />
              <Route path="how-it-works" element={<HowItWorks />} />
              <Route path="levels" element={<LevelsPublic />} />
              <Route path="privacy" element={<Privacy />} />
              <Route path="login" element={<Login />} />
              <Route path="register" element={<Register />} />
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route
              path="app"
              element={
                <RequireAuth>
                  <AppLayout />
                </RequireAuth>
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="children" element={<Children />} />
              <Route path="activity" element={<NewActivity />} />
              <Route path="library" element={<Library />} />
              <Route path="activities/:id" element={<ActivityDetail />} />
              <Route path="generate" element={<Generate />} />
              <Route path="runs/:id" element={<RunPage />} />
              <Route path="memories" element={<Memories />} />
              <Route path="community" element={<Community />} />
              <Route path="community/families/:id" element={<FamilyProfile />} />
              <Route path="levels" element={<Levels />} />
              <Route path="report" element={<Report />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<NotFound />} />
            </Route>
            <Route
              path="admin"
              element={
                <RequireAuth admin>
                  <AppLayout />
                </RequireAuth>
              }
            >
              <Route index element={<Admin />} />
            </Route>
          </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
