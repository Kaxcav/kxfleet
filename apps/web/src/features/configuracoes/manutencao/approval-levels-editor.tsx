import { Plus, Trash2 } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Input, Label } from "ui";
import type { ApprovalContact, ApprovalLevel } from "../../../lib/ops/setup-api";
import { addLevel, blankContact, MAX_APPROVAL_LEVELS, moneyToText, normalizeLevels, parseMoney } from "./setup-logic";

/** Editor de níveis de aprovação: contatos por nível e o valor até o qual o nível aprova direto. */
export function ApprovalLevelsEditor({ levels, disabled, onChange, onRemoveLevel }: {
  levels: ApprovalLevel[];
  disabled: boolean;
  onChange(next: ApprovalLevel[]): void;
  /** Pede confirmação antes de remover um nível. */
  onRemoveLevel(index: number): void;
}) {
  const updateLevel = (index: number, changes: Partial<ApprovalLevel>) =>
    onChange(normalizeLevels(levels.map((level, i) => (i === index ? { ...level, ...changes } : level))));
  const updateContact = (levelIndex: number, contactIndex: number, changes: Partial<ApprovalContact>) =>
    updateLevel(levelIndex, { contacts: (levels[levelIndex]?.contacts ?? []).map((contact, i) => (i === contactIndex ? { ...contact, ...changes } : contact)) });

  return (
    <div className="space-y-4">
      {levels.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum nível cadastrado. Sem níveis, nenhuma aprovação por contato é exigida.</p> : null}
      {levels.map((level, levelIndex) => {
        const isLast = levelIndex === levels.length - 1;
        return (
          <Card key={levelIndex}>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Nível {level.level}</CardTitle>
              {disabled ? null : (
                <Button type="button" variant="ghost" size="sm" aria-label={`Remover o nível ${level.level}`} onClick={() => onRemoveLevel(levelIndex)}>
                  <Trash2 className="size-4" aria-hidden="true" />Remover nível
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="hidden grid-cols-[1fr_1fr_10rem_9rem_2.5rem] gap-2 text-xs font-medium uppercase text-muted-foreground md:grid">
                <span>Nome</span><span>E-mail</span><span>WhatsApp</span><span>Habilitar notificação</span><span />
              </div>
              {level.contacts.map((contact, contactIndex) => {
                const id = `n${levelIndex}c${contactIndex}`;
                return (
                  <div key={contactIndex} className="grid gap-2 md:grid-cols-[1fr_1fr_10rem_9rem_2.5rem] md:items-center">
                    <div><Label htmlFor={`${id}-nome`} className="sr-only">Nome</Label><Input id={`${id}-nome`} value={contact.name} disabled={disabled} placeholder="Nome" onChange={(event) => updateContact(levelIndex, contactIndex, { name: event.target.value })} /></div>
                    <div><Label htmlFor={`${id}-email`} className="sr-only">E-mail</Label><Input id={`${id}-email`} type="email" value={contact.email} disabled={disabled} placeholder="email@empresa.com" onChange={(event) => updateContact(levelIndex, contactIndex, { email: event.target.value })} /></div>
                    <div><Label htmlFor={`${id}-zap`} className="sr-only">WhatsApp</Label><Input id={`${id}-zap`} value={contact.whatsapp} disabled={disabled} placeholder="(00) 00000-0000" onChange={(event) => updateContact(levelIndex, contactIndex, { whatsapp: event.target.value })} /></div>
                    <div className="flex items-center gap-2">
                      <Checkbox id={`${id}-notify`} checked={contact.notify} disabled={disabled} onCheckedChange={(checked) => updateContact(levelIndex, contactIndex, { notify: checked === true })} />
                      <Label htmlFor={`${id}-notify`} className="text-sm font-normal">Notificar</Label>
                    </div>
                    {disabled ? <span /> : (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remover o contato ${contact.name || contactIndex + 1}`} onClick={() => updateLevel(levelIndex, { contacts: level.contacts.filter((_, i) => i !== contactIndex) })}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                );
              })}
              {disabled ? null : (
                <Button type="button" variant="outline" size="sm" onClick={() => updateLevel(levelIndex, { contacts: [...level.contacts, blankContact()] })}>
                  <Plus className="size-4" aria-hidden="true" />Adicionar Contato
                </Button>
              )}
              {isLast ? (
                <p className="text-xs text-muted-foreground">O último nível aprova o que chegar até ele.</p>
              ) : (
                <div className="space-y-1">
                  <Label htmlFor={`n${levelIndex}-limite`}>Aprovação direta até R$</Label>
                  <Input
                    id={`n${levelIndex}-limite`}
                    inputMode="decimal"
                    className="w-40"
                    disabled={disabled}
                    placeholder="0,00"
                    defaultValue={moneyToText(level.direct_limit)}
                    key={`${levelIndex}-${level.direct_limit ?? "x"}`}
                    onBlur={(event) => {
                      const value = parseMoney(event.target.value);
                      updateLevel(levelIndex, { direct_limit: value === null || Number.isNaN(value) ? null : value });
                    }}
                  />
                  <p className="text-xs text-muted-foreground">Acima deste valor o orçamento escala para o próximo nível. Em branco, ele sempre sobe.</p>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
      {disabled ? null : (
        <Button type="button" variant="outline" disabled={levels.length >= MAX_APPROVAL_LEVELS} onClick={() => onChange(addLevel(levels))}>
          <Plus className="size-4" aria-hidden="true" />Adicionar Nível
        </Button>
      )}
      {levels.length >= MAX_APPROVAL_LEVELS ? <p className="text-xs text-muted-foreground">É possível adicionar até {MAX_APPROVAL_LEVELS} níveis no total.</p> : null}
    </div>
  );
}
