import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, Plus, RefreshCw } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { acquisitionApi, type AcqDetail, type AcqInvite, type AcqSupplier } from "../../../lib/ops/acquisition-api";
import { useBusinessContext } from "../../shared/api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { plural } from "../../shared/labels";
import { notify } from "../../shared/notify";
import { formatDate } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { parseDecimal, receivedQuotesFromDetail, resolveInviteLinkDisplay, supplierQuoteLink, validatePartQuantity } from "./acquisition-logic";
import { useAcqAction, useInvites, usePaymentTerms } from "./use-acquisition";

const NONE = "none";

function ItemsCard({ detail, editable }: { detail: AcqDetail; editable: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", sku: "", quantity: "1", price: "" });
  const [qtyAttempted, setQtyAttempted] = useState(false);
  const qtyCheck = validatePartQuantity(form.quantity);
  const showQtyError = !qtyCheck.ok && (form.quantity.trim() !== "" || qtyAttempted);
  const add = useAcqAction(detail.id, (value: typeof form & { quantityNumber: number }) => acquisitionApi.addItem(detail.id, { name: value.name.trim(), sku: value.sku.trim(), quantity: value.quantityNumber, reference_price: parseDecimal(value.price) }),
    { success: "Peça incluída na cotação.", error: "Não foi possível incluir a peça." }, () => { setOpen(false); setForm({ name: "", sku: "", quantity: "1", price: "" }); setQtyAttempted(false); });
  const addButton = <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus aria-hidden="true" />Adicionar peça</Button>;
  return <Card>
    <CardHeader><div className="flex flex-wrap items-start justify-between gap-2"><div><CardTitle>Peças da cotação</CardTitle><CardDescription>As peças que os distribuidores vão cotar.</CardDescription></div>{editable ? addButton : null}</div></CardHeader>
    <CardContent>
      {detail.items.length === 0 ? <EmptyState title="Nenhuma peça na cotação" description="Inclua as peças para poder enviar para cotação." /> : <Table>
        <TableHeader><TableRow><TableHead>Peça</TableHead><TableHead>Código</TableHead><TableHead>Qtd</TableHead><TableHead>Preço de referência</TableHead></TableRow></TableHeader>
        <TableBody>{detail.items.map((item) => <TableRow key={item.id}><TableCell>{item.name}</TableCell><TableCell className="font-mono">{item.sku || "—"}</TableCell><TableCell>{item.quantity}</TableCell><TableCell>{item.reference_price > 0 ? formatCurrency(item.reference_price) : "—"}</TableCell></TableRow>)}</TableBody>
      </Table>}
    </CardContent>
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setQtyAttempted(false); }}><DialogContent>
      <DialogHeader><DialogTitle>Adicionar peça</DialogTitle><DialogDescription>Inclua uma peça em {detail.code}.</DialogDescription></DialogHeader>
      <div className="space-y-4">
        <div><Label htmlFor="acq-item-name">Nome da peça</Label><Input id="acq-item-name" className="mt-2" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
        <div><Label htmlFor="acq-item-sku">Código (opcional)</Label><Input id="acq-item-sku" className="mt-2 font-mono" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label htmlFor="acq-item-qty">Qtd</Label><Input id="acq-item-qty" inputMode="numeric" className="mt-2 font-mono" aria-invalid={showQtyError || undefined} aria-describedby={showQtyError ? "acq-item-qty-error" : undefined} value={form.quantity} onChange={(event) => { setForm({ ...form, quantity: event.target.value }); if (qtyAttempted) setQtyAttempted(false); }} />
            {showQtyError ? <p id="acq-item-qty-error" role="alert" className="mt-1 text-xs text-destructive">{qtyCheck.error}</p> : null}</div>
          <div><Label htmlFor="acq-item-price">Preço de referência (opcional)</Label><Input id="acq-item-price" inputMode="decimal" className="mt-2 font-mono" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></div>
        </div>
      </div>
      <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button><Button disabled={form.name.trim() === "" || add.isPending} onClick={() => { if (!qtyCheck.ok) { setQtyAttempted(true); return; } add.mutate({ ...form, quantityNumber: qtyCheck.quantity }); }}>{add.isPending ? "Incluindo…" : "Incluir peça"}</Button></DialogFooter>
    </DialogContent></Dialog>
  </Card>;
}

