import { Link } from "@tanstack/react-router";
import { LogOut, PanelLeftClose, PanelLeftOpen, Truck } from "lucide-react";
import { Button, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "ui";
import { cn } from "cn";
import type { Bootstrap } from "../../lib/api";
import { developerItem, navigation } from "./navigation";
import type { AppSearch } from "../router";

interface SidebarContentProps {
  bootstrap: Bootstrap;
  collapsed?: boolean;
  onNavigate?: () => void;
  onCollapse?: () => void;
  onLogout: () => void;
}

function Brand({ bootstrap, collapsed }: { bootstrap: Bootstrap; collapsed: boolean }) {
  const branding = bootstrap.active_tenant.branding;
  return (
    <div className={cn("flex h-16 items-center gap-3 border-b border-sidebar-border px-4", collapsed && "justify-center px-2")}>
      {branding?.logo_url ? (
        <img src={branding.logo_url} alt={`Logo ${branding.name ?? bootstrap.active_tenant.name}`} className="size-8 shrink-0 rounded-md object-contain" />
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"><Truck className="size-5" aria-hidden="true" /></span>
      )}
      {!collapsed && <span className="truncate text-base font-semibold">{branding?.name ?? bootstrap.active_tenant.name}</span>}
    </div>
  );
}

export function SidebarContent({ bootstrap, collapsed = false, onNavigate, onCollapse, onLogout }: SidebarContentProps) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <Brand bootstrap={bootstrap} collapsed={collapsed} />
      <nav className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-2 py-4" aria-label="Navegação principal">
        {navigation.map((group) => (
          <div key={group.label}>
            {!collapsed && <p className="mb-1 px-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{group.label}</p>}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      search={(previous: AppSearch) => previous}
                      onClick={onNavigate}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      activeOptions={{ exact: item.to === "/" }}
                      activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
                      inactiveProps={{ className: "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground" }}
                      className="flex h-9 items-center gap-3 rounded-md px-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-sidebar-ring"
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {import.meta.env.DEV && (
          <Link to={developerItem.to} onClick={onNavigate} className={cn("flex h-9 items-center gap-3 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-sidebar-accent", collapsed && "justify-center")} aria-label={collapsed ? developerItem.label : undefined}>
            <developerItem.icon className="size-4" aria-hidden="true" />{!collapsed && developerItem.label}
          </Link>
        )}
      </nav>
      <div className="border-t border-sidebar-border p-2">
        {!collapsed && <p className="truncate px-2 py-1 text-xs text-muted-foreground">{bootstrap.user.name}</p>}
        <Button variant="ghost" size={collapsed ? "icon" : "sm"} className={cn("w-full", !collapsed && "justify-start")} onClick={onLogout} aria-label="Sair da conta" title="Sair da conta">
          <LogOut aria-hidden="true" />{!collapsed && "Sair"}
        </Button>
      </div>
      {onCollapse && (
        <Button variant="ghost" size="icon" className="absolute top-20 -right-3 hidden size-6 rounded-full border bg-card lg:inline-flex" onClick={onCollapse} aria-label={collapsed ? "Expandir menu" : "Recolher menu"}>
          {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
}

export function DesktopSidebar(props: SidebarContentProps) {
  return <aside className={cn("relative fixed inset-y-0 left-0 z-30 hidden border-r border-sidebar-border transition-[width] lg:block", props.collapsed ? "w-16" : "w-60")}><SidebarContent {...props} /></aside>;
}

export function MobileSidebar({ open, onOpenChange, ...props }: SidebarContentProps & { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-72 border-sidebar-border p-0" showCloseButton>
        <SheetHeader className="sr-only"><SheetTitle>Navegação principal</SheetTitle><SheetDescription>Módulos e configurações do kxfleet</SheetDescription></SheetHeader>
        <SidebarContent {...props} onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
