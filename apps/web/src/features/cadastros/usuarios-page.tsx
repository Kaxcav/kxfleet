import { useMemo, useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ClipboardList,
  KeyRound,
  LayoutGrid,
  Link2,
  MailPlus,
  Pencil,
  Plus,
  Search,
  Table2,
  Trash2,
  UserRoundX,
  UsersRound,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { unwrap, unwrapEmpty, useBusinessContext, type Schema } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";
import { friendlyError } from "../shared/errors";
import { ROLE_LABELS } from "../shared/labels";
import { isTenantAdmin, lgpdAnonymizeApi, USER_ANONYMIZE_DESCRIPTION } from "../shared/lgpd-anonymize";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { VIEW_MODE_LABELS } from "../shared/table-format";
import { releaseLock, tryAcquireLock } from "./template-editor/single-flight";
import { InviteLinkDialog } from "./usuarios/invite-link-dialog";
import { TemplateAccessDialog, templateAccessKey } from "./usuarios/template-access-dialog";
import { TemplateAccessSummary } from "./usuarios/template-access-summary";
import {
  buildResendMemberships,
  canAnonymizeUser,
  canGrantRevealConfidential,
  decideInviteOutcome,
  effectiveCanRevealConfidential,
  isAdminRole,
  isUserInvitePending,
  matchesUserSearch,
  pendingInviteActionBlock,
  mergeAndOrderUsers,
  upsertRecentUser,
  userRolesLabel,
  userStatusBadgeVariant,
  userStatusLabel,
  userTemplateAccessLabel,
  validateInviteForm,
  validateMembershipsList,
  type InviteLinkDialogData,
} from "./usuarios/user-row-format";

type UserWithMemberships = Schema["UserWithMemberships"] & { can_reveal_confidential?: boolean };
type Unit = Schema["Unit"];
type MembershipRole = Schema["MembershipRole"];
type ScopeType = Schema["ScopeType"];
interface MembershipDraft {
  key: string;
  role: MembershipRole;
  scope_type: ScopeType;
  scope_id: string;
}
interface DriverForm {
  cnh_number: string;
  cnh_category: string;
  cnh_expiry: string;
  document?: File;
}
interface InviteSubmission {
  email: string;
  name: string;
  memberships: Schema["MembershipInput"][];
}
interface ResendSubmission {
  user: UserWithMemberships;
  memberships: Schema["MembershipInput"][];
}

const roleLabels: Record<MembershipRole, string> = ROLE_LABELS;
let membershipSequence = 0;
function membershipKey(): string { membershipSequence += 1; return `membership-${membershipSequence}`; }
function defaultMembership(tenantId: string): MembershipDraft { return { key: membershipKey(), role: "inspector", scope_type: "tenant", scope_id: tenantId }; }
function fileAsBase64(file: File): Promise<string> {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return window.btoa(binary);
  });
}