/** Um convite: situação do link (ativo, vencido, cancelado), validade e as ações possíveis. */
function InviteRow({ invite, sessionToken, editable, onCopy, onReissue, onRevoke }: {
  invite: AcqInvite; sessionToken: string; editable: boolean; onCopy(token: string): void; onReissue(): void; onRevoke(): void;
}) {
  const { tenantId } = useBusinessContext();
  const linkQuery = useQuery({
    queryKey: ["acq-invite-link", tenantId, invite.id],
    queryFn: () => acquisitionApi.inviteLink(invite.id),
    enabled: !invite.revoked,
  });
  const display = resolveInviteLinkDisplay({
    revoked: invite.revoked, sessionToken, link: linkQuery.data, linkLoading: linkQuery.isPending && !invite.revoked,
    linkError: linkQuery.isError, canOperate: editable, origin: window.location.origin, now: new Date(),
  });
  const validity = "expiresAt" in display && display.expiresAt ? formatDate(display.expiresAt) : "";
  const reissueButton = <Button size="sm" variant="outline" onClick={onReissue}><RefreshCw aria-hidden="true" />Gerar novo link</Button>;
  return <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
    <div className="min-w-0">
      <strong className="text-sm">{invite.supplier_name}</strong>
      {display.mode === "revoked" ? <Badge className="ml-2" variant="outline">Cancelado</Badge> : null}
      {display.mode === "expired" ? <Badge className="ml-2" variant="destructive">Vencido</Badge> : null}
      {display.mode === "full_link" ? <code className="mt-1 block break-all font-mono text-xs text-muted-foreground">{display.url}</code> : null}
      {display.mode === "status" ? <p className="mt-1 text-xs text-muted-foreground">O link inteiro só aparece na hora em que é gerado. Para enviar de novo a este distribuidor, gere outro link.</p> : null}
      {display.mode === "expired" ? <p className="mt-1 text-xs text-muted-foreground">O link venceu{validity ? ` em ${validity}` : ""} e não abre mais. Gere outro link para o distribuidor poder enviar a proposta.</p> : null}
      {display.mode === "loading" ? <p role="status" className="mt-1 text-xs text-muted-foreground">Consultando o link…</p> : null}
      {display.mode === "error" ? <p role="alert" className="mt-1 text-xs text-destructive">Não foi possível consultar a validade do link. <Button size="xs" variant="outline" onClick={() => void linkQuery.refetch()}>Tentar novamente</Button></p> : null}
      {(display.mode === "full_link" || display.mode === "status") && validity ? <p className="mt-1 text-xs text-muted-foreground">Vale até {validity} (30 dias).{"last4" in display && display.last4 ? ` Final do código: ${display.last4}.` : ""}</p> : null}
    </div>
    {display.mode === "revoked" ? null : <div className="flex flex-wrap gap-2">
      {display.mode === "full_link" ? <>
        <Button size="sm" variant="outline" onClick={() => onCopy(sessionToken)}><Copy aria-hidden="true" />Copiar link</Button>
        <Button size="sm" variant="outline" asChild><a href={display.url} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Abrir</a></Button>
      </> : null}
      {(display.mode === "status" || display.mode === "expired" || display.mode === "error") && display.canReissue ? reissueButton : null}
      {editable ? <Button size="sm" variant="ghost" onClick={onRevoke}>Cancelar convite</Button> : null}
    </div>}
  </li>;
}

