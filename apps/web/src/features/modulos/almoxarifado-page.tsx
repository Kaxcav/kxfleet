import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { HistoryTab } from "./almoxarifado/history-tab";
import { InventoryTab } from "./almoxarifado/inventory-tab";
import { KanbanTab } from "./almoxarifado/kanban-tab";
import { ModuleHeader } from "./module-page";
import { useOsAccess } from "./os/os-data";

type Tab = "inventory" | "movements" | "history";

export function AlmoxarifadoPage() {
  const { canOperate } = useOsAccess();
  const [tab, setTab] = useState<Tab>("inventory");
  return <div>
    <ModuleHeader slug="almoxarifado" title="Almoxarifado" description="Estoque por unidade: inventário, pedidos de peças, transferências e reposição." />
    <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
      <TabsList className="mb-6">
        <TabsTrigger value="inventory">Inventário</TabsTrigger>
        <TabsTrigger value="movements">Movimentações</TabsTrigger>
        <TabsTrigger value="history">Histórico de movimentações</TabsTrigger>
      </TabsList>
      <TabsContent value="inventory"><InventoryTab canOperate={canOperate} /></TabsContent>
      <TabsContent value="movements"><KanbanTab canOperate={canOperate} onOpenHistory={() => setTab("history")} /></TabsContent>
      <TabsContent value="history"><HistoryTab /></TabsContent>
    </Tabs>
  </div>;
}
