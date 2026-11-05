import { queryOptions } from "@tanstack/react-query";
import { ApiError, getBootstrap } from "./api";

export const bootstrapQueryOptions = (tenant?: string) => queryOptions({
  queryKey: ["bootstrap", tenant ?? "default"] as const,
  queryFn: () => getBootstrap(tenant),
  staleTime: 30_000,
  retry: (attempt, error) => !(error instanceof ApiError && [401, 403, 404].includes(error.status)) && attempt < 2,
});
