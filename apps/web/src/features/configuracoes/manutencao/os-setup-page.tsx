import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil, Plus, Settings2, Sparkles, Trash2 } from "lucide-react";
import {
  Alert, AlertDescription, Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch,
} from "ui";
import { setupApi, type LevelInput, type SetupCategory, type SetupLevel } from "../../../lib/ops/setup-api";
import { useActiveUsers, useOsAccess } from "../../modulos/os/os-data";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../../shared/states";
import { CategoryRuleDialog } from "./category-rule-dialog";
import { ColorField } from "./color-field";
import { reportSetupError } from "./report-error";
import { isHexColor, normalizeHex } from "./setup-logic";

const SETUP_KEY = ["setup-os"] as const;

const toInputs = (levels: SetupLevel[]): LevelInput[] => levels.map(({ key, name, color }) => ({ key, name, color }));

function LevelRows({ title, hint, levels, placeholder, disabled, onChange }: {
  title: string;
  hint: string;
  levels: LevelInput[];
  placeholder: string;
  disabled: boolean;
  onChange(next: LevelInput[]): void;
}) {
  const update = (key: string, changes: Partial<LevelInput>) => onChange(levels.map((level) => (level.key === key ? { ...level, ...changes } : level)));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {levels.map((level, index) => (
          <div key={level.key} className="flex flex-wrap items-center gap-3">
            <span className="w-6 text-sm text-muted-foreground" aria-hidden="true">{index + 1}</span>
            <Label htmlFor={`${title}-${level.key}`} className="sr-only">Nome do nível {index + 1}</Label>
            <Input
              id={`${title}-${level.key}`}
              value={level.name}
              disabled={disabled}
              maxLength={60}
              placeholder={placeholder}
              className="w-64"
              onChange={(event) => update(level.key, { name: event.target.value })}
            />
            <ColorField id={`${title}-${level.key}-cor`} value={level.color} disabled={disabled} onChange={(value) => update(level.key, { color: value })} />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function CategoryEditDialog({ category, onClose }: { category: SetupCategory | null; onClose(): void }) {
  return (
    <Dialog open={category !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {category ? <CategoryEditForm key={category.id} category={category} onClose={onClose} /> : null}
    </Dialog>
  );
}

function CategoryEditForm({ category, onClose }: { category: SetupCategory; onClose(): void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const save = useMutation({
    mutationFn: () => setupApi.updateCategory(category.id, { name: name.trim(), color: normalizeHex(color) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SETUP_KEY });
      notify.success(`Categoria ${name.trim()} atualizada.`);
      onClose();
    },
    onError: (error) => reportSetupError(error, "Não foi possível atualizar a categoria."),
  });
  const inUse = category.in_use > 0;
  const valid = name.trim() !== "" && isHexColor(normalizeHex(color));
  return (
    <>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar categoria</DialogTitle>
          <DialogDescription>
            {inUse ? "Esta categoria já está em uso, por isso só a cor pode mudar." : "Mude o nome ou a cor da categoria."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="category-edit-name">Nome da categoria</Label>
            <Input id="category-edit-name" value={name} maxLength={80} disabled={inUse} onChange={(event) => setName(event.target.value)} />
          </div>
          <ColorField id="category-edit-color" value={color} onChange={setColor} />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate()}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </>
  );
}

function CategoriesCard({ categories, canEdit, users }: { categories: SetupCategory[]; canEdit: boolean; users: { id: string; name: string }[] }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#ffffff"); // color-literal-ok: cor inicial e exemplo de formato da categoria
  const [ruleOf, setRuleOf] = useState<SetupCategory | null>(null);
  const [editing, setEditing] = useState<SetupCategory | null>(null);
  const [removing, setRemoving] = useState<SetupCategory | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: SETUP_KEY });

  const add = useMutation({
    mutationFn: () => setupApi.createCategory(name.trim(), normalizeHex(color)),
    onSuccess: (created) => { refresh(); setName(""); notify.success(`Categoria ${created.name} criada.`); },
    onError: (error) => reportSetupError(error, "Não foi possível criar a categoria."),
  });
  const seed = useMutation({
    mutationFn: setupApi.seedCategories,
    onSuccess: (result) => { refresh(); notify.success(`${result.created} categorias criadas.`); },
    onError: (error) => reportSetupError(error, "Não foi possível criar as categorias."),
  });
  const toggle = useMutation({
    mutationFn: (category: SetupCategory) => setupApi.updateCategory(category.id, { active: !category.active }),
    onSuccess: (updated) => { refresh(); notify.success(updated.active ? `Categoria ${updated.name} ativada.` : `Categoria ${updated.name} desativada. Ela deixa de ser oferecida em apontamentos novos.`); },
    onError: (error) => reportSetupError(error, "Não foi possível mudar a categoria."),
  });
  const remove = useMutation({
    mutationFn: (category: SetupCategory) => setupApi.deleteCategory(category.id),
    onSuccess: () => { refresh(); setRemoving(null); notify.success("Categoria excluída."); },
    onError: (error) => { setRemoving(null); reportSetupError(error, "Não foi possível excluir a categoria."); },
  });

  const canAdd = name.trim() !== "" && isHexColor(normalizeHex(color));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Defina quais são as categorias da Ordem de Serviço</CardTitle>
        <p className="text-sm text-muted-foreground">
          Quando há categorias cadastradas, os apontamentos só aceitam uma delas. As categorias são salvas na hora, sem precisar clicar em Salvar.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {categories.length === 0 ? (
          <EmptyState
            title="Nenhuma categoria cadastrada"
            description="Enquanto não houver categorias, os apontamentos aceitam qualquer texto. Cadastre as suas ou comece pelas mais comuns."
            action={canEdit ? (
              <Button type="button" variant="outline" disabled={seed.isPending} onClick={() => seed.mutate()}>
                <Sparkles className="size-4" aria-hidden="true" />Começar com as categorias mais comuns
              </Button>
            ) : undefined}
          />
        ) : (
          <ul className="divide-y rounded-md border">
            {categories.map((category) => (
              <li key={category.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <span aria-hidden="true" className="size-5 shrink-0 rounded-md border" style={{ backgroundColor: category.color }} />
                <span className={`min-w-32 flex-1 text-sm font-medium ${category.active ? "" : "text-muted-foreground line-through"}`}>{category.name}</span>
                {category.rule ? <Badge variant="secondary">Configurada</Badge> : null}
                {category.in_use > 0 ? <Badge variant="outline">{category.in_use} em uso</Badge> : null}
                {canEdit ? (
                  <>
                    <Switch aria-label={`Categoria ${category.name} ativa`} checked={category.active} disabled={toggle.isPending} onCheckedChange={() => toggle.mutate(category)} />
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${category.name}`} onClick={() => setEditing(category)}><Pencil className="size-4" /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" title="Configurar quem detalha e realiza a O.S. desta categoria" aria-label={`Configurar ${category.name}`} onClick={() => setRuleOf(category)}><Settings2 className="size-4" /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Excluir ${category.name}`} onClick={() => setRemoving(category)}><Trash2 className="size-4" /></Button>
                  </>
                ) : (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setRuleOf(category)}>Ver regra</Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit ? (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => { event.preventDefault(); if (canAdd) add.mutate(); }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="category-new-name">Nome da categoria</Label>
              <Input id="category-new-name" value={name} maxLength={80} className="w-64" onChange={(event) => setName(event.target.value)} />
            </div>
            <ColorField id="category-new-color" value={color} onChange={setColor} />
            <Button type="submit" disabled={!canAdd || add.isPending}><Plus className="size-4" aria-hidden="true" />Adicionar</Button>
            {categories.length > 0 ? (
              <Button type="button" variant="outline" disabled={seed.isPending} onClick={() => seed.mutate()}>
                <Sparkles className="size-4" aria-hidden="true" />Começar com as categorias mais comuns
              </Button>
            ) : null}
          </form>
        ) : null}
      </CardContent>

      <CategoryRuleDialog category={ruleOf} users={users} readOnly={!canEdit} onClose={() => setRuleOf(null)} />
      <CategoryEditDialog category={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title={`Excluir a categoria ${removing?.name ?? ""}?`}
        description={
          removing && removing.in_use > 0
            ? "Esta categoria está em uso e não pode ser excluída. Desative-a para que deixe de ser oferecida."
            : "A categoria deixa de existir. Esta ação não pode ser desfeita."
        }
        confirmLabel="Excluir"
        pending={remove.isPending}
        onConfirm={() => { if (removing) remove.mutate(removing); }}
      />
    </Card>
  );
}

/** Configuração de Ordem de Serviço: categorias e regras, prioridade, complexidade e formulário de tratativa. */
export function OsSetupPage() {
  const queryClient = useQueryClient();
  const access = useOsAccess();
  const canEdit = access.isAdmin;
  const setup = useQuery({ queryKey: SETUP_KEY, queryFn: setupApi.osSetup });
  const forms = useQuery({ queryKey: ["setup-os-forms"], queryFn: setupApi.forms });
  const users = useActiveUsers();

  const [draft, setDraft] = useState<{ formId: string; crit: LevelInput[]; compl: LevelInput[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const data = setup.data;
  const current = draft ?? (data ? { formId: data.treatment_form_id, crit: toInputs(data.criticalities), compl: toInputs(data.complexities) } : { formId: "", crit: [], compl: [] });
  const { formId, crit, compl } = current;
  const setFormId = (value: string) => setDraft({ ...current, formId: value });
  const setCrit = (value: LevelInput[]) => setDraft({ ...current, crit: value });
  const setCompl = (value: LevelInput[]) => setDraft({ ...current, compl: value });

  const save = useMutation({
    mutationFn: () =>
      setupApi.saveOsSetup({
        treatment_form_id: formId,
        criticalities: crit.map((level) => ({ ...level, color: normalizeHex(level.color) })),
        complexities: compl.map((level) => ({ ...level, color: normalizeHex(level.color) })),
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(SETUP_KEY, result.setup);
      setDraft(null);
      void queryClient.invalidateQueries({ queryKey: ["setup-os-levels"] });
      notify.success(result.message);
    },
    onError: (error) => reportSetupError(error, "Erro ao salvar configuração. Tente novamente."),
  });

  const submit = () => {
    const allLevels = [...crit, ...compl];
    if (formId === "" || allLevels.some((level) => level.name.trim() === "")) {
      setProblem(formId === "" ? "Selecione um formulário de tratativa para salvar a configuração." : "Preencha todos os campos obrigatórios.");
      return;
    }
    if (allLevels.some((level) => !isHexColor(normalizeHex(level.color)))) {
      setProblem("Cor inválida. Use o código hexadecimal, por exemplo #dc3545."); // color-literal-ok: cor inicial e exemplo de formato da categoria
      return;
    }
    setProblem(null);
    save.mutate();
  };

  if (setup.isPending || access.loading) return <PageSkeleton cards={3} />;
  if (setup.error || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Configuração de Ordem de Serviço" />
        <ErrorState error={setup.error ?? new Error("setup")} onRetry={() => void setup.refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Configuração de Ordem de Serviço"
        description="Categorias, prioridades, complexidades e o formulário de tratativa das ordens de serviço."
        actions={canEdit ? <Button type="button" disabled={save.isPending} onClick={submit}>{save.isPending ? "Salvando…" : "Salvar"}</Button> : undefined}
      />

      {!canEdit ? (
        <Alert><AlertDescription>Só o administrador da empresa pode alterar estas configurações. Você pode consultar o que está definido.</AlertDescription></Alert>
      ) : null}
      {!data.configured ? (
        <Alert><AlertDescription>Primeira configuração: Configure e salve suas preferências de Ordem de Serviço.</AlertDescription></Alert>
      ) : null}
      {problem ? <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert> : null}

      <p className="text-sm text-muted-foreground">
        As etapas da O.S. se configuram no Kanban, em{" "}
        <Link to="/modulos/gestao-diaria" className="font-medium text-primary underline-offset-4 hover:underline">Gestão diária</Link>.
      </p>

      <CategoriesCard categories={data.categories} canEdit={canEdit} users={users.data ?? []} />

      <LevelRows
        title="Prioridade da ordem de serviço"
        hint="Dê o nome e a cor de cada prioridade, da menor para a maior."
        levels={crit}
        placeholder="Nome da prioridade"
        disabled={!canEdit}
        onChange={setCrit}
      />
      <LevelRows
        title="Complexidade de realização"
        hint="Dê o nome e a cor de cada nível de esforço, do menor para o maior."
        levels={compl}
        placeholder="Nome do nível de complexidade"
        disabled={!canEdit}
        onChange={setCompl}
      />

      <Card>
        <CardHeader><CardTitle className="text-base">Formulário de tratativa *</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          <Label htmlFor="treatment-form">Selecione o formulário de tratativa utilizado nas ordens de serviço</Label>
          {forms.isPending ? (
            <p className="text-sm text-muted-foreground">Carregando formulários…</p>
          ) : forms.error ? (
            <ErrorState error={forms.error} onRetry={() => void forms.refetch()} />
          ) : (forms.data?.items.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum formulário encontrado. Publique um formulário em Formulários para poder escolhê-lo aqui.</p>
          ) : (
            <Select value={formId || undefined} disabled={!canEdit} onValueChange={setFormId}>
              <SelectTrigger id="treatment-form" className="w-full max-w-md"><SelectValue placeholder="Selecione um formulário" /></SelectTrigger>
              <SelectContent>
                {(forms.data?.items ?? []).map((form) => <SelectItem key={form.id} value={form.id}>{form.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
