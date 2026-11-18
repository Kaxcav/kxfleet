import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { PowerOff } from "lucide-react";
import { Button, EmptyState } from "ui";
import { useAccess } from "../../lib/access-projection";
import { isPathEnabled, routeFor } from "./menu-map";

export function ModuleDisabledPage({ label, isAdmin }: { label?: string; isAdmin: boolean }) {
  return (
    <EmptyState
      icon={PowerOff}
      title="Este módulo está desligado pela Central de controle"
      description={`${label ? `${label} foi desligado` : "Esta função foi desligada"} pela administração da empresa. ${isAdmin ? "Você pode religar na Central de controle." : "Se você precisa dela, fale com um administrador."}`}
      action={isAdmin
        ? <Button asChild><Link to="/configuracoes/controle">Abrir a Central de controle</Link></Button>
        : <Button asChild variant="outline"><Link to="/">Voltar para o Início</Link></Button>}
    />
  );
}

/**
 * Protege uma rota: se a chave do módulo está desligada, mostra a página explicativa.
 * Enquanto a projeção carrega ou se ela falhar, deixa passar: o servidor recusa de verdade.
 */
export function ModuleGate({ path, children }: { path: string; children: ReactNode }) {
  const { modules, isAdmin } = useAccess();
  if (isPathEnabled(path, modules)) return <>{children}</>;
  return <ModuleDisabledPage label={routeFor(path)?.label} isAdmin={isAdmin} />;
}
