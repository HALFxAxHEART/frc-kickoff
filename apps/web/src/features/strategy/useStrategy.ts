import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_WORKSPACE, type StrategyItemData, type StrategyKind } from "@frckickoff/shared";
import { useSearchParams } from "react-router-dom";
import { useTRPC } from "../../lib/trpc";

/** Same live-board idea as Kickoff Weekend: poll so a teammate's change shows up within a few seconds. */
export const POLL_MS = 4000;

export interface SItem<K extends StrategyKind = StrategyKind> {
  id: string;
  data: Extract<StrategyItemData, { kind: K }>;
}

/** `?ws=2027` picks the workspace; the same names as the Kickoff Weekend boards. */
export function useWorkspace(): [string, (ws: string) => void] {
  const [params, setParams] = useSearchParams();
  const workspace = params.get("ws")?.trim() || DEFAULT_WORKSPACE;
  return [
    workspace,
    (ws) =>
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("ws", ws);
        return next;
      }),
  ];
}

export function useStrategy(workspace: string, kinds: StrategyKind[]) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const input = { workspace, kinds };
  const itemsKey = trpc.strategy.items.queryKey(input);

  const itemsQuery = useQuery({ ...trpc.strategy.items.queryOptions(input), refetchInterval: POLL_MS });
  const items = itemsQuery.data ?? [];

  const invalidate = () => queryClient.invalidateQueries({ queryKey: itemsKey });
  const createMutation = useMutation(trpc.strategy.create.mutationOptions({ onSuccess: invalidate }));
  const deleteMutation = useMutation(trpc.strategy.delete.mutationOptions({ onSuccess: invalidate }));
  const updateMutation = useMutation(
    trpc.strategy.update.mutationOptions({
      // Show the edit straight away so the 4 s poll can't flash the old value back.
      onMutate: async (vars) => {
        await queryClient.cancelQueries({ queryKey: itemsKey });
        queryClient.setQueryData(itemsKey, (old) => old?.map((it) => (it.id === vars.id ? { ...it, data: vars.data } : it)));
      },
      onSettled: invalidate,
    }),
  );

  function of<K extends StrategyKind>(kind: K): SItem<K>[] {
    return items.filter((it): it is typeof it & { data: Extract<StrategyItemData, { kind: K }> } => it.data.kind === kind);
  }

  return {
    workspace,
    loading: itemsQuery.isLoading,
    error: itemsQuery.error ?? createMutation.error ?? updateMutation.error ?? deleteMutation.error,
    of,
    create: (data: StrategyItemData) => createMutation.mutateAsync({ workspace, data }),
    update: <K extends StrategyKind>(item: SItem<K>, patch: Partial<Extract<StrategyItemData, { kind: K }>>) =>
      updateMutation.mutate({ id: item.id, data: { ...item.data, ...patch } }),
    remove: (id: string) => deleteMutation.mutate({ id }),
    refresh: invalidate,
  };
}

export type StrategyApi = ReturnType<typeof useStrategy>;
