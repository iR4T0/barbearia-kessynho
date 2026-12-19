# Senhas digitais para barbearia

Sistema web de fila por senha: o cliente retira a senha pelo celular (ou o barbeiro emite uma presencial), acompanha a posição em tempo real e é avisado quando chegar a vez. Pensado para sábados cheios. **Sem conta e sem aplicativo para o cliente.**

**Stack:** React 19 · TypeScript · Tailwind CSS 4 · Vite · Supabase (PostgreSQL, Auth, Realtime, RLS) · hospedagem na Vercel.

> Para colocar no ar, siga **[docs/PUBLICACAO.md](docs/PUBLICACAO.md)**.

---

## O que o sistema faz

**Cliente** (`/`)
- Vê o nome da barbearia, o estado da fila (aberta / pausada / não aberta / encerrada / fechado hoje), a senha atual e quantos aguardam.
- **Pegar minha senha** (nome + telefone opcional) → recebe o número, a posição, o texto “Você tem N pessoas à sua frente” e um **link individual** (`/senha/<token>`).
- A página da senha atualiza sozinha e avisa: *“Sua vez está chegando! Fique atento.”* (com 2 ou menos à frente), *“Você é o próximo!”*, **“É sua vez! Dirija-se à cadeira de atendimento.”**, *“Atendimento concluído. Obrigado pela preferência!”*. Continua funcionando se o navegador for fechado e reaberto pelo link.
- **Acompanhar fila**: painel público só com números (nenhum nome ou telefone).
- **Tempo estimado de espera** na página inicial e na senha ("cerca de 40 min"), calculado pela média dos últimos atendimentos do dia (padrão de 30 min enquanto houver menos de 2).
- **Desistir da senha** pelo próprio link (com confirmação). A vez passa para o próximo e o barbeiro vê “Cliente desistiu” no histórico.

**Tela de TV** (`/tv`, ou `/b/<slug>/tv`)
- Senha chamada em letras enormes, próximas senhas, quantos aguardam e espera para nova senha. Só números.
- Ao chamar uma senha nova: destaque piscando, som de aviso e voz dizendo “Senha N” (depois de tocar em **Ativar som e tela cheia**). Mantém a tela acesa quando o aparelho permite.

**Barbeiro** (`/admin`, login obrigatório)
- Painel com emitidas, aguardando, atendidas, canceladas e senha atual.
- Abrir fila · Adicionar cliente presencial · Chamar próximo · Iniciar atendimento · Finalizar atendimento · Pular senha (e reativar) · Cancelar senha (com motivo) · Pausar / Retomar fila · Encerrar expediente · Histórico de ações.
- Lista com número, nome, telefone (somente aqui), hora de emissão, origem (online/presencial) e status; atalho para enviar o link pelo WhatsApp.

**Regras de negócio**
- Online e presencial entram na **mesma fila, na ordem de emissão**.
- Só **sábado** por padrão (segunda a sexta e domingo bloqueados); os dias são configuráveis. Fuso `America/Sao_Paulo`.
- O barbeiro abre a fila manualmente; só então os clientes conseguem pegar senha.
- Cada sábado recomeça em **001**; pausar **não** reinicia a numeração; reabrir no mesmo dia continua de onde parou.
- Não é possível chamar outro cliente enquanto houver um atendimento em andamento.
- Pausa bloqueia novas senhas online e chamadas; o barbeiro ainda pode emitir presenciais.
- Encerrar o expediente cancela quem ainda aguardava (e é bloqueado se houver atendimento em curso).

---

## Arquitetura

```
 Celular do cliente ──┐                       ┌── Postgres (Supabase)
                      │  supabase-js (anon)   │   tabelas com RLS: ninguém lê/escreve direto
 Painel do barbeiro ──┼──────────────────────►│   funções RPC (SECURITY DEFINER) = única porta de escrita
   (login Supabase)   │   RPC + Realtime      │   queue_public_state = espelho público SEM dados pessoais
                      └───────────────────────┘
```

**Decisões principais**

1. **Toda escrita passa por funções SQL** (`issue_ticket_online`, `admin_*`). O navegador não tem `INSERT/UPDATE/DELETE` em nenhuma tabela; as regras (dia, fila aberta, limites, permissões) vivem no banco, não na tela. Um cliente mal-intencionado não consegue “manipular a fila” porque não existe caminho para isso além das funções, e cada uma valida tudo de novo.
2. **Emissão atômica**: trava de linha por fila + contador incremental + `UNIQUE(fila, número)`. Duplo clique/retry de rede não gera duas senhas (chave de idempotência por tentativa), e o mesmo telefone não pode ter duas senhas ativas.
3. **Tempo real sem vazar dados**: clientes assinam apenas `queue_public_state` (números e contagens). Os dados pessoais ficam em `tickets`, legível só pela equipe via RLS. O cliente consulta a própria senha por `get_ticket_by_token`.
4. **Token individual**: 64 caracteres hexadecimais aleatórios (≈244 bits), impossível de adivinhar. É guardado em texto claro para o barbeiro poder reenviar o link; o token só dá acesso àquela senha.
5. **Papéis**: `anon` (cliente) executa só 3 funções públicas + leitura de `queue_public_state`; `authenticated` só funciona se o usuário estiver em `barbershop_staff`. Há `REVOKE` explícito de tudo e `GRANT` apenas do necessário, inclusive para objetos futuros.
6. **Fila por dia** (`queues`: uma por barbearia por data) → numeração reinicia naturalmente a cada sábado e o histórico fica preservado.
7. **Histórico de ações** (`action_log`) — quem/quando/o quê; **nunca** registra telefone.
8. Roteador próprio (History API) em vez de biblioteca, para manter o pacote pequeno; `build` usa só `vite build` (a checagem de tipos é o script `typecheck`).

