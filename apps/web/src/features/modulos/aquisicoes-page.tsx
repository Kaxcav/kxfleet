import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { PackagePlus, Plus } from "lucide-react";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { opsApi } from "../../lib/ops-api";
import { notify } from "../shared/notify";
import { useOsAccess } from "./os/os-data";
import { BoardView } from "./aquisicao/board-view";
import { DetailView } from "./aquisicao/detail-view";
import { RequestDialog } from "./aquisicao/request-dialog";
import { WorkshopBudgets } from "./aquisicao/workshop-budgets";
import { ModuleHeader } from "./module-page";

/** Aquisição de Peças: cotações com distribuidores (quadro, lista e detalhe) e, em outra aba, os orçamentos de oficina. */
export function AquisicoesPage() {
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const { canOperate } = useOsAccess();
  const [tab, setTab] = useState("quotes");
  const [openId, setOpenId] = useState("");
  const [requestOpen, setRequestOpen] = useState(false);

  const replenish = useMutation({
    mutationFn: () => opsApi.generateReplenishmentAcquisition(typeof search.unit === "string" ? search.unit : undefined),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["acq-board"] });
      notify.success(`Reposição criada: ${created.code}.`);
      setTab("quotes");
      setOpenId(created.id);
    },
    onError: (error) => notify.error(error, "Não foi possível gerar a reposição do almoxarifado."),
  });

  const actions = canOperate ? <div className="flex flex-wrap items-center gap-2">
    <Button size="sm" variant="outline" disabled={replenish.isPending} onClick={() => replenish.mutate()}><PackagePlus aria-hidden="true" />{replenish.isPending ? "Gerando..." : "Gerar reposição do almoxarifado"}</Button>
    <Button size="sm" onClick={() => setRequestOpen(true)}><Plus aria-hidden="true" />Solicitar orçamento</Button>
  </div> : undefined;

  return <div>
    <ModuleHeader slug="aquisicoes" title="Aquisição de Peças" description="Do pedido de cotação à compra concluída." actions={actions} />
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList className="mb-4"><TabsTrigger value="quotes">Cotações</TabsTrigger><TabsTrigger value="workshop">Orçamentos de oficina</TabsTrigger></TabsList>
      <TabsContent value="quotes">{openId ? <DetailView id={openId} onBack={() => setOpenId("")} /> : <BoardView onOpen={setOpenId} />}</TabsContent>
      <TabsContent value="workshop"><WorkshopBudgets canOperate={canOperate} /></TabsContent>
    </Tabs>
    <RequestDialog open={requestOpen} onOpenChange={setRequestOpen} onCreated={(id) => { setTab("quotes"); setOpenId(id); }} />
  </div>;
}
