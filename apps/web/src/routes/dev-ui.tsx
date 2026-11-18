import { useState } from "react";
import { useForm } from "react-hook-form";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import {
  Activity, AlertTriangle, Bell, Check, ChevronRight, Construction, Inbox, Plus,
} from "lucide-react";
import {
  Alert, AlertDescription, AlertTitle, Avatar, AvatarFallback, Badge,
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
  Button, Calendar, Card, CardContent, CardDescription, CardHeader, CardTitle,
  ChartContainer, ChartTooltip, ChartTooltipContent, Checkbox, Command, CommandEmpty,
  CommandGroup, CommandInput, CommandItem, CommandList, Dialog, DialogContent,
  DialogDescription, DialogHeader, DialogTitle, DialogTrigger, Drawer, DrawerContent,
  DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger, DropdownMenu,
  DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, Form,
  FormControl, FormField, FormItem, FormLabel, FormMessage, HealthScore, Input,
  KpiTile, Label, LiveIndicator, Pagination, PaginationContent, PaginationItem,
  PaginationLink, PaginationNext, PaginationPrevious, Popover, PopoverContent,
  PopoverTrigger, Progress, ScrollArea, Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue, Separator, Sheet, SheetContent, SheetDescription,
  SheetHeader, SheetTitle, SheetTrigger, Sidebar, SidebarContent, SidebarGroup,
  SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, Skeleton, StatusBadge, Switch, Table,
  TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent,
  TabsList, TabsTrigger, Tooltip, TooltipContent, TooltipTrigger, VehicleChip, VehicleQr,
} from "ui";
import type { Theme } from "../lib/branding";

const chartData = [{ name: "Seg", total: 12 }, { name: "Ter", total: 18 }, { name: "Qua", total: 15 }];
const chartConfig = { total: { label: "Checklists", color: "var(--chart-1)" } };

export function DevUiPage() {
  return (
    <div className="space-y-6">
      <div><p className="text-xs font-medium uppercase tracking-wider text-primary">Ambiente de desenvolvimento</p><h1 className="mt-1 text-2xl font-semibold">Galeria de componentes</h1><p className="mt-2 text-sm text-muted-foreground">Tokens, componentes base e domínio renderizados nos dois temas.</p></div>
      <div className="grid min-w-0 gap-6 2xl:grid-cols-2">
        <Showcase theme="light" /><Showcase theme="dark" />
      </div>
    </div>
  );
}

