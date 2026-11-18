import { Link } from "@tanstack/react-router";
import { LogOut, PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";
import { Button, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "ui";
import { cn } from "cn";
import type { Bootstrap } from "../../lib/api";
import { developerItem } from "./navigation";
import { useVisibleNavigation } from "./use-visible-navigation";
import type { AppSearch } from "../../features/shared/search";

interface SidebarContentProps {
  bootstrap: Bootstrap;
  collapsed?: boolean;
  onNavigate?: () => void;
  onCollapse?: () => void;
  onLogout: () => void;
}

/** Emblema neutro, dirigido pelos tokens de marca (primary/primary-foreground).
 *  Sem logo de tenant (branding.logo_url) cai aqui; a cor segue o branding do tenant. */
export function BrandEmblem({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("size-8 shrink-0", className)}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="8" fill="var(--primary)" />
      <path d="M7.5 24.5L14 11.5H19.2L12.7 24.5H7.5Z" fill="var(--primary-foreground)" />
      <path d="M15.6 24.5L22.1 11.5H27.3L20.8 24.5H15.6Z" fill="var(--primary-foreground)" fillOpacity="0.55" />
      <path d="M23.7 24.5L27 18H29.6L26.3 24.5H23.7Z" fill="var(--primary-foreground)" />
    </svg>
  );
}

function Brand({ bootstrap, collapsed }: { bootstrap: Bootstrap; collapsed: boolean }) {
  const branding = bootstrap.active_tenant.branding;
  const title = branding?.name ?? bootstrap.active_tenant.name;

  return (
    <div
      className={cn(
        "flex h-15 items-center gap-3 px-4",
        collapsed && "justify-center px-2"
      )}
    >
      {branding?.logo_url ? (
        <img
          src={branding.logo_url}
          alt={`Logo ${title}`}
          className="size-8 shrink-0 rounded-lg object-contain"
        />
      ) : (
        <BrandEmblem />
      )}
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-extrabold tracking-[-0.03em] text-sidebar-foreground">
            {title}
          </span>
          <p className="truncate text-[11px] font-medium text-sidebar-foreground/60">
            Gestão de Frota
          </p>
        </div>
      )}
    </div>
  );
}

export function SidebarContent({
  bootstrap,
  collapsed = false,
  onNavigate,
  onCollapse,
  onLogout,
}: SidebarContentProps) {
  const navigation = useVisibleNavigation();
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground transition-colors duration-200 select-none">
      <Brand bootstrap={bootstrap} collapsed={collapsed} />
      <nav
        className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 py-3"
        aria-label="Navegação principal"
      >
        {navigation.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.04em] text-sidebar-foreground/60">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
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
                      activeProps={{
                        className:
                          "bg-sidebar-primary text-sidebar-primary-foreground font-semibold shadow-sm [&_svg]:text-sidebar-primary-foreground",
                      }}
                      inactiveProps={{
                        className:
                          "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:text-sidebar-foreground/60 hover:[&_svg]:text-sidebar-primary",
                      }}
                      className="flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all duration-150 focus-visible:outline-1 focus-visible:outline-ring"
                    >
                      <Icon className="size-4 shrink-0 transition-colors" aria-hidden="true" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {import.meta.env.DEV && (
          <Link
            to={developerItem.to}
            onClick={onNavigate}
            className={cn(
              "flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              collapsed && "justify-center"
            )}
            aria-label={collapsed ? developerItem.label : undefined}
          >
            <developerItem.icon className="size-4 text-sidebar-foreground/60" aria-hidden="true" />
            {!collapsed && developerItem.label}
          </Link>
        )}
      </nav>
      <div className="p-3">
        {!collapsed && (
          <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-sidebar-border bg-sidebar-accent/50 px-3 py-2.5 shadow-2xs">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary">
              {bootstrap.user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-semibold text-sidebar-foreground">
                  {bootstrap.user.name}
                </span>
                <ShieldCheck className="size-3.5 shrink-0 text-primary" />
              </div>
              <p className="truncate text-[11px] text-sidebar-foreground/60">
                {bootstrap.user.email}
              </p>
            </div>
          </div>
        )}
        <Button
          variant="ghost"
          size={collapsed ? "icon" : "sm"}
          className={cn(
            "w-full text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            !collapsed && "justify-start text-xs font-medium"
          )}
          onClick={onLogout}
          aria-label="Sair da conta"
          title="Sair da conta"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
          {!collapsed && "Encerrar sessão"}
        </Button>
      </div>
      {onCollapse && (
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-5 -right-3 hidden size-6 rounded-full border border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground lg:inline-flex"
          onClick={onCollapse}
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
        >
          {collapsed ? <PanelLeftOpen className="size-3.5" aria-hidden="true" /> : <PanelLeftClose className="size-3.5" aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
}

export function DesktopSidebar(props: SidebarContentProps) {
  return (
    <aside
      className={cn(
        "relative fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block",
        props.collapsed ? "w-16" : "w-60"
      )}
    >
      <SidebarContent {...props} />
    </aside>
  );
}

export function MobileSidebar({
  open,
  onOpenChange,
  ...props
}: SidebarContentProps & { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0" showCloseButton>
        <SheetHeader className="sr-only">
          <SheetTitle>Navegação principal</SheetTitle>
          <SheetDescription>Módulos operacionais</SheetDescription>
        </SheetHeader>
        <SidebarContent {...props} onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
