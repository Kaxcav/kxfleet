import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { ModuleHeader } from "./module-page";
import { useOsAccess } from "./os/os-data";
import { CalculatorsTab } from "./preventiva/calculators-tab";
import { FleetTab } from "./preventiva/fleet-tab";
import { PlansTab } from "./preventiva/plans-tab";

export function PreventivaPage() {
  const { canOperate } = useOsAccess();
  const [tab, setTab] = useState("frota");
  return (
    <>
      <ModuleHeader slug="preventiva" title="Preventiva" description="Veja a situação da preventiva de cada ativo, cadastre os planos e configure os calculadores." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="frota">Frota</TabsTrigger>
          <TabsTrigger value="planos">Planos</TabsTrigger>
          <TabsTrigger value="calculadores">Calculador de Preventivas</TabsTrigger>
        </TabsList>
        <TabsContent value="frota"><FleetTab canOperate={canOperate} /></TabsContent>
        <TabsContent value="planos"><PlansTab canOperate={canOperate} /></TabsContent>
        <TabsContent value="calculadores"><CalculatorsTab canOperate={canOperate} /></TabsContent>
      </Tabs>
    </>
  );
}
