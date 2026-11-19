import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { ConciliadosTab } from "./financeiro/conciliados-tab";
import { ConferenciaNotaFiscalTab } from "./financeiro/conferencia-nf-tab";
import { FaturasTab } from "./financeiro/faturas-tab";
import { NaoConciliadosTab } from "./financeiro/nao-conciliados-tab";
import { ModuleHeader } from "./module-page";
import { useOsAccess } from "./os/os-data";

type Tab = "pending" | "conciliated" | "bills" | "manual";

export function FinanceiroPage() {
  const { canOperate } = useOsAccess();
  const [tab, setTab] = useState<Tab>("pending");
  return <div>
    <ModuleHeader slug="financeiro" title="Financeiro" description="Concilie as O.S. feitas por oficina externa, acompanhe as faturas e confira notas fiscais." />
    <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
      <TabsList className="mb-6 h-auto max-w-full flex-wrap justify-start">
        <TabsTrigger value="pending">Não conciliados</TabsTrigger>
        <TabsTrigger value="conciliated">Conciliados</TabsTrigger>
        <TabsTrigger value="bills">Faturas</TabsTrigger>
        <TabsTrigger value="manual">Nota fiscal lançada à mão</TabsTrigger>
      </TabsList>
      <TabsContent value="pending"><NaoConciliadosTab canOperate={canOperate} /></TabsContent>
      <TabsContent value="conciliated"><ConciliadosTab /></TabsContent>
      <TabsContent value="bills"><FaturasTab canOperate={canOperate} /></TabsContent>
      <TabsContent value="manual"><ConferenciaNotaFiscalTab canOperate={canOperate} /></TabsContent>
    </Tabs>
  </div>;
}
