import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { partsApi } from "../../lib/ops/parts-api";
import { ErrorState, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { ListsTab } from "./pecas/lists-tab";
import { PartsTab } from "./pecas/parts-tab";
import { partsKey, usePartsContext } from "./pecas/pecas-data";
import { RequestPartDialog } from "./pecas/request-part-dialog";
import { RequestsTab } from "./pecas/requests-tab";

const DESCRIPTION = "Catálogo de peças, listas de peças e pedidos de peça para os ativos.";

export function PecasPage() {
  const { tenantId, userId, canOperate } = usePartsContext();
  const [tab, setTab] = useState("pecas");
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestPartId, setRequestPartId] = useState<string | undefined>();
  const query = useQuery({ queryKey: [...partsKey(tenantId), "catalogo"], queryFn: () => partsApi.listCatalog() });

  if (query.isPending) return <><ModuleHeader slug="pecas" title="Peças" description={DESCRIPTION} /><PageSkeleton cards={4} /></>;
  if (query.error) return <><ModuleHeader slug="pecas" title="Peças" description={DESCRIPTION} /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const { catalog, requests } = query.data;
  const pending = requests.filter((request) => request.status === "pending");
  const openRequest = (partId?: string) => { setRequestPartId(partId); setRequestOpen(true); };

  return <div>
    <ModuleHeader slug="pecas" title="Peças" description={DESCRIPTION} actions={canOperate ? <Button onClick={() => openRequest()} disabled={catalog.length === 0}><Plus aria-hidden="true" />Pedir peça</Button> : undefined} />
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList aria-label="Áreas de peças">
        <TabsTrigger value="pecas">Peças</TabsTrigger>
        <TabsTrigger value="listas">Lista de peças</TabsTrigger>
        <TabsTrigger value="pedidos">Pedidos de peça</TabsTrigger>
      </TabsList>
      <TabsContent value="pecas" className="mt-4">
        <PartsTab parts={catalog} canOperate={canOperate} tenantId={tenantId} userId={userId} pendingRequests={pending.length} pendingValue={pending.reduce((sum, request) => sum + request.total_cost, 0)} onRequest={openRequest} />
      </TabsContent>
      <TabsContent value="listas" className="mt-4"><ListsTab parts={catalog} canOperate={canOperate} tenantId={tenantId} /></TabsContent>
      <TabsContent value="pedidos" className="mt-4"><RequestsTab canOperate={canOperate} tenantId={tenantId} onNew={() => openRequest()} /></TabsContent>
    </Tabs>
    <RequestPartDialog open={requestOpen} onOpenChange={setRequestOpen} catalog={catalog} initialPartId={requestPartId} tenantId={tenantId} />
  </div>;
}
