import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { themeOf } from "../shared/account.ts";
import type { User } from "../shared/types.ts";
import { AuthContext, useAuth } from "./api.ts";
import { auth, db } from "./firebase.ts";
import { applyTheme, savedTheme } from "./theme.ts";
import { applyPrefs, savedPrefs } from "./prefs.ts";
import { prefsOf } from "../shared/prefs.ts";
import { Home } from "./screens/Home.tsx";
import { Login, Signup } from "./screens/Auth.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { watchErrors } from "./errorLog.ts";
import { Toaster } from "./components/feedback/Toast.tsx";
import "./fonts.css";
import "./styles.css";
import "./shell.css";
import "./lists.css";
import "./themes.css";
import "./themes-menus.css";
import { PageLoader } from "./components/feedback/Loader.tsx";
import { TourPill } from "./tours.tsx";
import { QuickFindHost } from "./components/library/quickFindShell.tsx";
import { startLanguage } from "./i18n/index.ts";

applyTheme(savedTheme());
applyPrefs(savedPrefs());

// Each screen loads only when it's opened, so the front page doesn't download the GM table,
// the effect builder and every other screen first.
const Join = lazy(() => import("./screens/Join.tsx").then((m) => ({ default: m.Join })));
const GamePage = lazy(() => import("./screens/GamePage.tsx").then((m) => ({ default: m.GamePage })));
const Board = lazy(() => import("./screens/Board.tsx").then((m) => ({ default: m.Board })));
const Watch = lazy(() => import("./screens/Watch.tsx").then((m) => ({ default: m.Watch })));
const Gm = lazy(() => import("./screens/Gm.tsx").then((m) => ({ default: m.Gm })));
const Remote = lazy(() => import("./screens/Remote.tsx").then((m) => ({ default: m.Remote })));
const MapsPage = lazy(() => import("./screens/MapsPage.tsx").then((m) => ({ default: m.MapsPage })));
const Play = lazy(() => import("./screens/Play.tsx").then((m) => ({ default: m.Play })));
const CharacterSheet = lazy(() => import("./screens/CharacterSheet.tsx").then((m) => ({ default: m.CharacterSheet })));
const Npcs = lazy(() => import("./screens/Npcs.tsx").then((m) => ({ default: m.Npcs })));
const Settings = lazy(() => import("./screens/Settings.tsx").then((m) => ({ default: m.Settings })));
const Packages = lazy(() => import("./screens/Packages.tsx").then((m) => ({ default: m.Packages })));
const EquipmentLibrary = lazy(() => import("./screens/EquipmentLibrary.tsx").then((m) => ({ default: m.EquipmentLibrary })));
const Items = lazy(() => import("./screens/Items.tsx").then((m) => ({ default: m.Items })));
const Effects = lazy(() => import("./screens/Effects.tsx").then((m) => ({ default: m.Effects })));
const WorkshopBrowse = lazy(() => import("./screens/Workshop.tsx").then((m) => ({ default: m.WorkshopBrowse })));
const WorkshopListing = lazy(() => import("./screens/Workshop.tsx").then((m) => ({ default: m.WorkshopListing })));
const WorkshopMine = lazy(() => import("./screens/Workshop.tsx").then((m) => ({ default: m.WorkshopMine })));
const WorkshopCreator = lazy(() => import("./screens/Workshop.tsx").then((m) => ({ default: m.WorkshopCreator })));
const WorkshopAdmin = lazy(() => import("./screens/Workshop.tsx").then((m) => ({ default: m.WorkshopAdmin })));
const PublishCharacter = lazy(() => import("./screens/PublishCharacter.tsx").then((m) => ({ default: m.PublishCharacter })));
const LibraryHub = lazy(() => import("./screens/LibraryHub.tsx").then((m) => ({ default: m.LibraryHub })));
const Library = lazy(() => import("./screens/Library.tsx").then((m) => ({ default: m.Library })));
const Help = lazy(() => import("./screens/Help.tsx").then((m) => ({ default: m.Help })));
const Learn = lazy(() => import("./screens/Learn.tsx").then((m) => ({ default: m.Learn })));
const Vfx = lazy(() => import("./screens/Vfx.tsx").then((m) => ({ default: m.Vfx })));
const Account = lazy(() => import("./screens/Account.tsx").then((m) => ({ default: m.Account })));
const Privacy = lazy(() => import("./screens/Legal.tsx").then((m) => ({ default: m.Privacy })));
const Terms = lazy(() => import("./screens/Legal.tsx").then((m) => ({ default: m.Terms })));
const Cookies = lazy(() => import("./screens/Legal.tsx").then((m) => ({ default: m.Cookies })));

