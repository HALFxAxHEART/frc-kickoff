import { router } from "./trpc";
import { gameRouter } from "./routers/game";
import { cycleScenariosRouter } from "./routers/cycle-scenarios";
import { designMatricesRouter } from "./routers/design-matrices";
import { conceptsRouter } from "./routers/concepts";
import { kickoffRouter } from "./routers/kickoff";
import { simSetupsRouter } from "./routers/sim-setups";
import { wiringRouter } from "./routers/wiring";
import { cncRouter } from "../cnc/router";
import { strategyRouter } from "../strategy/router";
import { openTeamsRouter } from "./routers/open-teams";

export const appRouter = router({
  game: gameRouter,
  cycleScenarios: cycleScenariosRouter,
  designMatrices: designMatricesRouter,
  concepts: conceptsRouter,
  kickoff: kickoffRouter,
  wiring: wiringRouter,
  simSetups: simSetupsRouter,
  cnc: cncRouter,
  strategy: strategyRouter,
  openTeams: openTeamsRouter,
});

export type AppRouter = typeof appRouter;
