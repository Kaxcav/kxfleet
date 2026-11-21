import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronsUpDown, Download, LogOut, PanelLeftClose, PanelLeftOpen, UserRound } from "lucide-react";
import {
  Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "ui";
import { cn } from "cn";
import type { Bootstrap } from "../../lib/api";
import { notify } from "../../features/shared/notify";
import { developerItem, footerNavigation, type NavigationItem } from "./navigation";
import { useVisibleNavigation } from "./use-visible-navigation";
import { LocalizadorId } from "./localizador-id";
import { downloadMyData, ME_EXPORT_DESCRIPTION } from "./me-export";
import { ProfileDialog } from "./profile-dialog";
import type { AppSearch } from "../../features/shared/search";
import { menuTourId } from "../../features/treinamento/tour-ids";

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
            Gestão de frota
          </p>
        </div>
      )}
    </div>
  );
}

function NavLink({ item, collapsed, onNavigate }: { item: NavigationItem; collapsed: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      data-tour={menuTourId(item.to)}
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
      className={cn("flex h-8.5 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-all duration-150 focus-visible:outline-1 focus-visible:outline-ring", collapsed && "justify-center")}
    >
      <Icon className="size-4 shrink-0 transition-colors" aria-hidden="true" />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
}

function UserMenu({ bootstrap, collapsed, onNavigate, onLogout }: { bootstrap: Bootstrap; collapsed: boolean; onNavigate?: () => void; onLogout: () => void }) {
  const [profileOpen, setProfileOpen] = useState(false);
  const initials = bootstrap.user.name.slice(0, 2).toUpperCase();
  const exportMyData = useMutation({
    mutationFn: () => downloadMyData(),
    onSuccess: (filename) => notify.success(`Arquivo ${filename} baixado. ${ME_EXPORT_DESCRIPTION}`),
    onError: (error) => notify.error(error, "Não foi possível baixar os seus dados agora."),
  });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className={cn("h-auto w-full gap-2.5 px-2 py-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground", collapsed ? "justify-center" : "justify-start")}
            aria-label={`Menu do usuário ${bootstrap.user.name}`}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-bold text-primary" aria-hidden="true">{initials}</span>
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-xs font-semibold">{bootstrap.user.name}</span>
                  <span className="block truncate text-[11px] font-normal text-sidebar-foreground/60">{bootstrap.user.email}</span>
                </span>
                <ChevronsUpDown className="size-3.5 shrink-0 text-sidebar-foreground/60" aria-hidden="true" />
              </>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          <DropdownMenuLabel className="truncate">{bootstrap.user.name}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => { setProfileOpen(true); }}>
            <UserRound aria-hidden="true" />
            Editar perfil
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={exportMyData.isPending}
            title={ME_EXPORT_DESCRIPTION}
            onSelect={() => { exportMyData.mutate(); }}
          >
            <Download aria-hidden="true" />
            {exportMyData.isPending ? "Baixando dados…" : "Baixar meus dados"}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { onNavigate?.(); onLogout(); }}>
            <LogOut aria-hidden="true" />
            Sair
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ProfileDialog open={profileOpen} onOpenChange={setProfileOpen} bootstrap={bootstrap} />
    </>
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
      <LocalizadorId tenantId={bootstrap.active_tenant.id} collapsed={collapsed} onNavigate={onNavigate} onExpand={onCollapse} />
      <nav
        className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-3 py-2"
        aria-label="Navegação principal"
        data-tour="menu-principal"
      >
        {navigation.map((group) => (
          <div key={group.id}>
            {!collapsed && group.label ? (
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-[0.04em] text-sidebar-foreground/60">
                {group.label}
              </p>
            ) : null}
            <ul className="space-y-0.5">
              {group.items.map((item) => (
                <li key={item.to}><NavLink item={item} collapsed={collapsed} onNavigate={onNavigate} /></li>
              ))}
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
      <div className="border-t border-sidebar-border p-3">
        <nav aria-label="Configurações e ajuda">
          <ul className="space-y-0.5">
            {footerNavigation.map((item) => (
              <li key={item.to}><NavLink item={item} collapsed={collapsed} onNavigate={onNavigate} /></li>
            ))}
          </ul>
        </nav>
        <div className="mt-2" data-tour="menu-usuario">
          <UserMenu bootstrap={bootstrap} collapsed={collapsed} onNavigate={onNavigate} onLogout={onLogout} />
        </div>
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
          <SheetTitle>Menu</SheetTitle>
          <SheetDescription>Telas do sistema</SheetDescription>
        </SheetHeader>
        <SidebarContent {...props} onNavigate={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}
