import { Link } from "@tanstack/react-router";
import { LogOut, PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";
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

export function SadaEmblem({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("size-8 shrink-0", className)}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="5" fill="#007A33" />
      <path
        d="M7 24.5L13.8 11.5H19.4L12.6 24.5H7Z"
        fill="#FFFFFF"
      />
      <path
        d="M15.4 24.5L22.2 11.5H27.8L21 24.5H15.4Z"
        fill="#6EE7B7"
      />
      <path
        d="M23.8 24.5L27.2 18H30L26.6 24.5H23.8Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function Brand({ bootstrap, collapsed }: { bootstrap: Bootstrap; collapsed: boolean }) {
  const branding = bootstrap.active_tenant.branding;
  const rawTitle = branding?.name ?? bootstrap.active_tenant.name;
  const displayTitle = rawTitle.toLowerCase().includes("logsul")
    ? "SADA Logística"
    : rawTitle.toLowerCase().includes("transnorte")
      ? "SADA Transportes"
      : rawTitle;

  return (
    <div
      className={cn(
        "flex h-16 items-center gap-3 border-b border-white/[0.08] bg-[#06100B] px-4",
        collapsed && "justify-center px-2"
      )}
    >
      {branding?.logo_url ? (
        <img
          src={branding.logo_url}
          alt={`Logo ${displayTitle}`}
          className="size-8 shrink-0 rounded object-contain"
        />
      ) : (
        <SadaEmblem />
      )}
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-bold tracking-tight text-white">
              {displayTitle}
            </span>
            <span className="rounded bg-[#007A33]/30 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300 border border-emerald-500/30">
              CCE
            </span>
          </div>
          <p className="truncate font-mono text-[10px] tracking-tight text-zinc-400">
            GRUPO SADA · FROTA & ZERO-KM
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
  return (
    <div className="flex h-full flex-col bg-[#08150E] text-zinc-100 select-none">
      <Brand bootstrap={bootstrap} collapsed={collapsed} />
      <nav
        className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-2.5 py-4"
        aria-label="Navegação principal"
      >
        {navigation.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="mb-1.5 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-400/70">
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
                          "bg-[#007A33]/25 text-white font-medium border-l-2 border-[#00C853] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]",
                      }}
                      inactiveProps={{
                        className:
                          "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100 border-l-2 border-transparent",
                      }}
                      className="flex h-8.5 items-center gap-2.5 rounded-r px-2.5 text-[13px] transition-colors focus-visible:outline-1 focus-visible:outline-emerald-500"
                    >
                      <Icon className="size-4 shrink-0 text-emerald-400/90" aria-hidden="true" />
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
              "flex h-8.5 items-center gap-2.5 rounded px-2.5 text-[13px] text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100",
              collapsed && "justify-center"
            )}
            aria-label={collapsed ? developerItem.label : undefined}
          >
            <developerItem.icon className="size-4 text-emerald-400/80" aria-hidden="true" />
            {!collapsed && developerItem.label}
          </Link>
        )}
      </nav>
      <div className="border-t border-white/[0.08] bg-[#06100B] p-2.5">
        {!collapsed && (
          <div className="mb-2 rounded border border-white/[0.07] bg-white/[0.03] px-2.5 py-2">
            <div className="flex items-center justify-between gap-1">
              <span className="truncate text-xs font-medium text-zinc-100">
                {bootstrap.user.name}
              </span>
              <ShieldCheck className="size-3.5 shrink-0 text-emerald-400" />
            </div>
            <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
              O365 SSO · DLP LGPD ATIVO
            </p>
          </div>
        )}
        <Button
          variant="ghost"
          size={collapsed ? "icon" : "sm"}
          className={cn(
            "w-full text-zinc-300 hover:bg-white/[0.07] hover:text-white",
            !collapsed && "justify-start text-xs"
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
          className="absolute top-20 -right-3 hidden size-6 rounded border border-border bg-card text-foreground shadow-xs lg:inline-flex"
          onClick={onCollapse}
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
        >
          {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </Button>
      )}
    </div>
  );
}

export function DesktopSidebar(props: SidebarContentProps) {
  return (
    <aside
      className={cn(
        "relative fixed inset-y-0 left-0 z-30 hidden border-r border-white/[0.08] transition-[width] lg:block",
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
      <SheetContent side="left" className="w-72 border-white/[0.08] bg-[#08150E] p-0" showCloseButton>
        <SheetHeader className="sr-only">
          <SheetTitle>Navegação principal</SheetTitle>
          <SheetDescription>Módulos operacionais SADA Transportes</SheetDescription>
        </SheetHeader>
        <SidebarContent {...props} onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
