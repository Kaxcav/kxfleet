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
      <rect width="36" height="36" rx="8" fill="#007A33" />
      <path d="M7.5 24.5L14 11.5H19.2L12.7 24.5H7.5Z" fill="#FFFFFF" />
      <path d="M15.6 24.5L22.1 11.5H27.3L20.8 24.5H15.6Z" fill="#86EFAC" />
      <path d="M23.7 24.5L27 18H29.6L26.3 24.5H23.7Z" fill="#FFFFFF" />
    </svg>
  );
}

function Brand({ bootstrap, collapsed }: { bootstrap: Bootstrap; collapsed: boolean }) {
  const branding = bootstrap.active_tenant.branding;
  const rawTitle = branding?.name ?? bootstrap.active_tenant.name;
  const isLogistica = rawTitle.toLowerCase().includes("logsul") || rawTitle.toLowerCase().includes("logística");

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
          alt={`Logo ${rawTitle}`}
          className="size-8 shrink-0 rounded-lg object-contain"
        />
      ) : (
        <SadaEmblem />
      )}
      {!collapsed && (
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="truncate text-[15px] font-extrabold tracking-[-0.03em] text-[#0D2116] dark:text-white">
              SADA
            </span>
            <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[#007A33] dark:text-emerald-400">
              {isLogistica ? "Logística" : "Transportes"}
            </span>
          </div>
          <p className="truncate text-[11px] font-medium text-[#4A6656] dark:text-zinc-400">
            Frota Cegonheira & Zero-KM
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
    <div className="flex h-full flex-col bg-[#ECF2EE] text-[#12261B] transition-colors duration-200 select-none dark:bg-[#07120C] dark:text-zinc-100">
      <Brand bootstrap={bootstrap} collapsed={collapsed} />
      <nav
        className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-3 py-3"
        aria-label="Navegação principal"
      >
        {navigation.map((group) => (
          <div key={group.label}>
            {!collapsed && (
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.04em] text-[#52705F] dark:text-zinc-500">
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
                          "bg-[#007A33] text-white font-semibold shadow-[0_2px_8px_-2px_rgba(0,122,51,0.35),inset_0_1px_0_rgba(255,255,255,0.2)] [&_svg]:text-white",
                      }}
                      inactiveProps={{
                        className:
                          "text-[#2E4B3B] hover:bg-[#DCE9E1] hover:text-[#0B1E14] [&_svg]:text-[#466956] hover:[&_svg]:text-[#007A33] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100 dark:[&_svg]:text-zinc-400 dark:hover:[&_svg]:text-emerald-400",
                      }}
                      className="flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all duration-150 focus-visible:outline-1 focus-visible:outline-emerald-500"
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
              "flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] text-[#2E4B3B] hover:bg-[#DCE9E1] hover:text-[#0B1E14] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100",
              collapsed && "justify-center"
            )}
            aria-label={collapsed ? developerItem.label : undefined}
          >
            <developerItem.icon className="size-4 text-[#466956] dark:text-zinc-400" aria-hidden="true" />
            {!collapsed && developerItem.label}
          </Link>
        )}
      </nav>
      <div className="p-3">
        {!collapsed && (
          <div className="mb-2 flex items-center gap-2.5 rounded-xl border border-[#CFDFD5] bg-white/75 px-3 py-2.5 shadow-2xs dark:border-white/[0.07] dark:bg-white/[0.03] dark:shadow-none">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#007A33]/15 text-xs font-bold text-[#007A33] dark:bg-[#007A33]/30 dark:text-emerald-300">
              {bootstrap.user.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-semibold text-[#0D2116] dark:text-zinc-100">
                  {bootstrap.user.name}
                </span>
                <ShieldCheck className="size-3.5 shrink-0 text-[#007A33] dark:text-emerald-400" />
              </div>
              <p className="truncate text-[11px] text-[#4A6656] dark:text-zinc-400">
                Microsoft 365 · LGPD Ativo
              </p>
            </div>
          </div>
        )}
        <Button
          variant="ghost"
          size={collapsed ? "icon" : "sm"}
          className={cn(
            "w-full text-[#355242] hover:bg-[#DCE9E1] hover:text-[#0B1E14] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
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
          className="absolute top-5 -right-3 hidden size-6 rounded-full border border-[#C5D8CD] bg-white text-[#2E4B3B] shadow-xs hover:bg-[#E4EFE8] hover:text-[#0D2116] dark:border-white/15 dark:bg-[#0C1F15] dark:text-zinc-300 dark:hover:bg-[#133021] dark:hover:text-white lg:inline-flex"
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
      <SheetContent side="left" className="w-72 border-[#CFDFD5] bg-[#ECF2EE] p-0 dark:border-white/[0.08] dark:bg-[#07120C]" showCloseButton>
        <SheetHeader className="sr-only">
          <SheetTitle>Navegação principal</SheetTitle>
          <SheetDescription>Módulos operacionais SADA Transportes</SheetDescription>
        </SheetHeader>
        <SidebarContent {...props} onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