function InvitesCard({ detail, editable }: { detail: AcqDetail; editable: boolean }) {
  const queryClient = useQueryClient();
  const invites = useInvites(detail.id, true);
  const [name, setName] = useState("");
  const [revoking, setRevoking] = useState<{ id: string; supplier: string } | null>(null);
  const [reissuing, setReissuing] = useState<{ id: string; supplier: string } | null>(null);
  // O servidor guarda só o resumo do código do link: o link inteiro vem uma única vez, na resposta de
  // quem cria o convite ou gera outro link. A lista de convites nunca o traz, então ele fica guardado aqui.
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const remember = (id: string, token: string) => { if (token) setTokens((previous) => ({ ...previous, [id]: token })); };
  const create = useAcqAction(detail.id, async (supplier: string) => { const invite = await acquisitionApi.createInvite(detail.id, supplier); remember(invite.id, invite.token); return invite; }, { success: "Convite criado. Copie o link agora: ele só aparece inteiro enquanto esta tela estiver aberta.", error: "Não foi possível criar o convite." }, () => { setName(""); void invites.refetch(); void queryClient.invalidateQueries({ queryKey: ["acq-invite-link"] }); });
  const reissue = useAcqAction(detail.id, async (value: { id: string; supplier: string }) => { const issued = await acquisitionApi.reissueInviteLink(value.id); remember(value.id, issued.token); return issued; }, { success: "Link novo gerado. O anterior deixou de abrir.", error: "Não foi possível gerar outro link." }, () => { setReissuing(null); void invites.refetch(); void queryClient.invalidateQueries({ queryKey: ["acq-invite-link"] }); });
  const revoke = useAcqAction(detail.id, (value: { id: string; supplier: string }) => acquisitionApi.revokeInvite(value.id), { success: "Convite cancelado. Aquele link deixou de abrir.", error: "Não foi possível cancelar o convite." }, () => { setRevoking(null); void invites.refetch(); });
  const copy = (token: string) => {
    const link = supplierQuoteLink(window.location.origin, token);
    navigator.clipboard.writeText(link).then(() => notify.success("Link copiado."), () => notify.errorText("Não foi possível copiar. Selecione o link e copie à mão."));
  };
  return <Card>
    <CardHeader><CardTitle>Convites de cotação</CardTitle><CardDescription>Cada distribuidor recebe um link próprio para enviar a proposta. Se cancelar o convite, aquele link deixa de abrir.</CardDescription></CardHeader>
    <CardContent>
      {editable ? <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); if (name.trim() !== "") create.mutate(name.trim()); }}>
        <Input aria-label="Nome do distribuidor" placeholder="Nome do distribuidor a convidar" value={name} onChange={(event) => setName(event.target.value)} />
        <Button type="submit" disabled={name.trim() === "" || create.isPending}><Plus aria-hidden="true" />{create.isPending ? "Gerando…" : "Gerar convite"}</Button>
      </form> : null}
      {invites.isPending ? <p role="status" className="mt-4 text-sm text-muted-foreground">Carregando convites…</p> : invites.error ? <p role="alert" className="mt-4 text-sm text-destructive">Não foi possível carregar os convites. <Button size="xs" variant="outline" onClick={() => void invites.refetch()}>Tentar novamente</Button></p>
        : (invites.data?.items ?? []).length === 0 ? <p className="mt-4 text-sm text-muted-foreground">Nenhum distribuidor convidado ainda.</p>
        : <ul className="mt-4 space-y-2">{(invites.data?.items ?? []).map((invite) => {
          return <InviteRow key={invite.id} invite={invite} sessionToken={tokens[invite.id] || invite.token} editable={editable} onCopy={copy}
            onReissue={() => setReissuing({ id: invite.id, supplier: invite.supplier_name })} onRevoke={() => setRevoking({ id: invite.id, supplier: invite.supplier_name })} />;
        })}</ul>}
    </CardContent>
    {revoking ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setRevoking(null); }} title={`Cancelar o convite de ${revoking.supplier}?`} description="O link enviado a esse distribuidor deixa de abrir. As propostas que ele já enviou continuam na comparação." confirmLabel="Cancelar convite" cancelLabel="Voltar" pending={revoke.isPending} onConfirm={() => revoke.mutate(revoking)} /> : null}
    {reissuing ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setReissuing(null); }} tone="default" title={`Gerar outro link para ${reissuing.supplier}?`} description="O link que esse distribuidor já recebeu deixa de abrir. Envie o novo a ele. As propostas que ele já enviou continuam na comparação." confirmLabel="Gerar novo link" cancelLabel="Voltar" pending={reissue.isPending} onConfirm={() => reissue.mutate(reissuing)} /> : null}
  </Card>;
}

