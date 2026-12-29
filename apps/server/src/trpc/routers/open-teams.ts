import { publicProcedure, router } from "../trpc";
import { openTeams } from "../../openteams/service";

export const openTeamsRouter = router({
  list: publicProcedure.query(() => openTeams()),
});
