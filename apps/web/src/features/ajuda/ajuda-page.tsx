import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { LifeBuoy, Save } from "lucide-react";
import {
  Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { isCompanyAdmin } from "../../lib/access-projection";
import { unwrap, type Schema } from "../shared/api";
import { notify } from "../shared/notify";
import type { AppSearch } from "../shared/search";
import { PageHeader } from "../shared/states";
import { TOUR } from "../treinamento/tour-ids";
import {
  cleanSupportContact, SUPPORT_CONTACT_KEY, SUPPORT_CONTACT_MAX, supportContactFrom, WHERE_IS_IT,
} from "./ajuda-content";
import { TrainingSlot } from "./training-slot";

type SettingsWithSupport = Schema["TenantSettings"] & { [SUPPORT_CONTACT_KEY]?: string };

function SupportForm({ tenant, canEdit }: { tenant: Schema["Tenant"]; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const settings = (tenant.settings ?? { retention_days: 730, checklist_cadence_days: 1 }) as SettingsWithSupport;
  const current = supportContactFrom(settings);
  const [text, setText] = useState(current);
  const save = useMutation({
    mutationFn: () => {
      const next: SettingsWithSupport = { ...settings, [SUPPORT_CONTACT_KEY]: cleanSupportContact(text) };
      return unwrap(api.PATCH("/tenant", { body: { settings: next as Schema["TenantSettings"] } }));
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["tenant", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      notify.success("Contato de suporte salvo.");
    },
    onError: (error) => notify.error(error, "Não foi possível salvar o contato de suporte."),
  });
  const submit = (event: FormEvent) => { event.preventDefault(); save.mutate(); };
  if (!canEdit) {
    return current
      ? <p className="text-sm whitespace-pre-line">{current}</p>
      : <p className="text-sm text-muted-foreground">Sua empresa ainda não cadastrou o contato do suporte. Fale com o administrador do sistema.</p>;
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Label htmlFor="support-contact">Contato do suporte (aparece para todos da empresa)</Label>
      <textarea
        id="support-contact"
        rows={3}
        maxLength={SUPPORT_CONTACT_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Ex.: Suporte de TI: ti@suaempresa.com.br ou ramal 2020, de segunda a sexta, das 8h às 18h."
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
      />
      <Button type="submit" disabled={save.isPending || cleanSupportContact(text) === current}>
        <Save aria-hidden="true" />
        {save.isPending ? "Salvando…" : "Salvar contato"}
      </Button>
    </form>
  );
}

/** Página Ajuda: onde ficou cada coisa, treinamentos e contato de suporte da empresa. */
export function AjudaPage() {
  const search = useSearch({ strict: false });
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const tenant = bootstrap.data?.active_tenant;
  return (
    <div className="space-y-8">
      <PageHeader title="Ajuda" description="Onde encontrar cada coisa, rever os treinamentos e falar com o suporte." />

      <section aria-labelledby="ajuda-onde" data-tour={TOUR.ajudaOnde}>
        <h2 id="ajuda-onde" className="text-lg font-semibold">Onde ficou cada coisa</h2>
        <p className="mt-1 mb-3 text-sm text-muted-foreground">Os nomes que você já conhece continuam no menu. Esta tabela mostra para onde cada um foi.</p>
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">O que você usava</TableHead>
                <TableHead scope="col">Onde está agora</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {WHERE_IS_IT.map((row) => (
                <TableRow key={`${row.before}-${row.to}-${row.tab ?? ""}`}>
                  <TableCell className="font-medium">{row.before}</TableCell>
                  <TableCell>
                    <Link
                      to={row.to}
                      search={(previous: AppSearch) => (row.tab ? { ...previous, tab: row.tab } : previous)}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {row.now}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>

      <section aria-labelledby="ajuda-treinamentos" data-tour={TOUR.ajudaTreinamentos}>
        <h2 id="ajuda-treinamentos" className="mb-3 text-lg font-semibold">Treinamentos</h2>
        <TrainingSlot />
      </section>

      <section aria-labelledby="ajuda-suporte" data-tour={TOUR.ajudaSuporte}>
        <Card>
          <CardHeader>
            <CardTitle id="ajuda-suporte" className="flex items-center gap-2"><LifeBuoy className="size-5" aria-hidden="true" />Falar com o suporte</CardTitle>
            <CardDescription>Quem atende a sua empresa quando algo não funciona.</CardDescription>
          </CardHeader>
          <CardContent>
            {tenant ? <SupportForm key={`${tenant.id}-${tenant.updated_at ?? ""}`} tenant={tenant} canEdit={isCompanyAdmin(bootstrap.data)} /> : null}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