function QuoteDialog({ detail, open, onOpenChange }: { detail: AcqDetail; open: boolean; onOpenChange(open: boolean): void }) {
  const blank = { itemId: "", supplier: "", price: "", days: "", brand: "", inStock: "yes" };
  const [form, setForm] = useState(blank);
  const send = useAcqAction(detail.id, (value: typeof blank) => acquisitionApi.submitQuote(detail.id, {
    item_id: value.itemId, supplier_name: value.supplier.trim(), unit_price: parseDecimal(value.price), lead_days: Math.max(0, Math.trunc(parseDecimal(value.days))), brand_offered: value.brand.trim(), in_stock: value.inStock === "yes",
  }), { success: "Cotação salva.", error: "Não foi possível salvar a cotação." }, () => { setForm(blank); onOpenChange(false); });
  const valid = form.itemId !== "" && form.supplier.trim() !== "" && parseDecimal(form.price) > 0;
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent>
    <DialogHeader><DialogTitle>Digitar cotação de um fornecedor</DialogTitle><DialogDescription>Use quando o distribuidor passou o preço por telefone ou mensagem.</DialogDescription></DialogHeader>
    <div className="space-y-4">
      <div><Label htmlFor="acq-q-item">Peça</Label><Select value={form.itemId} onValueChange={(value) => setForm({ ...form, itemId: value })}><SelectTrigger id="acq-q-item" className="mt-2 w-full"><SelectValue placeholder="Escolha a peça" /></SelectTrigger><SelectContent>{detail.items.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
      <div><Label htmlFor="acq-q-supplier">Fornecedor</Label><Input id="acq-q-supplier" list="acq-q-suppliers" className="mt-2" value={form.supplier} onChange={(event) => setForm({ ...form, supplier: event.target.value })} /><datalist id="acq-q-suppliers">{detail.suppliers.map((supplier) => <option key={supplier.name} value={supplier.name} />)}</datalist></div>
      <div className="grid grid-cols-2 gap-3">
        <div><Label htmlFor="acq-q-price">Preço unitário (R$)</Label><Input id="acq-q-price" inputMode="decimal" className="mt-2 font-mono" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></div>
        <div><Label htmlFor="acq-q-days">Prazo de entrega (dias)</Label><Input id="acq-q-days" inputMode="numeric" className="mt-2 font-mono" value={form.days} onChange={(event) => setForm({ ...form, days: event.target.value })} /></div>
      </div>
      <div><Label htmlFor="acq-q-brand">Marca oferecida</Label><Input id="acq-q-brand" className="mt-2" value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} /></div>
      <div><Label htmlFor="acq-q-stock">Disponibilidade</Label><Select value={form.inStock} onValueChange={(value) => setForm({ ...form, inStock: value })}><SelectTrigger id="acq-q-stock" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Em estoque</SelectItem><SelectItem value="no">Sob encomenda</SelectItem></SelectContent></Select></div>
    </div>
    <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button><Button disabled={!valid || send.isPending} onClick={() => send.mutate(form)}>{send.isPending ? "Salvando…" : "Salvar cotação"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

function TermsRow({ detail, supplier, terms }: { detail: AcqDetail; supplier: AcqSupplier; terms: { id: string; code: string; description: string }[] }) {
  const [freight, setFreight] = useState(supplier.terms.freight > 0 ? String(supplier.terms.freight).replace(".", ",") : "");
  const [discount, setDiscount] = useState(supplier.terms.discount > 0 ? String(supplier.terms.discount).replace(".", ",") : "");
  const [code, setCode] = useState(supplier.terms.payment_term_code || NONE);
  const [days, setDays] = useState(supplier.terms.payment_days > 0 ? String(supplier.terms.payment_days) : "");
  const save = useAcqAction(detail.id, () => acquisitionApi.setTerms(detail.id, {
    supplier_name: supplier.name, freight: parseDecimal(freight), discount: parseDecimal(discount),
    payment_term_code: terms.length > 0 && code !== NONE ? code : "", payment_days: terms.length > 0 ? supplier.terms.payment_days : Math.max(0, Math.trunc(parseDecimal(days))),
  }), { success: `Condições de ${supplier.name} salvas.`, error: "Não foi possível salvar as condições." });
  const id = `acq-terms-${supplier.name.replace(/\W+/g, "-")}`;
  return <li className="rounded-lg border p-3">
    <strong className="text-sm">{supplier.name}</strong>
    <div className="mt-2 grid gap-3 sm:grid-cols-4">
      <div><Label htmlFor={`${id}-freight`}>Frete (R$)</Label><Input id={`${id}-freight`} inputMode="decimal" className="mt-2 font-mono" value={freight} onChange={(event) => setFreight(event.target.value)} /></div>
      <div><Label htmlFor={`${id}-discount`}>Desconto (R$)</Label><Input id={`${id}-discount`} inputMode="decimal" className="mt-2 font-mono" value={discount} onChange={(event) => setDiscount(event.target.value)} /></div>
      {terms.length > 0 ? <div><Label htmlFor={`${id}-term`}>Prazo de pagamento</Label><Select value={code} onValueChange={setCode}><SelectTrigger id={`${id}-term`} className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value={NONE}>Sem prazo definido</SelectItem>{terms.map((term) => <SelectItem key={term.id} value={term.code}>{term.description || term.code}</SelectItem>)}</SelectContent></Select></div>
        : <div><Label htmlFor={`${id}-days`}>Prazo de pagamento (dias)</Label><Input id={`${id}-days`} inputMode="numeric" className="mt-2 font-mono" value={days} onChange={(event) => setDays(event.target.value)} /></div>}
      <div className="flex items-end"><Button size="sm" variant="outline" disabled={save.isPending} onClick={() => save.mutate(undefined)}>{save.isPending ? "Salvando…" : "Salvar condições"}</Button></div>
    </div>
  </li>;
}

function TermsCard({ detail }: { detail: AcqDetail }) {
  const terms = usePaymentTerms(true);
  const suppliers = detail.suppliers.filter((supplier) => supplier.invited || supplier.quoted);
  if (suppliers.length === 0) return null;
  return <Card>
    <CardHeader><CardTitle>Condições por fornecedor</CardTitle><CardDescription>Frete, desconto e prazo de pagamento entram no total de cada fornecedor.</CardDescription></CardHeader>
    <CardContent>{terms.isPending ? <p role="status" className="text-sm text-muted-foreground">Carregando prazos de pagamento…</p> : <ul className="space-y-3">{suppliers.map((supplier) => <TermsRow key={`${supplier.name}-${supplier.terms.payment_term_code}-${supplier.terms.freight}-${supplier.terms.discount}`} detail={detail} supplier={supplier} terms={terms.data?.items ?? []} />)}</ul>}</CardContent>
  </Card>;
}

function SuppliersCard({ detail }: { detail: AcqDetail }) {
  const quoted = detail.suppliers.filter((supplier) => supplier.quoted).length;
  return <p className="text-sm text-muted-foreground" role="status">{detail.suppliers.length === 0 ? "Nenhum fornecedor convidado ainda." : `${quoted} de ${detail.suppliers.length} fornecedores já enviaram cotação.`}</p>;
}

function ReceivedQuotesCard({ detail }: { detail: AcqDetail }) {
  const received = receivedQuotesFromDetail(detail);
  if (detail.phase !== "2_quoting" && received.length === 0) return null;
  return <Card>
    <CardHeader>
      <CardTitle>Propostas recebidas</CardTitle>
      <CardDescription>Consulta das propostas já enviadas pelos fornecedores. A escolha do fornecedor vencedor é feita após enviar para aprovação.</CardDescription>
    </CardHeader>
    <CardContent>
      {received.length === 0 ? <p role="status" className="text-sm text-muted-foreground">Nenhuma proposta recebida ainda.</p> : <div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>Fornecedor</TableHead><TableHead>Peça</TableHead><TableHead>Preço unitário</TableHead><TableHead>Prazo</TableHead><TableHead>Marca</TableHead></TableRow></TableHeader>
        <TableBody>{received.map((entry) => <TableRow key={entry.key}>
          <TableCell className="font-medium">{entry.supplierName}</TableCell>
          <TableCell className="whitespace-normal">{entry.itemName}{entry.sku ? <span className="ml-2 font-mono text-xs text-muted-foreground">{entry.sku}</span> : null}<span className="ml-2 text-xs text-muted-foreground">Qtd {entry.quantity}</span></TableCell>
          <TableCell className="font-mono">{entry.unavailable ? <span className="font-sans text-muted-foreground">Indisponível</span> : <>{formatCurrency(entry.unitPrice)}<span className="block text-xs text-muted-foreground">Total: {formatCurrency(entry.lineTotal)}</span></>}</TableCell>
          <TableCell>{entry.unavailable ? "—" : `${plural(entry.leadDays, "dia")} · ${entry.inStock ? "Em estoque" : "Sob encomenda"}`}</TableCell>
          <TableCell>{entry.brand || "—"}</TableCell>
        </TableRow>)}</TableBody>
      </Table></div>}
    </CardContent>
  </Card>;
}

/** Fases 1 e 2: peças, convites, propostas já recebidas, cotação digitada e condições por fornecedor. */
export function PrepSection({ detail, editable }: { detail: AcqDetail; editable: boolean }) {
  const [quoteOpen, setQuoteOpen] = useState(false);
  return <div className="space-y-6">
    <ItemsCard detail={detail} editable={editable} />
    <InvitesCard detail={detail} editable={editable} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <SuppliersCard detail={detail} />
      {editable && detail.items.length > 0 ? <Button size="sm" variant="outline" onClick={() => setQuoteOpen(true)}><Plus aria-hidden="true" />Digitar cotação de fornecedor</Button> : null}
    </div>
    <ReceivedQuotesCard detail={detail} />
    {editable ? <TermsCard detail={detail} /> : null}
    {editable ? <QuoteDialog detail={detail} open={quoteOpen} onOpenChange={setQuoteOpen} /> : null}
  </div>;
}
