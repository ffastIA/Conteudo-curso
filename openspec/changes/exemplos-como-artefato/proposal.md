# Exemplos como artefato, controlados pelo criador do curso

## Why

O material produzido hoje **não tem exemplo nenhum** no sentido que importa. Na
linha de base (`docs/baseline/capcut/`, 3 aulas, 7.713 palavras), a subseção
`### Exemplos práticos` existe com 165 palavras de analogia em prosa — "o CapCut
pode ser comparado a uma caixa de ferramentas criativas" — e **zero** blocos
cercados. Numa aula de programação o instrutor precisa de um algoritmo que o
aluno acompanhe; numa de culinária, de uma receita. Nenhum dos dois é produzido.

Pior: o sistema trabalha **contra** o exemplo.

1. `contarPalavras` divide por espaço em branco. Um algoritmo de 12 linhas conta
   33 palavras; duas frases de prosa contam 49.
2. Abaixo de 80% da meta a seção é marcada `curta`, e `expandirSecaoSkill` a
   devolve ao modelo pedindo "mais explicação dos princípios". Uma seção rica em
   exemplo é classificada como pobre e **reescrita com prosa**.
3. Nada verifica que o exemplo existe. `verificarCompletude` confere
   truncamento, seções ausentes, síntese no fim, bloco aberto, cauda solta e
   contagem de palavras — nunca o exemplo.

Quantos exemplos cada objetivo pede é julgamento de domínio: o criador do curso
tem, um parâmetro global não tem como ter. Mas a decisão precisa chegar ao
sistema como **número**, não como frase: o projeto já fracassou confiando em
instrução livre de escopo — `orientacoesRegras` (`skills.js:99`) existe porque
"termine com uma dica" era executado uma vez por seção.

## What Changes

- Controle na Etapa 5: escolha única de **escopo** (por objetivo ou por aula) e
  menu de **quantidade** (0 a 3, padrão 1).
- O artefato ganha delimitador contável: `#### Exemplo N`, agnóstico de domínio.
- A contagem de palavras que decide `curta` passa a ignorar os artefatos.
- O orçamento de saída passa a incluir a parcela de exemplos, preservando a
  invariante de que nenhuma chamada pede mais do que cabe.
- `verificarCompletude` compara exemplos presentes com declarados.
- No escopo "por aula", o roteiro distribui e a máquina confere a soma; a
  retentativa guiada já existente realimenta o modelo quando diverge.

## Impact

- Specs: `sectioned-lesson-generation`, `content-generation`
- Código: `conteudo-secoes.js`, `skills.js`, `server.js`, `public/index.html`,
  `public/app.js`
- Configuração: `.env.example` (`PALAVRAS_POR_EXEMPLO`), `PROJECT.md §3.4`
- **Sem rota nova**: `POST /api/orientacoes` é estendido, evitando mexer nas
  contagens de endpoints que `tests/unit/docs-sincronizadas.test.js` audita.
- **Quantidade 0 preserva o comportamento atual**: a subseção em prosa continua,
  só não há artefatos numerados. Quem não tocar no controle não vê diferença.
- Acopla dois parâmetros: com `PALAVRAS_MAX_POR_OBJETIVO=6000`, escolher 3
  exemplos reduz a meta de prosa em ~1,5% (de 6.000 para 5.911), porque a soma
  passa a disputar o mesmo teto de 7.111 palavras por chamada.
- `custo.js` usa perfil fixo de 4.100 tokens de saída por aula; a estimativa
  deriva até ser recalibrada com um curso gerado sob as regras novas.