```
supabase/migrations/   0001 schema · 0002 helpers · 0003 cliente · 0004 admin · 0005 segurança/RLS · 0006 cadastro inicial
supabase/tests/        testes SQL (regras, segurança, concorrência com pgbench)
src/lib/               tipos, API (RPC), regras de alerta, formatação, rotas
src/pages/             HomePage · TicketPage · AdminLoginPage · AdminPage
src/components/        interface (cliente e admin)
tests/unit/            testes de lógica do front
tests/e2e/             teste de ponta a ponta no Chrome contra o Postgres real
docs/PUBLICACAO.md     passo a passo de publicação
```

---

## Rodando e testando

```bash
npm install
cp .env.example .env.local        # preencha com as chaves PÚBLICAS do Supabase
npm run dev
npm run typecheck                 # tsc --noEmit
npm test                          # testes de lógica (28)
npm run test:db                   # banco: PostgreSQL local descartável (precisa dos binários do Postgres e do pgbench)
bash tests/e2e/run.sh             # navegador: precisa de Playwright + Chrome + binários do Postgres (ver abaixo)
```

### O que foi testado de verdade (e onde)

| Camada | Resultado | Como |
| --- | --- | --- |
| Banco: regras e fluxo | **221 verificações OK** | PostgreSQL 16 local com as migrações reais: dias da semana e fuso (inclusive virada UTC×São Paulo), numeração 001 por sábado, pausa/retomada, chamar/iniciar/finalizar/pular/reativar/cancelar, encerrar/reabrir, limites |
| Banco: segurança | incluído nas 221 | RLS e GRANTs por papel (anon, autenticado sem equipe, equipe de outra barbearia, equipe), conjunto exato de campos devolvidos, nenhum telefone vaza, tokens inválidos |
| Banco: concorrência | incluído nas 221 | pgbench com sessões simultâneas reais: **200 emissões simultâneas → 200 números distintos e contíguos**; 30 envios idênticos → 1 senha; 30 sessões com o mesmo telefone → 1 senha + 29 recusas limpas; 50 chamadas simultâneas → exatamente 1 chamada. Testes de mutação confirmaram que remover a trava ou os `REVOKE` faz os testes falharem |
| Lógica do front | **28/28 OK** | `tsx --test` |
| Tipos | **sem erros**, **com ressalva** | `tsc --noEmit` rodou contra *stubs* mínimos de React/Supabase (o ambiente não conseguiu instalar `@types/react`/`supabase-js`). Rode `npm run typecheck` com os pacotes reais |
| Ponta a ponta | **30 passos OK** | Chrome real (Playwright), celular 390×844 e desktop, contra o Postgres real: dia bloqueado, login (errado / não-equipe / ok), abrir fila, senha online 001/002, presencial 003, alertas, “É sua vez!” **sem recarregar**, concluir, pular/reativar, cancelar, pausar/retomar (numeração segue), encerrar, link individual após reabrir, nenhum dado pessoal na fila pública, funções admin recusadas para anônimo |

### O que **não** foi testado (seja transparente com isso)

- **Build real do Vite** (`npm run build`) e **`@supabase/supabase-js` real**: o ambiente de construção não conseguiu instalar pacotes do npm. No teste de navegador, o `supabase-js` foi trocado por um *shim* que chama as mesmas funções no Postgres real, e o bundle foi gerado com esbuild + o compilador real do Tailwind 4. Ou seja: **lógica, banco, regras e interface foram exercitadas; a integração com os serviços Supabase e o build da Vercel serão validados na primeira publicação** (use o checklist de aceitação em `docs/PUBLICACAO.md`).
- **Realtime do Supabase (WebSocket)**: no teste, simulado por SSE. O código tem *fallback* de atualização a cada 20 s, ao voltar o foco e ao reconectar, então um problema de Realtime degrada para “atualiza em poucos segundos”, não para “não atualiza”.
- Testes em iPhone/Android reais (usei emulação de viewport no Chrome).
- Carga em produção e o comportamento do plano gratuito do Supabase.

O teste de navegador (`tests/e2e`) não faz parte das dependências padrão: ele usa `playwright`, um Chrome e os binários do PostgreSQL, e foi escrito para o ambiente onde o sistema foi construído (ajuste `CHROME_PATH`/`PGBIN` se necessário).

---

## Limitações conhecidas

- **Sem CAPTCHA** na emissão pública. Há proteções (limite de emissões online por minuto, limite de fila, um telefone = uma senha ativa), mas alguém determinado pode tentar encher a fila com nomes falsos usando vários aparelhos; nesse caso o barbeiro cancela as senhas. Se virar problema, o caminho recomendado é Cloudflare Turnstile validado em uma Edge Function.
- O **link individual é a credencial** da senha: quem o tiver vê aquele nome/posição.
- Notificação é **visual** (e a página atualiza sozinha). Não há push/SMS/WhatsApp automático — o painel só oferece um atalho para o barbeiro enviar o link.
- Um barbeiro por vez é o cenário testado; vários usuários na equipe funcionam, mas o teste de ponta a ponta usou um.
- O logo é um **brasão genérico** (`public/logo.svg`); troque pelo seu.

## Segurança — resumo

Supabase Auth · RLS em todas as tabelas (somente leitura para a equipe) · escrita só por funções `SECURITY DEFINER` com `search_path` fixo · validação e normalização de nome/telefone no banco · `service_role` **nunca** no front · rotas administrativas protegidas (no cliente por redirecionamento; de verdade pelo banco, que recusa qualquer usuário fora da equipe) · tokens aleatórios longos · idempotência e unicidade contra duplicidade · histórico de ações · cabeçalhos de segurança no `vercel.json`.
