import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { api } from "../../lib/api";
import { latestVersion } from "../cadastros/template-editor/copy-template";
import { unwrap } from "../shared/api";
import type { FormOption } from "../shared/form-options";
import { questionOptions, type QuestionFilter } from "./checklist-list";

export interface QuestionFilterValue {
  templateId: string;
  question: QuestionFilter;
}

interface QuestionFilterDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  templates: readonly FormOption[];
  /** Filtro atual (para reabrir já preenchido). */
  value?: QuestionFilterValue;
  initialTemplateId?: string;
  onApply(value: QuestionFilterValue): void;
  onClear(): void;
}

/** "Filtrar por questão": escolhe o formulário, depois a questão, "Contém"/"Não contém" e o texto. Uma questão por vez. */
export function QuestionFilterDialog(props: QuestionFilterDialogProps) {
  const { open, onOpenChange } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {open ? <QuestionFilterForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function QuestionFilterForm({ onOpenChange, templates, value, initialTemplateId, onApply, onClear }: QuestionFilterDialogProps) {
  const [templateId, setTemplateId] = useState(value?.templateId ?? initialTemplateId ?? "");
  const [itemCode, setItemCode] = useState(value?.question.itemCode ?? "");
  const [mode, setMode] = useState<QuestionFilter["mode"]>(value?.question.mode ?? "contains");
  const [text, setText] = useState(value?.question.text ?? "");

  const versions = useQuery({
    queryKey: ["template-versions", templateId],
    queryFn: () => unwrap(api.GET("/templates/{id}/versions", { params: { path: { id: templateId } } })),
    enabled: Boolean(templateId),
    retry: false,
  });
  const questions = useMemo(() => {
    const items = versions.data?.items ?? [];
    const published = items.filter((version) => version.status === "published");
    const chosen = published.length > 0 ? latestVersion(published) : latestVersion(items);
    return questionOptions(chosen?.schema as Parameters<typeof questionOptions>[0]);
  }, [versions.data]);

  const ready = Boolean(templateId && itemCode && text.trim());
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onApply({ templateId, question: { itemCode, mode, text: text.trim() } });
        onOpenChange(false);
      }}
    >
      <DialogHeader>
        <DialogTitle>Filtrar por questão</DialogTitle>
        <DialogDescription>Escolha o formulário, depois a questão e o texto da resposta. Só uma questão por vez.</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="qf-template">Selecione o formulário</Label>
        <Select value={templateId || undefined} onValueChange={(next) => { setTemplateId(next); setItemCode(""); }}>
          <SelectTrigger id="qf-template"><SelectValue placeholder="Selecione o formulário" /></SelectTrigger>
          <SelectContent>{templates.map((template) => <SelectItem key={template.value} value={template.value}>{template.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="qf-question">Selecione a questão</Label>
        <Select value={itemCode || undefined} onValueChange={setItemCode} disabled={!templateId || versions.isPending}>
          <SelectTrigger id="qf-question"><SelectValue placeholder={templateId ? (versions.isPending ? "Carregando…" : "Selecione a questão") : "Escolha o formulário primeiro"} /></SelectTrigger>
          <SelectContent>{questions.map((question) => <SelectItem key={question.code} value={question.code}>{question.label}</SelectItem>)}</SelectContent>
        </Select>
        {templateId && !versions.isPending && (versions.error || questions.length === 0) ? <p className="text-xs text-muted-foreground">Não encontramos questões para filtrar neste formulário.</p> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <div className="space-y-2">
          <Label htmlFor="qf-mode">Condição</Label>
          <Select value={mode} onValueChange={(next) => setMode(next as QuestionFilter["mode"])}>
            <SelectTrigger id="qf-mode"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="contains">Contém</SelectItem><SelectItem value="not_contains">Não contém</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="qf-text">Resposta</Label>
          <Input id="qf-text" autoComplete="off" value={text} onChange={(event) => setText(event.target.value)} placeholder="Digite o texto" />
        </div>
      </div>
      <DialogFooter className="gap-2 sm:gap-2">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button type="button" variant="ghost" onClick={() => { onClear(); onOpenChange(false); }}>Limpar seleção</Button>
        <Button type="submit" disabled={!ready}>Filtrar</Button>
      </DialogFooter>
    </form>
  );
}
