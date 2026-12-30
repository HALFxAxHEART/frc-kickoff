import { Suspense, lazy, type ComponentType } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { RouteErrorBoundary } from "./shell/RouteErrorBoundary";
import { LabBar } from "./shell/LabBar";
import { SiteHeader } from "./shell/SiteHeader";
import { DashboardPage } from "./pages/DashboardPage";
import { GameBreakdownPage } from "./pages/GameBreakdownPage";
import { CycleTimePage } from "./pages/CycleTimePage";
import { DesignMatrixPage } from "./pages/DesignMatrixPage";
import { MechanismLibraryPage } from "./pages/MechanismLibraryPage";
import { ConceptsPage } from "./pages/ConceptsPage";
import { PlaybookPage } from "./pages/PlaybookPage";
import { KickoffWeekendPage } from "./pages/KickoffWeekendPage";
import { SeasonPage } from "./pages/SeasonPage";
import { SpecPage } from "./features/strategy/SpecPage";
import { CanMapPage } from "./features/strategy/CanMapPage";
import { ControlsPage } from "./features/strategy/ControlsPage";
import { AutosPage } from "./features/strategy/AutosPage";
import { SoftwarePage } from "./features/strategy/SoftwarePage";
import { MatchSimPage } from "./features/strategy/MatchSimPage";
import { PrototypesPage } from "./features/strategy/PrototypesPage";
import { FieldPage } from "./features/strategy/FieldPage";
import { RobotRulesPage } from "./features/strategy/RobotRulesPage";
import { DesignReviewPage } from "./features/strategy/DesignReviewPage";
import { UpdatesPage } from "./features/strategy/UpdatesPage";

// Heavy pages load when someone opens them, so Home stays small on a phone. New heavy pages: add one line like these.
const lazyPage = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const SimulatePage = lazyPage(() => import("./pages/SimulatePage"), "SimulatePage");
const IntakeLabPage = lazyPage(() => import("./pages/IntakeLabPage"), "IntakeLabPage");
const ElevatorCalcPage = lazyPage(() => import("./pages/ElevatorCalcPage"), "ElevatorCalcPage");
const ArmCalcPage = lazyPage(() => import("./pages/ArmCalcPage"), "ArmCalcPage");
const IntakeCalcPage = lazyPage(() => import("./pages/IntakeCalcPage"), "IntakeCalcPage");
const ShooterLabPage = lazyPage(() => import("./pages/ShooterLabPage"), "ShooterLabPage");
const SketchPage = lazyPage(() => import("./pages/SketchPage"), "SketchPage");
const OpenTeamsPage = lazyPage(() => import("./features/openteams/OpenTeamsPage"), "OpenTeamsPage");
const ShotMapPage = lazyPage(() => import("./pages/ShotMapPage"), "ShotMapPage");
const MovingShotPage = lazyPage(() => import("./pages/MovingShotPage"), "MovingShotPage");
const FeedRatePage = lazyPage(() => import("./pages/FeedRatePage"), "FeedRatePage");
const TurretPage = lazyPage(() => import("./pages/TurretPage"), "TurretPage");
const ClimbPage = lazyPage(() => import("./pages/ClimbPage"), "ClimbPage");
const MotorsPage = lazyPage(() => import("./pages/MotorsPage"), "MotorsPage");
const PastGamesPage = lazyPage(() => import("./pages/PastGamesPage"), "PastGamesPage");
const SystemcorePage = lazyPage(() => import("./pages/SystemcorePage"), "SystemcorePage");
const LabsPage = lazyPage(() => import("./pages/LabsPage"), "LabsPage");
const CncPage = lazyPage(() => import("./pages/CncPage"), "CncPage");
const CncLightenPage = lazyPage(() => import("./pages/CncLightenPage"), "CncLightenPage");
const CncTubePage = lazyPage(() => import("./pages/CncTubePage"), "CncTubePage");

/** Old links to the two labs that used to be their own pages. Keeps the rest of the address. */
function ToIntakeTab({ tab }: { tab: "slapdown" | "straightener" }) {
  const { search, hash } = useLocation();
  const params = new URLSearchParams(search);
  params.set("tab", tab);
  return <Navigate to={{ pathname: "/intake-lab", search: `?${params.toString()}`, hash }} replace />;
}

export function App() {
  return (
    <div className="app-shell">
      <SiteHeader />
      <LabBar />
      <main className="app-main" id="main" tabIndex={-1}>
        <RouteErrorBoundary>
        <Suspense fallback={<p className="muted" role="status">Loading…</p>}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/season" element={<SeasonPage />} />
          <Route path="/weekend" element={<KickoffWeekendPage />} />
          <Route path="/game" element={<GameBreakdownPage />} />
          <Route path="/playbook" element={<PlaybookPage />} />
          <Route path="/cycle-time" element={<CycleTimePage />} />
          <Route path="/simulate" element={<SimulatePage />} />
          <Route path="/intake-lab" element={<IntakeLabPage />} />
          <Route path="/elevator" element={<ElevatorCalcPage />} />
          <Route path="/arm" element={<ArmCalcPage />} />
          <Route path="/intake-calc" element={<IntakeCalcPage />} />
          <Route path="/shooter-lab" element={<ShooterLabPage />} />
          <Route path="/sketch" element={<SketchPage />} />
          <Route path="/preview/intake" element={<ToIntakeTab tab="slapdown" />} />
          <Route path="/preview/straightener" element={<ToIntakeTab tab="straightener" />} />
          <Route path="/design-matrix" element={<DesignMatrixPage />} />
          <Route path="/mechanisms" element={<MechanismLibraryPage />} />
          <Route path="/concepts" element={<ConceptsPage />} />
          <Route path="/spec" element={<SpecPage />} />
          <Route path="/field" element={<FieldPage />} />
          <Route path="/match-sim" element={<MatchSimPage />} />
          <Route path="/robot-rules" element={<RobotRulesPage />} />
          <Route path="/prototypes" element={<PrototypesPage />} />
          <Route path="/design-review" element={<DesignReviewPage />} />
          <Route path="/can-map" element={<CanMapPage />} />
          <Route path="/controls" element={<ControlsPage />} />
          <Route path="/autos" element={<AutosPage />} />
          <Route path="/software" element={<SoftwarePage />} />
          <Route path="/updates" element={<UpdatesPage />} />
          <Route path="/open-teams" element={<OpenTeamsPage />} />
          <Route path="/shot-map" element={<ShotMapPage />} />
          <Route path="/moving-shot" element={<MovingShotPage />} />
          <Route path="/feed-rate" element={<FeedRatePage />} />
          <Route path="/turret" element={<TurretPage />} />
          <Route path="/climb" element={<ClimbPage />} />
          <Route path="/motors" element={<MotorsPage />} />
          <Route path="/past-games" element={<PastGamesPage />} />
          <Route path="/systemcore" element={<SystemcorePage />} />
          <Route path="/labs" element={<LabsPage />} />
          <Route path="/cnc" element={<CncPage />} />
          <Route path="/cnc/job/:id" element={<CncPage />} />
          <Route path="/cnc/lighten/:jobId" element={<CncLightenPage />} />
          <Route path="/cnc/tube" element={<CncTubePage />} />
        </Routes>
        </Suspense>
        </RouteErrorBoundary>
      </main>
    </div>
  );
}
