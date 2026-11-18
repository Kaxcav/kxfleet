import { queryOptions } from "@tanstack/react-query";
import type { components } from "contracts/gen/ts/types";
import { api } from "../../lib/api";
import { unwrap } from "../shared/api";

export type PolicyState = components["schemas"]["AccessPolicyState"];
export type PolicyVersion = components["schemas"]["AccessPolicyVersion"];

export const CATALOG_KEY = ["access", "catalog"] as const;
export const POLICY_KEY = ["access", "policy"] as const;
export const VERSIONS_KEY = ["access", "versions"] as const;

export const catalogQueryOptions = () => queryOptions({
  queryKey: CATALOG_KEY,
  queryFn: () => unwrap(api.GET("/access/catalog")),
  staleTime: 5 * 60_000,
});

export const policyQueryOptions = () => queryOptions({
  queryKey: POLICY_KEY,
  queryFn: () => unwrap(api.GET("/access/policy")),
  staleTime: 0,
});

export const versionsQueryOptions = () => queryOptions({
  queryKey: VERSIONS_KEY,
  queryFn: async () => (await unwrap(api.GET("/access/policy/versions"))).items,
  staleTime: 0,
});