function MembershipFields({ value, onChange, tenantId, units }: { value: MembershipDraft[]; onChange(value: MembershipDraft[]): void; tenantId: string; units: Unit[] }) {
  const update = (key: string, patch: Partial<MembershipDraft>) => onChange(value.map((membership) => membership.key === key ? { ...membership, ...patch } : membership));
  return <fieldset><legend className="text-sm font-medium">Perfil e onde vale</legend><p className="mt-1 text-xs text-muted-foreground">Escolha o perfil e se vale para toda a empresa ou só para uma filial.</p><div className="mt-3 space-y-3">{value.map((membership, index) => <div key={membership.key} className="rounded-lg border bg-card p-3"><div className="grid gap-3 sm:grid-cols-2"><div><Label htmlFor={`${membership.key}-role`}>Perfil</Label><Select value={membership.role} onValueChange={(role) => update(membership.key, { role: role as MembershipRole })}><SelectTrigger id={`${membership.key}-role`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(roleLabels).map(([role, label]) => <SelectItem key={role} value={role}>{label}</SelectItem>)}</SelectContent></Select></div><div><Label htmlFor={`${membership.key}-scope`}>Onde vale</Label><Select value={membership.scope_type} onValueChange={(scope) => { const scopeType = scope as ScopeType; update(membership.key, { scope_type: scopeType, scope_id: scopeType === "tenant" ? tenantId : scopeType === "unit" ? units[0]?.id ?? "" : membership.scope_id }); }}><SelectTrigger id={`${membership.key}-scope`} className="mt-2"><SelectValue /></SelectTrigger><SelectContent>{membership.scope_type === "partner" ? <SelectItem value="partner">Toda a plataforma</SelectItem> : null}<SelectItem value="tenant">Toda a empresa</SelectItem><SelectItem value="unit">Filial específica</SelectItem></SelectContent></Select></div></div>{membership.scope_type === "unit" ? <div className="mt-3"><Label htmlFor={`${membership.key}-unit`}>Filial</Label><Select value={membership.scope_id} onValueChange={(scopeId) => update(membership.key, { scope_id: scopeId })}><SelectTrigger id={`${membership.key}-unit`} className="mt-2"><SelectValue placeholder="Selecione uma filial" /></SelectTrigger><SelectContent>{units.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}</SelectContent></Select></div> : null}<div className="mt-3 flex justify-end"><Button type="button" size="icon" variant="ghost" aria-label={`Remover acesso ${index + 1}`} onClick={() => onChange(value.filter((item) => item.key !== membership.key))}><Trash2 aria-hidden="true" /></Button></div></div>)}</div><Button className="mt-3" type="button" size="sm" variant="outline" onClick={() => onChange([...value, defaultMembership(tenantId)])}><Plus aria-hidden="true" />Adicionar acesso</Button>{value.length === 0 ? <p className="mt-2 text-sm text-status-fail">Adicione pelo menos um perfil.</p> : null}</fieldset>;
}