/** The enemy templates page became the Character editor. */
function OldEnemiesLink() {
  const location = useLocation();
  return <Navigate to={location.pathname.replace(/\/enemies$/, "/npcs")} replace />;
}

/** Libraries moved to /library/:id, beside the top bar's Library; old links (and their ?entry=) still work. */
function OldLibraryLink() {
  const location = useLocation();
  const id = location.pathname.split("/")[2];
  return <Navigate to={`/library/${id}${location.search}`} replace />;
}

function Loading() {
  return <PageLoader />;
}


/** Sends logged-out visitors to the login page, then back here afterwards. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  if (user === undefined) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
}

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(
    () =>
      // A spectator's anonymous sign-in (the watch link, shared/watch.ts) isn't an account.
      onAuthStateChanged(auth, (u) =>
        setUser(u && !u.isAnonymous ? { id: u.uid, email: u.email ?? "", displayName: u.displayName ?? u.email ?? "" } : null),
      ),
    [],
  );
  // Your theme follows your account onto every device you log in on.
  const uid = user?.id;
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, "users", uid),
      (snap) => {
        if (!snap.exists()) return;
        applyTheme(themeOf(snap.data().theme));
        applyPrefs(prefsOf(snap.data().prefs));
      },
      () => {},
    );
  }, [uid]);

  const authed = (el: ReactNode) => <RequireAuth>{el}</RequireAuth>;
  return (
    <AuthContext.Provider value={{ user, setUser }}>
      <BrowserRouter>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/cookies" element={<Cookies />} />
            <Route path="/settings" element={authed(<Account />)} />
            <Route path="/join/:code" element={authed(<Join />)} />
            <Route path="/games/:id" element={authed(<GamePage />)} />
            <Route path="/games/:id/gm" element={authed(<Gm />)} />
            <Route path="/games/:id/remote" element={authed(<Remote />)} />
            <Route path="/games/:id/maps" element={authed(<MapsPage />)} />
            <Route path="/games/:id/board" element={authed(<Board />)} />
            <Route path="/games/:id/play" element={authed(<Play />)} />
            <Route path="/games/:id/characters/:uid" element={authed(<CharacterSheet />)} />
            <Route path="/games/:id/npcs" element={authed(<Npcs />)} />
            <Route path="/games/:id/settings" element={authed(<Settings />)} />
            <Route path="/games/:id/enemies" element={<OldEnemiesLink />} />
            <Route path="/games/:id/items" element={authed(<Items />)} />
            <Route path="/games/:id/equipment" element={authed(<EquipmentLibrary />)} />
            {/* The Page library is the Equipment library's Pages tab now; old links open it there. */}
            <Route path="/games/:id/pages" element={authed(<EquipmentLibrary initialTab="library" />)} />
            <Route path="/games/:id/effects" element={authed(<Effects />)} />
            <Route path="/games/:id/vfx" element={authed(<Vfx />)} />
            <Route path="/games/:id/packages" element={authed(<Packages />)} />
            <Route path="/games/:id/library" element={<OldLibraryLink />} />
            <Route path="/library" element={authed(<LibraryHub />)} />
            <Route path="/library/:id" element={authed(<Library />)} />
            <Route path="/games/:id/publish-character" element={authed(<PublishCharacter />)} />
            <Route path="/watch/:code" element={<Watch />} />
            <Route path="/help" element={<Help />} />
            <Route path="/help/:topic" element={<Help />} />
            <Route path="/learn" element={<Learn />} />
            <Route path="/learn/:lesson" element={<Learn />} />
            <Route path="/workshop" element={authed(<WorkshopBrowse />)} />
            <Route path="/workshop/mine" element={authed(<WorkshopMine />)} />
            <Route path="/workshop/admin" element={authed(<WorkshopAdmin />)} />
            <Route path="/workshop/creator/:uid" element={authed(<WorkshopCreator />)} />
            <Route path="/workshop/:listingId" element={authed(<WorkshopListing />)} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <QuickFindHost />
        </Suspense>
        {user && <TourPill />}
      </BrowserRouter>
      <Toaster />
    </AuthContext.Provider>
  );
}

// A new deploy can remove the files an old open page asks for: reload to get the new ones.
window.addEventListener("vite:preloadError", () => location.reload());

// The last few errors, for "Report a problem" (src/errorLog.ts).
watchErrors();

// The language picked on this device, or the browser's (src/i18n). English needs no loading.
void startLanguage();

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
