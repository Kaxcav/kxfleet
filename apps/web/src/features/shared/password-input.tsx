/**
 * Campo de senha com botão de olho ("Mostrar senha" / "Ocultar senha").
 * Use no lugar de <Input type="password" />; aceita as mesmas props (inclui `{...register("campo")}`).
 */
import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button, Input } from "ui";

export function PasswordInput({ className, ...props }: Omit<ComponentProps<typeof Input>, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={visible ? "text" : "password"} className={`pr-10 ${className ?? ""}`} />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </Button>
    </div>
  );
}