export function UsuariosPage() {
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const { tenantId } = useBusinessContext();
  const [term, setTerm] = useState(search.q ?? "");
  const [dialog, setDialog] = useState<"invite" | "memberships" | "driver">();
  const [selected, setSelected] = useState<UserWithMemberships>();
  const [invite, setInvite] = useState({ email: "", name: "" });
  const [memberships, setMemberships] = useState<MembershipDraft[]>([]);
  const [canRevealConfidential, setCanRevealConfidential] = useState(false);
  const [driver, setDriver] = useState<DriverForm>({ cnh_number: "", cnh_category: "", cnh_expiry: "" });
  const [accessUser, setAccessUser] = useState<UserWithMemberships>();
  const [suspendTarget, setSuspendTarget] = useState<UserWithMemberships>();
  const [anonymizeTarget, setAnonymizeTarget] = useState<UserWithMemberships>();
  const [viewMode, setViewMode] = useState<"cards" | "grid">("grid");
  const [inviteLinkDialog, setInviteLinkDialog] = useState<InviteLinkDialogData>();
  const [recentByTenant, setRecentByTenant] = useState<Record<string, UserWithMemberships[]>>({});
  const [highlightedByTenant, setHighlightedByTenant] = useState<Record<string, string>>({});
  const [gridResetKey, setGridResetKey] = useState(0);
  const inviteLockRef = useRef(false);
  const resendLockRef = useRef(false);

  const { data: bootstrap } = useQuery(bootstrapQueryOptions(search.tenant));
  const isAdmin = isTenantAdmin(bootstrap);
  const canReadTemplateAccess = Boolean(bootstrap?.permissions.includes("*"));
  const currentUserId = bootstrap?.user.id ?? "";

  const query = useInfiniteQuery({
    queryKey: ["users", tenantId, search.q],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/users", { params: { query: { q: search.q, cursor: pageParam, limit: 50 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
  const units = useInfiniteQuery({
    queryKey: ["units", tenantId, "memberships"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => unwrap(api.GET("/units", { params: { query: { cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["users"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };
  const inviteUser = useMutation({
    mutationFn: (submission: InviteSubmission) =>
      unwrap(
        api.POST("/users", {
          body: {
            email: submission.email,
            name: submission.name,
            memberships: submission.memberships,
          },
        }),
      ),
    onSuccess: (result, submission) => {
      const outcome = decideInviteOutcome(result, {
        email: submission.email,
        name: submission.name,
        resend: false,
      });
      if (tenantId && result.user) {
        const invitedId = result.user.id;
        setRecentByTenant((prev) => ({
          ...prev,
          [tenantId]: upsertRecentUser(prev[tenantId] ?? [], result, submission.memberships, tenantId),
        }));
        setHighlightedByTenant((prev) => ({ ...prev, [tenantId]: invitedId }));
      }
      setGridResetKey((current) => current + 1);
      if (
        search.q &&
        !matchesUserSearch(
          { name: result.user?.name ?? submission.name, email: result.email || submission.email },
          search.q,
        )
      ) {
        setTerm("");
        void navigate({ to: "/cadastros/usuarios", search: (previous) => ({ ...previous, q: undefined }) });
      }
      setDialog(undefined);
      refresh();
      if (outcome.kind === "dialog") {
        setInviteLinkDialog(outcome);
      } else {
        notify.success(outcome.message);
      }
    },
    onError: (error) => notify.errorText(friendlyError(error, { fallback: "Não foi possível enviar o convite.", keepDetail: true })),
  });
  const resendInvite = useMutation({
    mutationFn: (submission: ResendSubmission) => {
      const trimmedName = submission.user.user.name.trim();
      return unwrap(
        api.POST("/users", {
          body: {
            email: submission.user.user.email.trim(),
            ...(trimmedName ? { name: trimmedName } : {}),
            memberships: submission.memberships,
          },
        }),
      );
    },
    onSuccess: (result, submission) => {
      const outcome = decideInviteOutcome(result, {
        email: submission.user.user.email,
        name: submission.user.user.name,
        resend: true,
      });
      if (tenantId && result.user) {
        setRecentByTenant((prev) => ({
          ...prev,
          [tenantId]: upsertRecentUser(prev[tenantId] ?? [], result, submission.memberships, tenantId),
        }));
      }
      refresh();
      if (outcome.kind === "dialog") {
        setInviteLinkDialog(outcome);
      } else {
        notify.success(outcome.message);
      }
    },
    onError: (error) =>
      notify.errorText(
        friendlyError(error, { fallback: "Não foi possível gerar um novo link do convite.", keepDetail: true }),
      ),
  });
  const saveMemberships = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error("Selecione um usuário.");
      const allowReveal = effectiveCanRevealConfidential(memberships, canRevealConfidential);
      const body = {
        memberships: memberships.map(({ role, scope_type, scope_id }) => ({ role, scope_type, scope_id })),
        can_reveal_confidential: allowReveal,
      } as Schema["SetMembershipsRequest"] & { can_reveal_confidential?: boolean };
      return unwrap(api.PUT("/users/{id}/memberships", { params: { path: { id: selected.user.id } }, body })) as Promise<UserWithMemberships>;
    },
    onSuccess: (updated) => {
      if (tenantId) {
        setRecentByTenant((prev) => ({
          ...prev,
          [tenantId]: (prev[tenantId] ?? []).map((item) => (item.user.id === updated.user.id ? updated : item)),
        }));
      }
      notify.success(`Acessos de ${selected?.user.name ?? "usuário"} atualizados. O usuário pode precisar entrar de novo.`);
      setDialog(undefined);
      refresh();
    },
    onError: (error) => notify.errorText(friendlyError(error, { fallback: "Não foi possível salvar os acessos.", keepDetail: true })),
  });
  const saveDriver = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("Selecione um usuário.");
      const body: Schema["DriverProfileInput"] = {
        cnh_number: driver.cnh_number.trim() || undefined,
        cnh_category: driver.cnh_category.trim().toUpperCase() || undefined,
        cnh_expiry: driver.cnh_expiry || undefined,
        document_base64: driver.document ? await fileAsBase64(driver.document) : undefined,
      };
      return unwrapEmpty(api.PUT("/users/{id}/driver-profile", { params: { path: { id: selected.user.id } }, body, parseAs: "text" }));
    },
    onSuccess: () => { notify.success(selected ? `Dados do motorista ${selected.user.name} salvos.` : "Dados do motorista salvos."); setDialog(undefined); },
    onError: (error) => notify.errorText(friendlyError(error, { fallback: "Não foi possível salvar os dados do motorista.", keepDetail: true })),
  });
  const suspend = useMutation({
    mutationFn: (user: UserWithMemberships) => unwrapEmpty(api.POST("/users/{id}/suspend", { params: { path: { id: user.user.id } }, parseAs: "text" })),
    onSuccess: (_, user) => {
      if (tenantId) {
        setRecentByTenant((prev) => ({
          ...prev,
          [tenantId]: (prev[tenantId] ?? []).filter((item) => item.user.id !== user.user.id),
        }));
      }
      notify.success(`${user.user.name} suspenso. Essa pessoa não consegue mais entrar.`);
      setSuspendTarget(undefined);
      refresh();
    },
    onError: (error) => { setSuspendTarget(undefined); notify.error(error, "Não foi possível suspender o usuário."); },
  });  const anonymize = useMutation({
    mutationFn: (target: UserWithMemberships) =>
      lgpdAnonymizeApi.anonymizeUser(target.user.id, target.user.name),
    onSuccess: (result, target) => {
      if (tenantId) {
        setRecentByTenant((prev) => ({
          ...prev,
          [tenantId]: (prev[tenantId] ?? []).filter((item) => item.user.id !== target.user.id),
        }));
      }
      notify.success(`Usuário anonimizado como ${result.anonymized_name}.`);
      setAnonymizeTarget(undefined);
      refresh();
    },
    onError: (error) => {
      notify.error(error, "Não foi possível anonimizar o usuário.");
    },
  });

  const fetchedUsers = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const fetchedUserIds = useMemo(() => new Set(fetchedUsers.map((u) => u.user.id)), [fetchedUsers]);
  const users = useMemo(() => {
    const recentInvites = recentByTenant[tenantId] ?? [];
    const highlightedUserId = highlightedByTenant[tenantId];
    return mergeAndOrderUsers(fetchedUsers, recentInvites, { searchQuery: search.q, highlightedUserId });
  }, [fetchedUsers, recentByTenant, highlightedByTenant, tenantId, search.q]);
  const availableUnits = units.data?.pages.flatMap((page) => page.items) ?? [];

  const templateAccessQueries = useQueries({
    queries: users.map((u) => ({
      queryKey: templateAccessKey(tenantId, u.user.id),
      queryFn: () => unwrap(api.GET("/users/{id}/template-access", { params: { path: { id: u.user.id } } })),
      // convite pendente ainda não tem conta na empresa: o servidor responde 404 e o console acusa erro
      enabled: Boolean(tenantId) && !u.user.invite_pending && fetchedUserIds.has(u.user.id) && (canReadTemplateAccess || u.user.id === currentUserId),
      staleTime: 60_000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const accessByUserId = new Map<string, Schema["UserTemplateAccess"]>();
  users.forEach((u, index) => {
    const accessData = templateAccessQueries[index]?.data;
    if (accessData) accessByUserId.set(u.user.id, accessData);
  });

  const openInvite = () => {
    setSelected(undefined);
    setInvite({ email: "", name: "" });
    setMemberships([defaultMembership(tenantId)]);
    setDialog("invite");
  };
  const openMemberships = (user: UserWithMemberships) => {
    setSelected(user);
    setMemberships(user.memberships.map((membership) => ({ key: membershipKey(), role: membership.role, scope_type: membership.scope_type, scope_id: membership.scope_id })));
    setCanRevealConfidential(Boolean(user.can_reveal_confidential));
    setDialog("memberships");
  };
  const openDriver = (user: UserWithMemberships) => {
    setSelected(user);
    setDriver({ cnh_number: "", cnh_category: "", cnh_expiry: "" });
    setDialog("driver");
  };
  const submitInvite = (event: FormEvent) => {
    event.preventDefault();
    const validationMessage = validateInviteForm({ name: invite.name, email: invite.email, memberships });
    if (validationMessage) {
      notify.errorText(validationMessage);
      return;
    }
    if (!tryAcquireLock(inviteLockRef)) return;
    inviteUser.mutate(
      {
        email: invite.email.trim(),
        name: invite.name.trim(),
        memberships: memberships.map(({ role, scope_type, scope_id }) => ({ role, scope_type, scope_id })),
      },
      {
        onSettled: () => {
          releaseLock(inviteLockRef);
        },
      },
    );
  };
  const triggerResendInvite = (target: UserWithMemberships) => {
    const resendMemberships = buildResendMemberships(target.memberships, tenantId);
    if (resendMemberships.length === 0) {
      notify.errorText("Defina primeiro um perfil em Acessos para gerar um novo link do convite.");
      return;
    }
    if (!tryAcquireLock(resendLockRef)) return;
    resendInvite.mutate(
      { user: target, memberships: resendMemberships },
      {
        onSettled: () => {
          releaseLock(resendLockRef);
        },
      },
    );
  };
  const submitMemberships = (event: FormEvent) => {
    event.preventDefault();
    const validationMessage = validateMembershipsList(memberships);
    if (validationMessage) {
      notify.errorText(validationMessage);
      return;
    }
    saveMemberships.mutate();
  };
  const validMemberships = memberships.length > 0 && memberships.every((membership) => Boolean(membership.scope_id));

  const renderResendInviteButton = (item: UserWithMemberships, compactIconMargin: boolean) => {
    if (!isUserInvitePending(item.user)) return null;
    const resendMemberships = buildResendMemberships(item.memberships, tenantId);
    const isResendingThis = resendInvite.isPending && resendInvite.variables?.user.user.id === item.user.id;
    const disabledReason = isResendingThis
      ? "Gerando novo link do convite…"
      : resendInvite.isPending
        ? "Aguarde o envio do convite em andamento."
        : resendMemberships.length === 0
          ? "Defina primeiro um perfil em Acessos para gerar um novo link do convite."
          : undefined;
    return (
      <Button
        size="sm"
        variant="outline"
        className={compactIconMargin ? "h-auto min-h-8 whitespace-normal text-left" : undefined}
        disabled={disabledReason !== undefined}
        title={disabledReason}
        onClick={() => triggerResendInvite(item)}
      >
        <Link2 className={compactIconMargin ? "size-3.5 mr-1" : undefined} aria-hidden="true" />
        {isResendingThis ? "Gerando…" : "Gerar novo link do convite"}
      </Button>
    );
  };

  const columns: EnterpriseExcelGridColumn<UserWithMemberships>[] = [
    { key: "name", label: "Nome", getValue: u => u.user.name },
    { key: "email", label: "E-mail", getValue: u => u.user.email || "--" },
    { key: "status", label: "Situação", getValue: u => userStatusLabel(u.user.status, u.user.invite_pending), renderCell: u => <Badge variant={userStatusBadgeVariant(u.user)}>{userStatusLabel(u.user.status, u.user.invite_pending)}</Badge> },
    { key: "roles", label: "Perfil", getValue: u => userRolesLabel(u.memberships), renderCell: u => <div className="flex flex-wrap items-center gap-1.5"><span>{userRolesLabel(u.memberships)}</span>{u.can_reveal_confidential ? <Badge variant="secondary">Vê dados protegidos</Badge> : null}</div> },
    { key: "forms", label: "Formulários do app", getValue: u => userTemplateAccessLabel(u.memberships, accessByUserId.get(u.user.id)), renderCell: u => <TemplateAccessSummary userId={u.user.id} memberships={u.memberships} /> },
    { key: "actions", label: "Ações", exportable: false, getValue: () => "", renderCell: u => <div className="flex flex-wrap gap-1">{renderResendInviteButton(u, true)}<Button size="sm" variant="outline" disabled={pendingInviteActionBlock(u.user) !== undefined} title={pendingInviteActionBlock(u.user)} onClick={() => openMemberships(u)}><KeyRound className="size-3.5 mr-1" aria-hidden="true" />Acessos</Button><Button size="sm" variant="outline" disabled={pendingInviteActionBlock(u.user) !== undefined} title={pendingInviteActionBlock(u.user)} onClick={() => openDriver(u)}><Pencil className="size-3.5 mr-1" aria-hidden="true" />Dados do motorista</Button><Button size="sm" variant="outline" disabled={pendingInviteActionBlock(u.user) !== undefined} title={pendingInviteActionBlock(u.user)} onClick={() => setAccessUser(u)}><ClipboardList className="size-3.5 mr-1" aria-hidden="true" />Formulários do app</Button><Button size="sm" variant="ghost" disabled={suspend.isPending || u.user.status === "suspended" || pendingInviteActionBlock(u.user) !== undefined} title={pendingInviteActionBlock(u.user)} onClick={() => setSuspendTarget(u)}><UserRoundX className="size-3.5 mr-1" aria-hidden="true" />Suspender</Button>{isAdmin ? <Button size="sm" variant="ghost" disabled={anonymize.isPending || !canAnonymizeUser(u.user, isAdmin)} onClick={() => setAnonymizeTarget(u)}><UserRoundX className="size-3.5 mr-1" aria-hidden="true" />Anonimizar</Button> : null}</div> }
  ];

  return <div>
    <PageHeader title="Usuários" description="Convide pessoas e defina o perfil, onde vale o acesso e os dados de motorista." actions={<Button onClick={openInvite}><MailPlus aria-hidden="true" />Convidar usuário</Button>} />
    <div className="mb-4 flex flex-wrap items-center gap-2 justify-between">
      <form className="flex max-w-lg gap-2" onSubmit={(event) => { event.preventDefault(); void navigate({ to: "/cadastros/usuarios", search: (previous) => ({ ...previous, q: term.trim() || undefined }) }); }}><div className="relative flex-1"><Label htmlFor="user-search" className="sr-only">Buscar usuários</Label><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" aria-hidden="true" /><Input id="user-search" className="bg-card pl-9" value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Nome ou e-mail" /></div><Button type="submit" variant="outline">Buscar</Button></form>
      <div className="flex gap-1 bg-muted/30 p-1 rounded-md border">
        <Button type="button" size="sm" variant={viewMode === "grid" ? "default" : "ghost"} className="h-7 text-xs px-2" onClick={() => setViewMode("grid")}><Table2 className="size-3.5 mr-1" aria-hidden="true" /> {VIEW_MODE_LABELS.table}</Button>
        <Button type="button" size="sm" variant={viewMode === "cards" ? "default" : "ghost"} className="h-7 text-xs px-2" onClick={() => setViewMode("cards")}><LayoutGrid className="size-3.5 mr-1" aria-hidden="true" /> {VIEW_MODE_LABELS.cards}</Button>
      </div>
    </div>
    {query.isPending ? <div className="space-y-3" aria-label="Carregando usuários">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-32 w-full" />)}</div> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : users.length === 0 ? <EmptyState icon={UsersRound} title={search.q ? "Nenhum usuário encontrado" : "Nenhum usuário na empresa"} description={search.q ? "Revise o nome ou e-mail informado na busca." : "Envie um convite para começar a organizar os acessos."} action={search.q ? <Button variant="outline" onClick={() => { setTerm(""); void navigate({ to: "/cadastros/usuarios", search: (previous) => ({ ...previous, q: undefined }) }); }}>Limpar busca</Button> : <Button onClick={openInvite}><MailPlus aria-hidden="true" />Convidar usuário</Button>} /> : <>
      {viewMode === "grid" ? (
         <EnterpriseExcelGrid
          key={`${tenantId}:${gridResetKey}`}
          title="Usuários"
          moduleName="Usuários"
          rows={users}
          columns={columns}
          getRowId={u => u.user.id}
          hasMore={query.hasNextPage}
          loadingMore={query.isFetchingNextPage}
          onLoadMore={() => query.fetchNextPage()}
         />
      ) : (
        <div className="space-y-3">{users.map((item) => <Card key={item.user.id}><CardContent className="pt-6"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{item.user.name}</h2><Badge variant={userStatusBadgeVariant(item.user)}>{userStatusLabel(item.user.status, item.user.invite_pending)}</Badge>{item.can_reveal_confidential ? <Badge variant="secondary">Vê dados protegidos</Badge> : null}</div><p className="mt-1 text-sm text-muted-foreground">{item.user.email || "--"}</p><p className="mt-1 text-xs text-muted-foreground">Último acesso: {formatDateTime(item.user.last_login_at)}</p></div><div className="flex flex-wrap gap-2">{renderResendInviteButton(item, false)}<Button size="sm" variant="outline" disabled={pendingInviteActionBlock(item.user) !== undefined} title={pendingInviteActionBlock(item.user)} onClick={() => openMemberships(item)}><KeyRound aria-hidden="true" />Acessos</Button><Button size="sm" variant="outline" disabled={pendingInviteActionBlock(item.user) !== undefined} title={pendingInviteActionBlock(item.user)} onClick={() => openDriver(item)}><Pencil aria-hidden="true" />Dados do motorista</Button><Button size="sm" variant="outline" disabled={pendingInviteActionBlock(item.user) !== undefined} title={pendingInviteActionBlock(item.user)} onClick={() => setAccessUser(item)}><ClipboardList aria-hidden="true" />Formulários do app<span className="ml-1 text-muted-foreground">(<TemplateAccessSummary userId={item.user.id} memberships={item.memberships} />)</span></Button><Button size="sm" variant="ghost" disabled={suspend.isPending || item.user.status === "suspended" || pendingInviteActionBlock(item.user) !== undefined} title={pendingInviteActionBlock(item.user)} onClick={() => setSuspendTarget(item)}><UserRoundX className="size-3.5 mr-1" aria-hidden="true" />Suspender</Button>{isAdmin ? <Button size="sm" variant="ghost" disabled={anonymize.isPending || !canAnonymizeUser(item.user, isAdmin)} onClick={() => setAnonymizeTarget(item)}><UserRoundX className="size-3.5 mr-1" aria-hidden="true" />Anonimizar</Button> : null}</div></div><div className="mt-4 flex flex-wrap gap-2">{item.memberships.map((membership) => <Badge key={membership.id} variant="outline">{roleLabels[membership.role]} · {membership.scope_type === "tenant" ? "Toda a empresa" : membership.scope_type === "partner" ? "Toda a plataforma" : availableUnits.find((unit) => unit.id === membership.scope_id)?.name ?? "Filial específica"}</Badge>)}</div></CardContent></Card>)}</div>
      )}
      {viewMode === "cards" && query.hasNextPage ? <div className="mt-4 text-center"><Button variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{query.isFetchingNextPage ? "Carregando…" : "Carregar mais usuários"}</Button></div> : null}
    </>}
    <ConfirmDialog open={suspendTarget !== undefined} onOpenChange={(next) => { if (!next) setSuspendTarget(undefined); }} title={`Suspender ${suspendTarget?.user.name ?? "usuário"}?`} description="Essa pessoa não poderá entrar até ser reativada." confirmLabel="Suspender" pending={suspend.isPending} onConfirm={() => { if (suspendTarget) suspend.mutate(suspendTarget); }} />
    <ConfirmDialog open={anonymizeTarget !== undefined} onOpenChange={(next) => { if (!next) setAnonymizeTarget(undefined); }} variant="typed" confirmWord={anonymizeTarget?.user.name ?? ""} title={`Anonimizar ${anonymizeTarget?.user.name ?? "usuário"}?`} description={USER_ANONYMIZE_DESCRIPTION} confirmLabel="Anonimizar" pending={anonymize.isPending} onConfirm={() => { if (anonymizeTarget) anonymize.mutate(anonymizeTarget); }} />
    <TemplateAccessDialog user={accessUser ? { id: accessUser.user.id, name: accessUser.user.name } : undefined} onClose={() => setAccessUser(undefined)} />
    <InviteLinkDialog dialog={inviteLinkDialog} onClose={() => setInviteLinkDialog(undefined)} />
    <Dialog open={dialog === "invite"} onOpenChange={(open) => { if (!open) setDialog(undefined); }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Convidar usuário</DialogTitle><DialogDescription>Se o e-mail já existir, só os novos acessos são adicionados. Caso contrário, a pessoa recebe um convite por e-mail.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={submitInvite}><div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="invite-name">Nome</Label><Input id="invite-name" className="mt-2" required value={invite.name} onChange={(event) => setInvite((current) => ({ ...current, name: event.target.value }))} /></div><div><Label htmlFor="invite-email">E-mail</Label><Input id="invite-email" className="mt-2" type="email" required value={invite.email} onChange={(event) => setInvite((current) => ({ ...current, email: event.target.value }))} /></div></div><MembershipFields value={memberships} onChange={setMemberships} tenantId={tenantId} units={availableUnits} /><DialogFooter><Button type="button" variant="outline" onClick={() => setDialog(undefined)}>Cancelar</Button><Button type="submit" disabled={inviteUser.isPending || !validMemberships} title={!validMemberships ? "Adicione pelo menos um perfil e selecione a filial quando aplicável." : inviteUser.isPending ? "Enviando convite…" : undefined}>{inviteUser.isPending ? "Enviando…" : "Enviar convite"}</Button></DialogFooter></form></DialogContent></Dialog>
    <Dialog open={dialog === "memberships"} onOpenChange={(open) => { if (!open) setDialog(undefined); }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Perfil e onde vale</DialogTitle><DialogDescription>Atualize os acessos de {selected?.user.name}. A alteração substitui todos os acessos atuais desta pessoa na empresa.</DialogDescription></DialogHeader><form onSubmit={submitMemberships}><MembershipFields value={memberships} onChange={setMemberships} tenantId={tenantId} units={availableUnits} />{(() => { const adminRole = isAdminRole(memberships); const eligible = canGrantRevealConfidential(memberships); const checked = adminRole || (eligible && canRevealConfidential); return <div className="mt-4 rounded-lg border bg-card p-3"><label className={`flex items-start gap-2.5 text-sm ${eligible ? "cursor-pointer" : "cursor-not-allowed opacity-75"}`}><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={checked} disabled={!eligible} onChange={(event) => setCanRevealConfidential(event.target.checked)} /><div><span className="font-medium">Ver dados protegidos</span><p className="mt-0.5 text-xs text-muted-foreground">{adminRole ? "O perfil Administrador sempre pode revelar dados e arquivos protegidos nos checklists." : eligible ? "Permite revelar respostas e arquivos protegidos nos checklists desta empresa, informando o motivo. Cada acesso fica registrado no histórico." : "Disponível apenas para os perfis Gestor e Somente leitura."}</p></div></label></div>; })()}<DialogFooter className="mt-5"><Button type="button" variant="outline" onClick={() => setDialog(undefined)}>Cancelar</Button><Button type="submit" disabled={saveMemberships.isPending || !validMemberships}>{saveMemberships.isPending ? "Salvando…" : "Salvar acessos"}</Button></DialogFooter></form></DialogContent></Dialog>
    <Dialog open={dialog === "driver"} onOpenChange={(open) => { if (!open) setDialog(undefined); }}><DialogContent><DialogHeader><DialogTitle>Dados do motorista</DialogTitle><DialogDescription>Informe os dados de {selected?.user.name}. Por segurança, valores já gravados não são exibidos; novos dados substituem o perfil anterior.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); saveDriver.mutate(); }}><div><Label htmlFor="driver-license">Número da CNH</Label><Input id="driver-license" className="mt-2 font-mono" value={driver.cnh_number} onChange={(event) => setDriver((current) => ({ ...current, cnh_number: event.target.value }))} /></div><div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="license-category">Categoria</Label><Input id="license-category" className="mt-2 uppercase" maxLength={3} value={driver.cnh_category} onChange={(event) => setDriver((current) => ({ ...current, cnh_category: event.target.value.toUpperCase() }))} placeholder="Ex.: AE" /></div><div><Label htmlFor="license-expiry">Validade</Label><Input id="license-expiry" className="mt-2" type="date" value={driver.cnh_expiry} onChange={(event) => setDriver((current) => ({ ...current, cnh_expiry: event.target.value }))} /></div></div><div><Label htmlFor="driver-document">Documento</Label><Input id="driver-document" className="mt-2" type="file" accept="image/*,application/pdf" onChange={(event) => setDriver((current) => ({ ...current, document: event.target.files?.[0] }))} /><p className="mt-1 text-xs text-muted-foreground">O documento é convertido para base64 e protegido pela API antes do armazenamento.</p></div><DialogFooter><Button type="button" variant="outline" onClick={() => setDialog(undefined)}>Cancelar</Button><Button type="submit" disabled={saveDriver.isPending}>{saveDriver.isPending ? "Salvando…" : "Salvar perfil"}</Button></DialogFooter></form></DialogContent></Dialog>
  </div>;
}
