// Inventário das telas do site, tirado do sistema em execução: para cada tela, o título, os
// textos de ajuda, as abas, os botões, as colunas das tabelas e os rótulos dos campos, mais uma
// imagem. Serve de base (e de prova) para o manual de uso em docs/cliente/.
//
// Uso (na raiz do repositório), com o site no ar:
//   BASE=http://localhost:5173 DEMO_EMAIL=admin@transnorte.demo DEMO_PASSWORD='...' \
//     node scripts/docs/inventario_telas.mjs
//
// Só navega e abre diálogos de "Novo/Nova/Adicionar"; não envia nenhum formulário. Grava
// docs/cliente/imagens/*.png e docs/cliente/inventario-telas.json. Precisa do Chrome instalado e
// das dependências do site (pnpm install).
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(path.join(ROOT, 'apps', 'web') + path.sep);
const { chromium } = require('@playwright/test');

const BASE = process.env.BASE || 'http://localhost:5173';
const EMAIL = process.env.DEMO_EMAIL;
const PASSWORD = process.env.DEMO_PASSWORD;
if (!EMAIL || !PASSWORD) { console.error('Defina DEMO_EMAIL e DEMO_PASSWORD.'); process.exit(2); }

const OUT_IMG = path.join(ROOT, 'docs', 'cliente', 'imagens');
const OUT_JSON = path.join(ROOT, 'docs', 'cliente', 'inventario-telas.json');
await fs.mkdir(OUT_IMG, { recursive: true });

// Telas com login, na ordem do menu (docs/tecnica/referencia/telas.md). `open`: botão que abre um
// diálogo ou formulário sem gravar nada; `detail`: como abrir o detalhe de um item da lista.
const SCREENS = [
  { id: 'inicio', route: '/' },
  { id: 'indicadores', route: '/indicadores' },
  { id: 'gestao-diaria', route: '/modulos/gestao-diaria', detail: { button: /Detalhar O/ } },
  { id: 'aquisicao-de-pecas', route: '/modulos/aquisicoes' },
  { id: 'almoxarifado', route: '/modulos/almoxarifado' },
  { id: 'dados-da-operacao', route: '/checklists', detail: { row: true } },
  { id: 'visao-historica', route: '/modulos/visao-historica' },
  { id: 'orquestrador', route: '/modulos/orquestrador', open: /^Novo Robô$/ },
  { id: 'portal-distribuidor', route: '/modulos/portal-distribuidor' },
  { id: 'servicos', route: '/modulos/servicos', open: /^Nova O\.?S/, detail: { button: /Detalhar O/ } },
  { id: 'ativos', route: '/veiculos', detail: { row: true } },
  { id: 'nao-conformidades', route: '/nao-conformidades' },
  { id: 'alertas', route: '/alertas' },
  { id: 'alertas-regras', route: '/alertas/regras' },
  { id: 'preventiva', route: '/modulos/preventiva' },
  { id: 'pecas', route: '/modulos/pecas' },
  { id: 'financeiro', route: '/modulos/financeiro' },
  { id: 'assistente-de-dados', route: '/modulos/ia-inspecao' },
  { id: 'dados-operacao-modulo', route: '/modulos/dados-operacao' },
  { id: 'cadastros-avancados', route: '/modulos/cadastros-avancados' },
  { id: 'configuracoes', route: '/configuracoes' },
  { id: 'formularios', route: '/cadastros/templates', open: /^Novo formulário$/ },
  { id: 'filiais', route: '/cadastros/unidades' },
  { id: 'usuarios', route: '/cadastros/usuarios' },
  { id: 'central-de-controle', route: '/configuracoes/controle' },
  { id: 'config-ordem-de-servico', route: '/configuracoes/ordem-de-servico' },
  { id: 'config-lista-de-servicos', route: '/configuracoes/lista-de-servicos' },
  { id: 'config-condicoes-de-pagamento', route: '/configuracoes/condicoes-de-pagamento' },
  { id: 'config-almoxarifado', route: '/configuracoes/almoxarifado' },
  { id: 'config-aquisicao', route: '/configuracoes/aquisicao' },
  { id: 'config-manutencao-externa', route: '/configuracoes/manutencao-externa' },
  { id: 'config-integracoes', route: '/configuracoes/integracoes' },
  { id: 'config-notificacoes', route: '/configuracoes/notificacoes' },
  { id: 'config-aparencia', route: '/configuracoes/marca' },
  { id: 'config-retencao', route: '/configuracoes/retencao' },
  { id: 'config-auditoria', route: '/configuracoes/auditoria' },
  { id: 'config-segundo-fator', route: '/configuracoes/budget-2fa' },
  { id: 'config-login-unico', route: '/configuracoes/sso' },
  { id: 'ajuda', route: '/ajuda' },
];

