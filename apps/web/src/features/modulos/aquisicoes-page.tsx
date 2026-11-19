import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { PackagePlus, Plus } from "lucide-react";
import { Button, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { opsApi } from "../../lib/ops-api";
import { notify } from "../shared/notify";
import { useOsAccess } from "./os/os-data";
import { ACQ_WORKSHOP_TAB, acqActiveTab, acqIdFromRawLocationSearch, acqIdFromSearch, acqTabValue } from "./aquisicao/acquisition-logic";
import { BoardView } from "./aquisicao/board-view";
import { DetailView } from "./aquisicao/detail-view";
import { RequestDialog } from "./aquisicao/request-dialog";
import { WorkshopBudgets } from "./aquisicao/workshop-budgets";
import { ModuleHeader } from "./module-page";

/** Aquisição de Peças: cotações com distribuidores (quadro, lista e detalhe) e, em outra aba, os orçamentos de oficina. */
export function AquisicoesPage() {
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const { canOperate } = useOsAccess();
  const [requestOpen, setRequestOpen] = useState(false);

  const rawCotacao = typeof window !== "undefined" ? acqIdFromRawLocationSearch(window.location.search) : "";
  const searchOpenId = acqIdFromSearch(search);
  const openId = searchOpenId || rawCotacao;
  const tab = openId ? "quotes" : acqActiveTab(search.tab);

  useEffect(() => {
    if (!searchOpenId && rawCotacao) {
      void navigate({
        to: "/modulos/aquisicoes",
        search: (previous) => ({ ...previous, tab: acqTabValue(rawCotacao) }),
        replace: true,
      });
    }
  }, [navigate, rawCotacao, searchOpenId]);

  const openQuote = (id: string) => {
    void navigate({
      to: "/modulos/aquisicoes",
      search: (previous) => ({ ...previous, tab: id ? acqTabValue(id) : undefined }),
    });
  };
  const closeQuote = () => {
    void navigate({
      to: "/modulos/aquisicoes",
      search: (previous) => ({ ...previous, tab: undefined }),
    });
  };
  const changeTab = (next: string) => {
    void navigate({
      to: "/modulos/aquisicoes",
      search: (previous) => ({ ...previous, tab: next === ACQ_WORKSHOP_TAB ? ACQ_WORKSHOP_TAB : undefined }),
      replace: true,
    });
  };

  const replenish = useMutation({
    mutationFn: () => opsApi.generateReplenishmentAcquisition(typeof search.unit === "string" ? search.unit : undefined),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["acq-board"] });
      notify.success(`Reposição criada: ${created.code}.`);
      openQuote(created.id);
    },
    onError: (error) => notify.error(error, "Não foi possível gerar a reposição do almoxarifado."),
  });

  const actions = canOperate ? <div className="flex flex-wrap items-center gap-2">
    <Button size="sm" variant="outline" disabled={replenish.isPending} onClick={() => replenish.mutate()}><PackagePlus aria-hidden="true" />{replenish.isPending ? "Gerando..." : "Gerar reposição do almoxarifado"}</Button>
    <Button size="sm" onClick={() => setRequestOpen(true)}><Plus aria-hidden="true" />Solicitar orçamento</Button>
  </div> : undefined;

  return <div>
    <ModuleHeader slug="aquisicoes" title="Aquisição de Peças" description="Do pedido de cotação à compra concluída." actions={actions} />
    <Tabs value={tab} onValueChange={changeTab}>
      <TabsList className="mb-4"><TabsTrigger value="quotes">Cotações</TabsTrigger><TabsTrigger value="workshop">Orçamentos de oficina</TabsTrigger></TabsList>
      <TabsContent value="quotes">{openId ? <DetailView id={openId} onBack={closeQuote} /> : <BoardView onOpen={openQuote} />}</TabsContent>
      <TabsContent value="workshop"><WorkshopBudgets canOperate={canOperate} /></TabsContent>
    </Tabs>
    <RequestDialog open={requestOpen} onOpenChange={setRequestOpen} onCreated={(id) => openQuote(id)} />
  </div>;
}
