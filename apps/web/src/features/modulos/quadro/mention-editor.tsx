/** Campo de comentário com menção: ao digitar "@" abre a lista de membros (setas, Enter e Esc). */
import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "ui";
import type { BoardMember } from "../../../lib/ops/boards-api";
import { buildMentionIds, filterMembers, findMentionQuery, insertMention, type PickedMention } from "./quadro-logic";

export const COMMENT_PLACEHOLDER = "Digite aqui e/ou insira @ para mencionar outras pessoas";

interface MentionEditorProps {
  members: BoardMember[];
  disabled?: boolean;
  /** Devolve uma promessa: o texto só é limpo quando o envio dá certo. */
  onSubmit(body: string, mentionIds: string[]): Promise<unknown>;
  submitLabel?: string;
  pending?: boolean;
}

export function MentionEditor({ members, disabled, onSubmit, submitLabel = "Comentar", pending }: MentionEditorProps) {
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const mention = findMentionQuery(text, cursor);
  const options = useMemo(() => (mention ? filterMembers(members, mention.query) : []), [members, mention]);
  const open = Boolean(mention) && !dismissed;
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));

  const sync = (target: HTMLTextAreaElement) => { setCursor(target.selectionStart); };
  const choose = (member: BoardMember) => {
    if (!mention) return;
    const next = insertMention(text, mention, cursor, member);
    setText(next.text);
    setCursor(next.cursor);
    setPicked((current) => (current.some((item) => item.id === member.id) ? current : [...current, { id: member.id, name: member.name }]));
    setActive(0);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(next.cursor, next.cursor); });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((activeIndex + 1) % Math.max(1, options.length)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((activeIndex - 1 + options.length) % Math.max(1, options.length)); }
    else if (event.key === "Enter" || event.key === "Tab") { const member = options[activeIndex]; if (member) { event.preventDefault(); choose(member); } }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDismissed(true); }
  };
  const body = text.trim();
  const submit = () => {
    if (!body || disabled || pending) return;
    void onSubmit(body, buildMentionIds(text, picked)).then(() => { setText(""); setPicked([]); setCursor(0); }, () => undefined);
  };

  return <div className="relative space-y-2">
    <label htmlFor={id} className="text-sm font-medium">Novo comentário</label>
    <textarea
      ref={area} id={id} rows={3} value={text} disabled={disabled} placeholder={COMMENT_PLACEHOLDER}
      role="combobox" aria-expanded={open && options.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
      aria-activedescendant={open && options.length > 0 ? `${id}-opt-${activeIndex}` : undefined}
      className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50"
      onChange={(event) => { setText(event.target.value); sync(event.target); setDismissed(false); setActive(0); }}
      onKeyUp={(event) => sync(event.currentTarget)} onClick={(event) => sync(event.currentTarget)} onKeyDown={onKeyDown}
    />
    {open ? <ul id={`${id}-list`} role="listbox" aria-label="Pessoas para mencionar" className="absolute left-0 right-0 z-20 max-h-48 overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md">
      {options.length === 0 ? <li className="px-2 py-1.5 text-muted-foreground">Ninguém com este nome.</li> : options.map((member, index) => <li
        key={member.id} id={`${id}-opt-${index}`} role="option" aria-selected={index === activeIndex}
        className={`cursor-pointer rounded-sm px-2 py-1.5 ${index === activeIndex ? "bg-accent text-accent-foreground" : ""}`}
        onMouseDown={(event) => { event.preventDefault(); choose(member); }}
      >{member.name}</li>)}
    </ul> : null}
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">Quem for mencionado recebe um aviso.</p>
      <Button type="button" size="sm" onClick={submit} disabled={!body || disabled || pending}>{submitLabel}</Button>
    </div>
  </div>;
}