const clean = (list) => [...new Set(list.map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 140))];

async function describe(scope) {
  const texts = async (selector) => clean(await scope.locator(selector).allInnerTexts().catch(() => []));
  return {
    titulos: await texts('h1, h2, h3'),
    abas: await texts('[role=tab]'),
    botoes: await texts('button:visible, a[role=button]:visible'),
    colunas: await texts('thead th, [role=columnheader]'),
    campos: await texts('label'),
    avisos: clean((await texts('p')).filter((t) => t.length > 25)).slice(0, 12),
  };
}

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR', deviceScaleFactor: 1 });
await context.addInitScript(() => { try { localStorage.setItem('kxfleet:theme', 'light'); } catch { /* sem armazenamento */ } });
const page = await context.newPage();
page.setDefaultTimeout(8000);

const closeTour = async () => {
  for (const name of ['Pular treinamento', 'Pular', 'Fechar treinamento', 'Agora não']) {
    const b = page.getByRole('button', { name, exact: true }).first();
    if (await b.isVisible().catch(() => false)) { await b.click().catch(() => {}); await page.waitForTimeout(250); }
  }
};
const shot = async (name) => { await page.screenshot({ path: path.join(OUT_IMG, `${name}.png`) }); };

await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
await shot('entrada');
const inventory = [{ id: 'entrada', rota: '/login', ...(await describe(page.locator('body'))) }];
await page.getByLabel(/e-?mail/i).first().fill(EMAIL);
await page.getByLabel(/senha/i).first().fill(PASSWORD);
await page.getByRole('button', { name: /entrar/i }).first().click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
await page.waitForTimeout(1200);

const menu = clean(await page.locator('aside a, nav a').allInnerTexts().catch(() => []));

for (const screen of SCREENS) {
  const entry = { id: screen.id, rota: screen.route };
  try {
    await page.goto(BASE + screen.route, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.waitForTimeout(900);
    await closeTour();
    if (new URL(page.url()).pathname.startsWith('/login')) throw new Error('sessão perdida');
    const main = page.locator('main').first();
    Object.assign(entry, await describe(main));
    await shot(screen.id);

    if (screen.open) {
      const opener = main.getByRole('button', { name: screen.open }).first();
      if (await opener.isVisible().catch(() => false)) {
        await opener.click(); await page.waitForTimeout(1000);
        const dialog = page.getByRole('dialog').first();
        const target = (await dialog.isVisible().catch(() => false)) ? dialog : main;
        entry.novo = await describe(target);
        await shot(`${screen.id}--novo`);
        await page.keyboard.press('Escape'); await page.waitForTimeout(300);
        await page.goto(BASE + screen.route, { waitUntil: 'networkidle' }).catch(() => {});
        await closeTour();
      }
    }
    if (screen.detail) {
      const trigger = screen.detail.button
        ? main.getByRole('button', { name: screen.detail.button }).first()
        : main.locator('tbody tr').first();
      if (await trigger.isVisible().catch(() => false)) {
        await trigger.click(); await page.waitForTimeout(1600);
        const dialog = page.getByRole('dialog').first();
        const target = (await dialog.isVisible().catch(() => false)) ? dialog : page.locator('main').first();
        entry.detalhe = { rota: new URL(page.url()).pathname, ...(await describe(target)) };
        await shot(`${screen.id}--detalhe`);
        await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      }
    }
    console.log('ok   ', screen.route);
  } catch (error) {
    entry.erro = String(error.message).split('\n')[0];
    console.log('FALHA', screen.route, '->', entry.erro);
  }
  inventory.push(entry);
}

await browser.close();
const result = { base: BASE, conta: EMAIL, geradoEm: new Date().toISOString(), menu, telas: inventory };
await fs.writeFile(OUT_JSON, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(`${inventory.length} telas em ${path.relative(ROOT, OUT_JSON)}; imagens em ${path.relative(ROOT, OUT_IMG)}`);
