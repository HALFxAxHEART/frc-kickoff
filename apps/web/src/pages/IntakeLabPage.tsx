import { lazy } from "react";
import { useSearchParams } from "react-router-dom";
import { z } from "zod";
import { RollerLab } from "../features/intake-lab/RollerLab";

// Only the first view comes with the page; the others load when someone opens them. The lab bar switches between them.
const SlapLab = lazy(() => import("../features/preview/SlapLab").then((m) => ({ default: m.SlapLab })));
const StraightLab = lazy(() => import("../features/preview/StraightLab").then((m) => ({ default: m.StraightLab })));
const RollerPathLab = lazy(() => import("../features/roller-path/RollerPathLab").then((m) => ({ default: m.RollerPathLab })));

const VIEWS = {
  rollers: { title: "Intake rollers", Lab: RollerLab },
  slapdown: { title: "Slap-down intake", Lab: SlapLab },
  straightener: { title: "Straightener", Lab: StraightLab },
  path: { title: "Roller path", Lab: RollerPathLab },
};

const tabSchema = z.enum(["rollers", "slapdown", "straightener", "path"]).catch("rollers");

export function IntakeLabPage() {
  const [params] = useSearchParams();
  const { title, Lab } = VIEWS[tabSchema.parse(params.get("tab"))];
  return (
    <div className="intake-lab">
      <h1>{title}</h1>
      <Lab />
    </div>
  );
}
