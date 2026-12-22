# Publicação — passo a passo

Tempo estimado: 20–30 minutos. Você vai precisar de uma conta no **Supabase** (banco + login + tempo real) e de uma conta na **Vercel** (hospedagem do site). Os dois têm plano gratuito.

> Nada disto foi executado por mim em um projeto Supabase/Vercel real (o ambiente em que o sistema foi construído não tinha acesso a eles). Os scripts SQL foram testados em um PostgreSQL local; o passo a passo abaixo é o caminho que você deve seguir e conferir em cada etapa.

---

## 1. Criar o projeto no Supabase

1. Em <https://supabase.com> → **New project**.
2. Região: **South America (São Paulo)** — menor latência para os clientes.
3. Guarde a senha do banco em um gerenciador de senhas (você não precisará dela no site).

## 2. Aplicar o banco de dados

No painel do projeto → **SQL Editor** → **New query**. Cole e execute, **nesta ordem, um arquivo por vez**, o conteúdo de:

1. `supabase/migrations/0001_schema.sql` — tabelas, índices, restrições
2. `supabase/migrations/0002_helpers.sql` — funções auxiliares e gatilhos
3. `supabase/migrations/0003_customer_functions.sql` — emissão de senha e consulta pública
4. `supabase/migrations/0004_admin_functions.sql` — ações do barbeiro
5. `supabase/migrations/0005_security.sql` — RLS, permissões e Realtime
6. `supabase/migrations/0006_bootstrap.sql` — função de cadastro inicial
7. `supabase/migrations/0007_wait_estimate_and_withdraw.sql` — tempo estimado de espera e desistência pelo cliente
8. `supabase/migrations/0008_shop_public_info.sql`: endereço, WhatsApp, Instagram e horário na página inicial
9. `supabase/migrations/0009_start_number_and_no_show.sql`: número inicial da senha e "perdeu a vez, vai para o fim"
10. `supabase/migrations/0010_change_next_number.sql`: mudar a próxima senha ou renumerar as de hoje com a fila aberta
11. `supabase/migrations/0011_barber_settings.sql`: ajustes do barbeiro (dias da fila, limite de senhas pelo celular, horário para parar, informações da página)
12. `supabase/migrations/0012_daily_notice.sql`: recado do dia do barbeiro (página do cliente, senha e TV)
13. `supabase/migrations/0013_tv_music.sql`: música do YouTube na TV (link nos Ajustes)
14. `supabase/migrations/0014_tv_music_control.sql`: controle de música da TV pelo painel (busca no YouTube, fila, pular, volume)
15. `supabase/migrations/0015_recall_and_services.sql`: chamar de novo, tabela de preços e serviço na senha
16. `supabase/migrations/0016_tv_radio.sql`: rádio do YouTube na TV (o YouTube sugere as próximas)
17. `supabase/migrations/0017_tv_remote.sql`: controle remoto da TV (código da TV, pesquisar música e chamar senha pelo controle) e nome de quem foi chamado na TV
18. `supabase/migrations/0018_wait_calibration.sql`: tempo de espera calibrado (conta da chamada até finalizar, mediana dos últimos 12 cortes, desconta quem já está na cadeira)
19. `supabase/migrations/0019_tv_no_show.sql`: "Não veio" pelo controle da TV; "Chamar próximo" sem ninguém esperando só finaliza quem estava na cadeira
20. `supabase/migrations/0020_admin_advance.sql`: painel com um botão só ("Chamar próximo" finaliza quem está na cadeira; "Não veio") e primeiro nome das próximas na TV
21. `supabase/migrations/0021_google_review.sql`: link de avaliação do Google nos Ajustes, na senha depois do corte e na TV
22. `supabase/migrations/0022_multiple_tickets.sql`: mesmo telefone pode pegar senha para outra pessoa (filho, amigo), até 4 ativas
23. `supabase/migrations/0023_call_sound.sql`: som da chamada na TV (ligar, tipo, volume) nos Ajustes

Cada um deve terminar com **Success. No rows returned**. Se algum der erro, **pare** e não execute os seguintes.

## 3. Fechar o cadastro público de usuários (importante)

**Authentication → Sign In / Providers** (o nome do menu pode variar um pouco): desative **“Allow new users to sign up”**.
Assim ninguém consegue criar conta sozinho. Mesmo que conseguisse, o painel exige que o usuário esteja na tabela da equipe (`barbershop_staff`) — esta é uma segunda barreira.

## 4. Criar o usuário do barbeiro

**Authentication → Users → Add user → Create new user**

- E-mail do barbeiro
- Uma senha **forte e exclusiva** (não reutilize)
- Marque **Auto Confirm User**

## 5. Cadastrar a barbearia

De volta ao **SQL Editor**, rode (troque os três valores):

```sql
select public.bootstrap_barbershop(
  'Nome da Barbearia',      -- aparece para os clientes
  'nome-da-barbearia',      -- slug: minúsculas, números e hífens
  'email-do-barbeiro@exemplo.com'   -- o mesmo e-mail do passo 4
);
```

Isso cria a barbearia, as configurações padrão, a agenda (**somente sábado ativo**) e vincula o usuário como dono.

Logo própria (opcional): informe uma URL pública de imagem como 4º argumento, ou depois:

```sql
update public.barbershops set logo_url = 'https://.../logo.png' where slug = 'nome-da-barbearia';
```

Sem logo, o sistema usa um brasão genérico de tesoura (`public/logo.svg`) — substitua o arquivo se preferir.

