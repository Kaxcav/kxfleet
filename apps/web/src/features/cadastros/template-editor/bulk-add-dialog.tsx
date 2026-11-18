import { useRef, useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch } from "ui";
import { BULK_TYPES, canRequirePhotoOnFail, DEFAULT_BULK_MODEL, hasYesNoOptions, MAX_BULK_LINES, parseBulkText, type AttentionChoice, type BulkModel } from "./bulk-add";
import type { ItemType } from "./types";

interface BulkAddDialogProps {
  open: boolean;
  sectionName: string;
  onOpenChange(open: boolean): void;
  onConfirm(labels: string[], model: BulkModel): void;
}

const TEXTAREA_CLASS = "mt-2 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30";

/** Cola uma lista (uma questão por linha), escolhe como elas serão e mostra o que vai ser criado antes de confirmar. */
export function BulkAddDialog({ open, sectionName, onOpenChange, onConfirm }: BulkAddDialogProps) {
  // Ao confirmar, o foco vai para a primeira questão criada; ao cancelar, volta para o botão que abriu a caixa.
  const confirmed = useRef(false);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" onCloseAutoFocus={(event) => { if (confirmed.current) { event.preventDefault(); confirmed.current = false; } }}>
      {/* O conteúdo sai da árvore ao fechar, então o texto e as escolhas começam limpos a cada abertura. */}
      <BulkAddForm sectionName={sectionName} onCancel={() => onOpenChange(false)} onConfirm={(labels, model) => { confirmed.current = true; onConfirm(labels, model); }} />
    </DialogContent>
  </Dialog>;
}

function BulkAddForm({ sectionName, onCancel, onConfirm }: { sectionName: string; onCancel(): void; onConfirm(labels: string[], model: BulkModel): void }) {
  const [text, setText] = useState("");
  const [model, setModel] = useState<BulkModel>(DEFAULT_BULK_MODEL);
  const parsed = parseBulkText(text);
  const count = parsed.labels.length;
  const yesNo = hasYesNoOptions(model.type);
  const photoAllowed = canRequirePhotoOnFail(model.type);
  const photoAvailable = photoAllowed && (!yesNo || model.attention !== "none");
  return <form onSubmit={(event) => { event.preventDefault(); if (count > 0 && !parsed.error) onConfirm(parsed.labels, model); }}>
    <DialogHeader>
      <DialogTitle>Adicionar várias questões</DialogTitle>
      <DialogDescription>Na seção “{sectionName}”. Cole ou digite uma questão por linha; pode colar direto de uma planilha ou de um documento.</DialogDescription>
    </DialogHeader>
    <div className="mt-4 space-y-4">
      <div>
        <Label htmlFor="bulk-text">Questões (uma por linha)</Label>
        <textarea id="bulk-text" rows={8} autoFocus className={TEXTAREA_CLASS} value={text} onChange={(event) => setText(event.target.value)} placeholder={"Freio de serviço\nLuzes de freio\nNível do óleo"} aria-describedby="bulk-help" aria-invalid={Boolean(parsed.error)} />
        <p id="bulk-help" className="mt-1 text-xs text-muted-foreground">Linhas vazias são ignoradas e números ou marcadores no começo (1., 1), -, •, a)) são retirados. No máximo {MAX_BULK_LINES} linhas por vez.</p>
        {parsed.error ? <p className="mt-1 text-sm text-status-fail" role="alert">{parsed.error}</p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="bulk-type">Tipo de resposta</Label>
          <Select value={model.type} onValueChange={(type) => setModel({ ...model, type: type as ItemType })}>
            <SelectTrigger id="bulk-type" className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent>{BULK_TYPES.map((type) => <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {yesNo ? <div>
          <Label htmlFor="bulk-attention">Opção que marca atenção</Label>
          <Select value={model.attention} onValueChange={(attention) => setModel({ ...model, attention: attention as AttentionChoice })}>
            <SelectTrigger id="bulk-attention" className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Nenhuma</SelectItem><SelectItem value="no">Não</SelectItem><SelectItem value="yes">Sim</SelectItem></SelectContent>
          </Select>
        </div> : null}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
        <label className="flex items-center gap-2"><Switch checked={model.required} onCheckedChange={(required) => setModel({ ...model, required })} />Obrigatória</label>
        {photoAllowed ? <label className="flex items-center gap-2"><Switch checked={model.photoOnFail && photoAvailable} disabled={!photoAvailable} onCheckedChange={(photoOnFail) => setModel({ ...model, photoOnFail })} />Exigir foto se reprovado{!photoAvailable ? <span className="text-xs text-muted-foreground">(escolha a opção que marca atenção)</span> : null}</label> : null}
      </div>
      <div aria-live="polite">
        <p className="text-sm font-medium">{count === 0 ? "Nada para adicionar ainda." : count === 1 ? "Vai adicionar 1 questão:" : `Vai adicionar ${count} questões:`}</p>
        {count > 0 ? <ol className="mt-2 max-h-48 list-decimal space-y-0.5 overflow-y-auto rounded-md border bg-muted/30 py-2 pl-8 pr-3 text-sm" aria-label="Questões que serão adicionadas">{parsed.labels.map((label, index) => <li key={index}>{label}</li>)}</ol> : null}
      </div>
    </div>
    <DialogFooter className="mt-6">
      <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
      <Button type="submit" disabled={count === 0 || Boolean(parsed.error)}>{count === 1 ? "Adicionar 1 questão" : count > 1 ? `Adicionar ${count} questões` : "Adicionar questões"}</Button>
    </DialogFooter>
  </form>;
}
