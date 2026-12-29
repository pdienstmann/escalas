# Bateria de testes

```bash
cd prototipo
npm test                              # tudo: regras, telas e servidor (cerca de 1 minuto)
node testes/rodar.mjs quadro g2       # só alguns
DETALHE=1 node testes/rodar.mjs g2    # mostra cada verificação
```

Precisa do Playwright com o Chromium. O teste do servidor também precisa de `npm install` em `prototipo/servidor`; sem isso ele avisa que foi pulado.

| Arquivo | O que confere |
| --- | --- |
| `*.test.mjs` (na pasta de cima) | regras de cálculo e lançamento por texto |
| `abas` | todas as abas e menus no computador e no celular, ficha, folha impressa, ajustes, desfazer |
| `quadro` | edição no quadro, menus, furos, arrastar, posto fechado, aviso do dia |
| `efeitos` | cada opção dos menus, do arrastar e do cartão, em 12 situações de serviço: muda a escala de verdade, desfaz e refaz exato, ninguém em dois lugares |
| `virada` | app aberto de um dia para o outro: “hoje” anda sozinho sem interromper quem trabalha; outros perfis mudam de folha às 7h |
| `simples` | topo do quadro em uma linha (pendências, próximo passo, ⋯), Resumo da semana em diante, frase da ficha |
| `lancamentos` | férias, folgas, trocas, atestados, cursos: lançar, mudar de dia, excluir, e a escala voltando ao normal |
| `hora-extra` | chamar, aceitar, recusar, calendário e horas dia a dia |
| `ferias-he` | férias longas no mês pesando na sugestão de hora extra |
| `busca-chamados` | digitar só o nome na barra e ver os chamados |
| `inscricoes` | montar a página de inscrições, regras, visão do GM, pôr e tirar gente |
| `finalizar` | escala finalizada pede confirmação para editar; o que cada setor vê |
| `padroes` | GM, posto, seção e lotação, sem mexer nos dias que já passaram |
| `habilitacoes` | criar, renomear e excluir habilitação; preferência ou exigência nas sugestões; pergunta antes de pôr quem não tem; operação que pede habilitados |
| `operacao` | Operações: criar, editar, mover (menu e arrastar), repetir, excluir, papel de cada GM, e o que a folha e os outros setores mostram |
| `viaturas` | QAP/FA, reserva, cadastro e exclusão |
| `g2` | escolher postos, dispensar e avisar viaturas |
| `servidor` | login, permissão de cada setor, gravação, duas pessoas ao mesmo tempo, histórico |

Os testes usam só o exemplo fictício, com o relógio parado em 26/11/2026. O do servidor cria um banco local vazio e apaga no fim: nada toca o sistema real. **Nunca coloque nomes ou dados reais aqui.**

Para criar um teste novo, copie um arquivo pequeno (como `viaturas.cjs`): `rodar.mjs` pega sozinho todo `.cjs` desta pasta.