## 6. Conferir o tempo real

Rode no SQL Editor:

```sql
select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1;
```

Devem aparecer `queue_public_state`, `queues` e `tickets`. (A migração 0005 já faz isso; se faltar alguma, o site continua funcionando por atualização automática a cada 20 s, mas sem o efeito “instantâneo”.)

## 7. Copiar as chaves públicas

**Project Settings → API**:

- **Project URL** → `VITE_SUPABASE_URL`
- Chave **anon / publishable** → `VITE_SUPABASE_ANON_KEY`

> ⚠️ **Nunca** use a chave `service_role` no site nem em variáveis `VITE_*`. Ela ignora todas as proteções do banco.

## 8. Rodar no seu computador (opcional, recomendado antes de publicar)

```bash
npm install
cp .env.example .env.local     # edite com os 3 valores
npm run dev                    # http://localhost:5173
```

`VITE_DEFAULT_SHOP_SLUG` = o slug do passo 5.

> Fora de sábado o sistema **bloqueia a abertura da fila de propósito**. Para testar em outro dia, ative temporariamente o dia de hoje (e **desfaça depois**):
>
> ```sql
> update public.operating_days
>    set is_active = true
>  where weekday = extract(dow from (now() at time zone 'America/Sao_Paulo'))::int
>    and barbershop_id = (select id from public.barbershops where slug = 'nome-da-barbearia');
> -- depois do teste, volte ao normal (só sábado):
> update public.operating_days set is_active = (weekday = 6)
>  where barbershop_id = (select id from public.barbershops where slug = 'nome-da-barbearia');
> ```

## 9. Publicar na Vercel

1. Envie o projeto para um repositório no GitHub (o `.gitignore` já exclui `.env*` e `node_modules`).
2. Em <https://vercel.com> → **Add New → Project** → importe o repositório. Framework: **Vite** (detectado; `vercel.json` já define build e reescrita de rotas).
3. Em **Environment Variables**, cadastre as 3 variáveis do `.env.example`.
4. **Deploy**.
5. Supabase → **Authentication → URL Configuration**: coloque a URL da Vercel em **Site URL**.

## 10. Teste de aceitação em produção (faça uma vez, num sábado ou ativando o dia como no passo 8)

- [ ] Abrir `https://SEU-SITE/admin` → pede login; entrar com o barbeiro.
- [ ] **Abrir fila**.
- [ ] No celular, abrir `https://SEU-SITE/` → **Pegar minha senha** → vem `001`.
- [ ] No painel: **Adicionar cliente presencial** → vem `002`.
- [ ] **Chamar próximo** → o celular mostra **“É sua vez!”** sem recarregar.
- [ ] **Iniciar** e **Finalizar atendimento** → celular mostra “Atendimento concluído.”
- [ ] Fechar o navegador do celular e reabrir o link da senha → continua funcionando.
- [ ] **Encerrar expediente**.

## 11. Compartilhar

- Link dos clientes: `https://SEU-SITE/` (abre direto a sua barbearia).
- Link do barbeiro: `https://SEU-SITE/admin` — **não divulgue**; salve nos favoritos do celular do barbeiro.
- Tela da TV: `https://SEU-SITE/tv` — abra no navegador da TV ou de um computador ligado a ela e toque em **Ativar som e tela cheia** (o navegador só libera som depois de um toque). Mostra só números, nunca nomes.
- Sugestão de mensagem para o WhatsApp:

  > ✂️ *Nome da Barbearia* — pegue sua senha pelo celular e acompanhe a fila de onde estiver, sem ficar esperando na porta: https://SEU-SITE/

- Dica: imprima um QR Code desse link e cole na vitrine.

---

## Operação do dia a dia

| Quero… | Como |
| --- | --- |
| Mudar os dias de atendimento | `update public.operating_days set is_active = true where weekday = 5 and barbershop_id = (select id from public.barbershops where slug = '…');` (0=domingo … 6=sábado) |
| Alertar com mais antecedência | `update public.barbershop_settings set alert_threshold = 3 where barbershop_id = (select id from public.barbershops where slug = '…');` (1–10) |
| Mudar o tempo médio usado na estimativa (antes de haver 2 atendimentos no dia) | `update public.barbershop_settings set default_service_minutes = 40 where barbershop_id = (select id from public.barbershops where slug = '…');` (5–180, padrão 30) |
| Limitar a fila | `… set max_waiting = 40 …` (1–500, padrão 60) |
| Adicionar outro barbeiro | Criar o usuário em Authentication → Users e rodar `insert into public.barbershop_staff (barbershop_id, user_id, role) values ((select id from public.barbershops where slug='…'), '<uuid do usuário>', 'barber');` |
| Ver o histórico de ações | No painel, bloco **Histórico de ações** |
| Trocar a senha do barbeiro | Authentication → Users |

## Pontos de atenção

- **Projetos gratuitos do Supabase podem ser pausados após um período sem atividade.** Como a fila é usada aos sábados, confira a política atual do seu plano e, se necessário, abra o painel numa sexta-feira à noite ou considere um plano pago.
- Quem tem o link individual de uma senha vê aquela senha (nome e posição). Por isso o link tem 64 caracteres aleatórios — não compartilhe em grupos públicos.
- O telefone informado aparece **somente** no painel do barbeiro.
- Quando o dia termina, a fila antiga é encerrada automaticamente na próxima vez que o painel for aberto (quem estava em atendimento vira “concluído”, os demais “cancelados”).
