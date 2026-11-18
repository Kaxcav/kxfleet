import { useMemo } from "react";
import { useAccess } from "../../lib/access-projection";
import { navigation, visibleNavigation, type NavigationGroup } from "./navigation";

/** Menu filtrado pela Central de controle e pelo papel do usuário. */
export function useVisibleNavigation(): NavigationGroup[] {
  const { modules, isAdmin } = useAccess();
  return useMemo(() => visibleNavigation(navigation, { modules, isAdmin }), [modules, isAdmin]);
}
