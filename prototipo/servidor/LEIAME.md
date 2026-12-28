# Piloto na Cloudflare

- Endereço: https://escala-gm-piloto.pietrodienstmann.workers.dev
- Worker: `escala-gm-piloto` · Banco D1: `escala-gm-piloto`
- Login: nome + senha. A senha do segredo `SENHA` do Worker entra como **escalante**. Cookie assinado com o segredo `SEGREDO`.

## Perfis de acesso

| Perfil | Vê | Pode mudar |
|---|---|---|
| Escalante (senha `SENHA`) | tudo | tudo |
| Inspetor de serviço | a folha dos dias finalizados: anteriores e até 10 dias adiante | nada |
| Logística | viaturas; a folha de hoje até 10 dias adiante, se finalizada | só as viaturas (QAP/FA) |
| Reserva de armamento | a folha de hoje até 10 dias adiante, se finalizada | nada |

O escalante define uma senha por setor em **Ajustes → Acessos** (mínimo 6 caracteres). O servidor guarda só o hash
(PBKDF2, tabela `acessos`) e confere as permissões em cada gravação; quem só visualiza não recebe controle de HE,
requerimentos nem o texto de atestados e licenças (do controle, só quais dias foram finalizados). Enquanto o escalante não
finaliza o dia, quem só visualiza vê um aviso no lugar da folha. Trocar a senha de um setor desconecta quem usava a antiga (em até 1 min).
Em Ajustes também há "ver como…", para o escalante conferir a tela de cada perfil.

## Trocar a senha

No app: nome no canto superior direito → **Trocar a senha**. Ali também se liga o "esqueci a senha": um Apps Script na conta
Google da própria pessoa manda o link para o Gmail dela (o app mostra o código e os passos). A senha trocada pelo app fica como
hash em `acessos` e vale no lugar do segredo `SENHA`; se o `SENHA` for mudado na Cloudflare depois, volta a valer o de lá.

Sem acesso ao app nem ao e-mail: Painel da Cloudflare → Workers e Pages → `escala-gm-piloto` → Configurações → Variáveis e segredos → `SENHA` → editar.
Ou: `echo -n 'nova-senha' | npx wrangler secret put SENHA`.
Para derrubar todas as sessões abertas, troque também o `SEGREDO`.

## Publicar de novo

```bash
cd prototipo/servidor
npm install
CLOUDFLARE_API_TOKEN=... npm run deploy        # gera a página e publica o Worker
```

Mudança de estrutura do banco: edite `schema.sql` e aplique com
`npx wrangler d1 execute DB --remote --file schema.sql` (nunca dentro de uma requisição).

## Rodar localmente

```bash
printf 'SENHA="teste"\nSEGREDO="qualquer-texto-longo"\n' > .dev.vars
npm run dev      # http://127.0.0.1:8787, banco D1 local
```

## Como os dados são salvos

- `registros`: GMs e lançamentos (um JSON por linha).
- `docs`: postos, seções, equipes, configurações e cadastro de REQ.
- `meta.revisao`: número da revisão + id do último comando. Cada alteração envia a revisão que a tela conhece;
  se outra pessoa salvou antes, o banco recusa (409) e a tela recarrega a versão nova.
- `eventos`: histórico de quem alterou o quê. Triggers impedem alterar ou apagar.