function Showcase({ theme }: { theme: Theme }) {
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [progress] = useState(68);
  const form = useForm({ defaultValues: { fleet: "" } });
  return (
    <div className={theme}>
      <div className="space-y-6 rounded-xl border bg-background p-4 text-foreground">
        <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Tema {theme === "dark" ? "escuro" : "claro"}</h2><Badge variant="outline">tokens.css</Badge></div>
        <section className="space-y-3"><SectionTitle>Domínio</SectionTitle><div className="grid gap-3 sm:grid-cols-2"><KpiTile label="Checklists hoje" value="312/348" delta={4.2} intent="ok" href="/dev/ui" /><KpiTile label="Não conformidades críticas" value={7} intent="fail" /></div><div className="flex flex-wrap gap-2"><StatusBadge status="approved" /><StatusBadge status="approved_with_restrictions" /><StatusBadge status="rejected" /><StatusBadge status="critical" /><StatusBadge status="in_progress" /></div><LiveIndicator updatedAt={new Date()} connected /><VehicleChip plate="ABC1D23" fleetNumber="1042" kind="tractor" /><HealthScore score={65} components={[{ kind: "critical_nc", label: "Não conformidade crítica: freio", delta: -25 }, { kind: "cadence", label: "Cadência de checklist", delta: -10 }]} /><VehicleQr qrCode="vehicle:ABC1D23" plate="ABC1D23" kind="tractor" size={128} /><EmptyState icon={Inbox} title="Nenhuma vistoria" description="Quando uma vistoria for concluída, ela aparecerá aqui." action={<Button size="sm"><Plus aria-hidden="true" />Novo checklist</Button>} /></section>
        <section className="space-y-3"><SectionTitle>Ações e formulários</SectionTitle><div className="flex flex-wrap gap-2"><Button>Primário</Button><Button variant="secondary">Secundário</Button><Button variant="outline">Contorno</Button><Button variant="destructive">Excluir</Button><Button variant="ghost">Ghost</Button><Button variant="link">Link</Button></div><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-2"><Label htmlFor={`plate-${theme}`}>Placa</Label><Input id={`plate-${theme}`} placeholder="ABC1D23" /></div><div className="space-y-2"><Label>Filial</Label><Select><SelectTrigger aria-label="Filial de exemplo"><SelectValue placeholder="Selecione" /></SelectTrigger><SelectContent><SelectItem value="sbc">São Bernardo/SP</SelectItem><SelectItem value="betim">Betim/MG</SelectItem></SelectContent></Select></div></div><div className="flex gap-6"><label className="flex items-center gap-2 text-sm"><Checkbox defaultChecked />Foto obrigatória</label><label className="flex items-center gap-2 text-sm"><Switch defaultChecked />Regra ativa</label></div><Form {...form}><form className="max-w-sm"><FormField control={form.control} name="fleet" render={({ field }) => <FormItem><FormLabel>Número da frota</FormLabel><FormControl><Input placeholder="1042" {...field} /></FormControl><FormMessage /></FormItem>} /></form></Form></section>
        <section className="space-y-3"><SectionTitle>Superfícies e feedback</SectionTitle><Card><CardHeader><CardTitle>Saúde da operação</CardTitle><CardDescription>Resumo do recorte selecionado.</CardDescription></CardHeader><CardContent><Progress value={progress} aria-label="Progresso de exemplo" /><p className="mt-2 text-xs text-muted-foreground">68% da cadência concluída</p></CardContent></Card><Alert><Activity aria-hidden="true" /><AlertTitle>Dados ao vivo</AlertTitle><AlertDescription>Eventos atualizam a operação sem recarregar a página.</AlertDescription></Alert><Alert variant="destructive"><AlertTriangle aria-hidden="true" /><AlertTitle>Falha de exemplo</AlertTitle><AlertDescription>A ação pode ser tentada novamente.</AlertDescription></Alert><div className="flex items-center gap-3"><Skeleton className="size-10 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/2" /></div></div><Button variant="outline" onClick={() => toast.success("Toast de exemplo", { description: "Ação concluída com sucesso." })}><Check aria-hidden="true" />Exibir toast</Button></section>
        <section className="space-y-3"><SectionTitle>Navegação e overlays</SectionTitle><Breadcrumb><BreadcrumbList><BreadcrumbItem><BreadcrumbLink href="/dev/ui">Checklists</BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator /><BreadcrumbItem><BreadcrumbPage>ABC1D23</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb><Tabs defaultValue="resumo"><TabsList><TabsTrigger value="resumo">Resumo</TabsTrigger><TabsTrigger value="itens">Itens</TabsTrigger></TabsList><TabsContent value="resumo" className="text-sm text-muted-foreground">Informações gerais do checklist.</TabsContent><TabsContent value="itens" className="text-sm text-muted-foreground">Respostas e evidências.</TabsContent></Tabs><div className="flex flex-wrap gap-2"><Dialog><DialogTrigger asChild><Button variant="outline">Dialog</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Confirmar ação</DialogTitle><DialogDescription>Exemplo de diálogo acessível com foco contido.</DialogDescription></DialogHeader><Button>Confirmar</Button></DialogContent></Dialog><Sheet><SheetTrigger asChild><Button variant="outline">Sheet</Button></SheetTrigger><SheetContent><SheetHeader><SheetTitle>Detalhes</SheetTitle><SheetDescription>Painel lateral de exemplo.</SheetDescription></SheetHeader></SheetContent></Sheet><Drawer><DrawerTrigger asChild><Button variant="outline">Drawer</Button></DrawerTrigger><DrawerContent><DrawerHeader><DrawerTitle>Filtros</DrawerTitle><DrawerDescription>Painel inferior de exemplo.</DrawerDescription></DrawerHeader></DrawerContent></Drawer><Popover><PopoverTrigger asChild><Button variant="outline">Popover</Button></PopoverTrigger><PopoverContent>Conteúdo contextual.</PopoverContent></Popover><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline">Menu</Button></DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem>Editar</DropdownMenuItem><DropdownMenuItem>Arquivar</DropdownMenuItem></DropdownMenuContent></DropdownMenu><Tooltip><TooltipTrigger asChild><Button size="icon" variant="outline" aria-label="Notificações de exemplo"><Bell aria-hidden="true" /></Button></TooltipTrigger><TooltipContent>Notificações</TooltipContent></Tooltip></div><Pagination><PaginationContent><PaginationItem><PaginationPrevious href="#anterior" /></PaginationItem><PaginationItem><PaginationLink href="#pagina-1" isActive>1</PaginationLink></PaginationItem><PaginationItem><PaginationNext href="#proxima" /></PaginationItem></PaginationContent></Pagination></section>
        <section className="space-y-3"><SectionTitle>Dados</SectionTitle><Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader><TableBody><TableRow><TableCell className="font-mono">ABC1D23</TableCell><TableCell><StatusBadge status="approved" /></TableCell></TableRow><TableRow><TableCell className="font-mono">XYZ9K88</TableCell><TableCell><StatusBadge status="blocked" /></TableCell></TableRow></TableBody></Table><ChartContainer config={chartConfig} className="h-48 w-full" aria-label="Checklists de segunda a quarta"><BarChart data={chartData} accessibilityLayer><XAxis dataKey="name" /><YAxis hide /><ChartTooltip content={<ChartTooltipContent />} /><Bar dataKey="total" fill="var(--color-total)" radius={4} /></BarChart></ChartContainer><ScrollArea className="h-24 rounded-md border p-3"><div className="space-y-2 text-sm">Área com rolagem.<Separator />Histórico de eventos.<Separator />Detalhes operacionais.<Separator />Mais informações.</div></ScrollArea><Command className="rounded-lg border"><CommandInput placeholder="Buscar ativo" /><CommandList><CommandEmpty>Nenhum resultado.</CommandEmpty><CommandGroup heading="Ativos"><CommandItem>ABC1D23 <ChevronRight className="ml-auto" aria-hidden="true" /></CommandItem></CommandGroup></CommandList></Command></section>
        <section className="space-y-3"><SectionTitle>Avatar, calendário e sidebar</SectionTitle><div className="flex items-center gap-3"><Avatar><AvatarFallback>TM</AvatarFallback></Avatar><span className="text-sm">Gestor da empresa</span></div><Calendar mode="single" selected={date} onSelect={setDate} className="rounded-md border" /><div className="h-56 overflow-hidden rounded-lg border"><SidebarProvider className="h-full min-h-full"><Sidebar className="relative h-full"><SidebarContent><SidebarGroup><SidebarGroupLabel>Operação</SidebarGroupLabel><SidebarGroupContent><SidebarMenu><SidebarMenuItem><SidebarMenuButton isActive><Activity aria-hidden="true" />Início</SidebarMenuButton></SidebarMenuItem><SidebarMenuItem><SidebarMenuButton><Construction aria-hidden="true" />Módulos</SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarGroupContent></SidebarGroup></SidebarContent></Sidebar></SidebarProvider></div></section>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <h3 className="border-b pb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{children}</h3>;
}
