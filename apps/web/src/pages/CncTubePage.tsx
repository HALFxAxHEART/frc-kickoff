import { Link } from "react-router-dom";
import "../features/cnc/cnc.css";
import "../features/cnc/lighten/lighten.css";
import { TubeGenerator } from "../features/cnc/lighten/TubeGenerator";
import { useDarkTheme } from "../features/cnc/useDarkTheme";

/** /cnc/tube: no upload; pick a tube and the patterns, get one program per face. */
export function CncTubePage() {
  useDarkTheme();
  return (
    <div className="cnc-page lt-wrap">
      <header className="cnc-head">
        <div>
          <h1>Tube pattern</h1>
          <p className="lede">
            Choose a box tube and what to cut on each face. You get one G-code program per face and the order to flip the tube. <Link to="/cnc">Back to the CNC page</Link>
          </p>
        </div>
      </header>
      <TubeGenerator />
    </div>
  );
}
