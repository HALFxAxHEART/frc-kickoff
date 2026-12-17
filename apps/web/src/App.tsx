import { NavLink, Routes, Route } from "react-router-dom";
import { DashboardPage } from "./pages/DashboardPage";
import { GameBreakdownPage } from "./pages/GameBreakdownPage";
import { CycleTimePage } from "./pages/CycleTimePage";
import { DesignMatrixPage } from "./pages/DesignMatrixPage";
import { MechanismLibraryPage } from "./pages/MechanismLibraryPage";
import { ConceptsPage } from "./pages/ConceptsPage";
import { PlaybookPage } from "./pages/PlaybookPage";
import { SimulatePage } from "./pages/SimulatePage";
import { IntakeLabPage } from "./pages/IntakeLabPage";
import { CncPage } from "./pages/CncPage";
import { CncLightenPage } from "./pages/CncLightenPage";
import { CncTubePage } from "./pages/CncTubePage";
import { KickoffWeekendPage } from "./pages/KickoffWeekendPage";

const NAV_LINKS = [
  { to: "/", label: "Dashboard", end: true },
  { to: "/weekend", label: "Kickoff Weekend" },
  { to: "/game", label: "Game Breakdown" },
  { to: "/playbook", label: "Playbook" },
  { to: "/cycle-time", label: "Cycle Time" },
  { to: "/simulate", label: "Simulate" },
  { to: "/intake-lab", label: "Intake Lab" },
  { to: "/design-matrix", label: "Design Matrix" },
  { to: "/mechanisms", label: "Mechanisms" },
  { to: "/concepts", label: "Concepts" },
  { to: "/cnc", label: "CNC" },
];

export function App() {
  return (
    <div className="app-shell">
      <nav className="app-nav">
        <NavLink to="/" className="brand">
          🏗️ FRC Kickoff
        </NavLink>
        {NAV_LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}
          >
            {link.label}
          </NavLink>
        ))}
        {/* The wiring editor is its own page (not a client route), so it gets a full page load. */}
        <a href="/wiring/" className="nav-link">Wiring</a>
      </nav>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/weekend" element={<KickoffWeekendPage />} />
          <Route path="/game" element={<GameBreakdownPage />} />
          <Route path="/playbook" element={<PlaybookPage />} />
          <Route path="/cycle-time" element={<CycleTimePage />} />
          <Route path="/simulate" element={<SimulatePage />} />
          <Route path="/intake-lab" element={<IntakeLabPage />} />
          <Route path="/design-matrix" element={<DesignMatrixPage />} />
          <Route path="/mechanisms" element={<MechanismLibraryPage />} />
          <Route path="/concepts" element={<ConceptsPage />} />
          <Route path="/cnc" element={<CncPage />} />
          <Route path="/cnc/job/:id" element={<CncPage />} />
          <Route path="/cnc/lighten/:jobId" element={<CncLightenPage />} />
          <Route path="/cnc/tube" element={<CncTubePage />} />
        </Routes>
      </main>
    </div>
  );
}
