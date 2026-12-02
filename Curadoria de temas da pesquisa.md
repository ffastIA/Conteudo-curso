# Plano de implementação — Curadoria de temas da pesquisa

Nov 29, 2026 · @Someone

## Contexto e objetivo

Nova etapa de curadoria: o sistema consolida os temas das pesquisas, classifica cada um por nível e o usuário escolhe por checkbox o que entra no curso, antes do plano de ensino.

No curso JavaScript Básico, a pesquisa citou fetch/HTTP em 3 das 4 buscas e JSON em uma, mas o plano de ensino (uma chamada ao gpt-4o-mini) gerou 6 módulos sem esses temas, e nenhuma etapa seguinte os recuperou. A causa é estrutural: a pesquisa entra como texto corrido e o modelo decide sozinho o que usar, sem deixar rastro do que descartou.

Objetivos:

- Nenhum tema da pesquisa some sem que o usuário veja.
- O humano decide o escopo; o LLM propõe e classifica.
- Temas faltantes podem ser pesquisados sob demanda e entram na mesma lista.
- Cada tema aprovado é rastreável até as aulas que o cobrem.

## Novo fluxo de geração

&#91;embedded content: novo fluxo de geração · 8 etapas, 1 ponto de decisão humana\]

O fluxo pausa na curadoria: temas faltantes geram uma pesquisa extra que volta ao catálogo, e só a confirmação libera o plano de ensino.

## Etapa 1 — Extração de tópicos por pesquisa

Cada resultado de busca (c1…cN) passa por uma chamada que devolve uma lista estruturada de tópicos, com o trecho que comprova cada um.

- **Entrada:** texto da pesquisa + configuração do curso (nível, carga, pré-requisitos).
- **Saída:** JSON validado por schema (structured outputs, `strict: true`).
- **Granularidade:** um tópico = assunto que cabe em 1 a 3 aulas ("métodos de array"; não "JavaScript", não "flatMap").
- **Regra do prompt:** listar todo tópico técnico citado, mesmo que pareça fora do nível; não filtrar.
- **Modelo:** gpt-4o-mini basta (tarefa de extração); pode rodar em paralelo por pesquisa.

Schema por pesquisa:

```json
{
  "pesquisa_id": "c1",
  "topicos": [
    {
      "nome": "Requisições HTTP com fetch",
      "descricao": "GET/POST com fetch() e tratamento da resposta",
      "evidencia": "métodos HTTP (GET, POST, PUT, DELETE) via fetch()",
      "url_fonte": "https://github.com/mdn/curriculum/..."
    }
  ]
}
```

Arquivo gerado: `scr/topicos_por_pesquisa.json`.

## Etapa 2 — Consolidação e classificação de nível

Uma chamada recebe todas as listas da Etapa 1, funde sinônimos num catálogo único e classifica cada tema como básico, intermediário ou avançado em relação ao público do curso.

1. **Fusão:** "fetch()", "requisições HTTP" e "GET/POST" viram um tema, com a lista de sinônimos preservada.
2. **Frequência:** conta em quantas pesquisas o tema apareceu; serve de sinal de relevância na tela.
3. **Nível:** o prompt traz critérios fixos para evitar oscilação:
   - Básico: sintaxe e conceitos sem dependência de outros tópicos do curso.
   - Intermediário: exige 2+ tópicos básicos (ex.: fetch exige funções, objetos, callbacks).
   - Avançado: arquitetura, performance, ferramentas de build, padrões.
4. **Sugestão de inclusão:** o modelo marca `sugerido: true/false` com uma justificativa curta. Isso vira o estado inicial do checkbox, nunca uma decisão final.
5. **Validação em código:** todo tópico da Etapa 1 deve estar em exatamente um tema consolidado (campo `origens`). Tópico órfão = erro, nova tentativa.

Schema do catálogo (`scr/catalogo_temas.json`):

```json
{
  "id": "T07",
  "tema": "Requisições HTTP com fetch",
  "sinonimos": ["fetch()", "requisições HTTP", "GET/POST"],
  "fontes": ["c1", "c2", "c3"],
  "frequencia": 3,
  "nivel": "intermediario",
  "sugerido": true,
  "justificativa": "Citado em 3 de 4 pesquisas; base para páginas que consomem dados",
  "origem": "pesquisa",
  "selecionado": null
}
```

Modelo recomendado: gpt-4o (ou gpt-4.1). É uma única chamada e a qualidade da fusão define tudo o que vem depois.

## Etapa 3 — Tela de curadoria de temas

O fluxo pausa depois da Etapa 2 e abre uma tela com o catálogo. O plano de ensino só é gerado quando o usuário clica em "Confirmar temas".

Exemplo da tela com o curso JavaScript Básico (frequências e níveis ilustrativos):

| ☑ | Tema | Nível | Pesquisas | Justificativa |
| --- | --- | --- | --- | --- |
| ☑ | Variáveis e tipos de dados | Básico | 4/4 | Base da linguagem |
| ☑ | Manipulação do DOM | Básico | 4/4 | Objetivo central: páginas reativas |
| ☑ | Arrays e métodos (map, filter, reduce) | Básico | 1/4 | Necessário para listas na página |
| ☑ | Requisições HTTP com fetch | Intermediário | 3/4 | Muito citado; consumo de dados |
| ☐ | JSON | Intermediário | 1/4 | Depende de fetch |
| ☐ | Promises e async/await | Intermediário | 0/4 · adicionado | Pesquisa complementar |
| ☐ | Módulos ES e bundlers | Avançado | 1/4 | Fora do escopo de 40h |

Comportamento:

- **Checkbox por tema**, iniciado pelo campo `sugerido` (o usuário pode inverter qualquer um).
- **Selo de nível** colorido (básico/intermediário/avançado), editável por um seletor se o revisor discordar.
- **Coluna Pesquisas** mostra a frequência; ao clicar, abre as evidências e os links de cada fonte.
- **Filtros e ações em lote:** por nível; "marcar todos os básicos".
- **Alerta de descarte:** desmarcar tema com frequência ≥ 50% exibe aviso e pede motivo opcional.
- **Indicador de carga:** soma estimada de horas dos temas marcados vs. carga do curso (ex.: 46h de 40h).
- **Botões:** "Adicionar tema faltante" (Etapa 4), "Confirmar temas".

Ao confirmar, grava `selecionado`, `nivel` final e `motivo_exclusao` em `catalogo_temas.json` e registra a decisão em `revisao_log.json` (quem, quando, o que mudou da sugestão).

## Etapa 4 — Adicionar tema faltante (pesquisa complementar)

O botão "Adicionar tema faltante" abre um campo onde o usuário digita um ou mais temas (ex.: "Promises e async/await"). O sistema pesquisa só esses temas e os insere no catálogo, sem refazer tudo.

1. **Checar duplicata:** antes de pesquisar, compara o termo com nomes e sinônimos do catálogo (normalização + chamada curta ao mini). Se já existir, destaca a linha em vez de criar outra.
2. **Pesquisa focada:** uma busca (gpt-4o com web search, como as c1…c4) com consulta do tipo "como ensinar \<tema> em curso \<nível> de \<carga>h para \<público>". Resultado salvo como nova pesquisa (c5, c6…) em `pesquisa.json`.
3. **Extrair + consolidar incrementalmente:** roda a Etapa 1 só na nova pesquisa e funde os tópicos ao catálogo existente. Temas novos recebem `origem: "usuario"`; temas relacionados que a pesquisa trouxer (ex.: JSON, tratamento de erros) entram com `origem: "pesquisa"`.
4. **Voltar para a tela:** o tema pedido aparece marcado, com selo "adicionado", nível classificado e evidências da nova pesquisa. As seleções já feitas pelo usuário são preservadas.
5. **Falha ou pesquisa vazia:** o tema entra mesmo assim, com selo "sem fonte" e nível informado manualmente.

Opção secundária "Refazer pesquisa completa": reexecuta c1…cN com os temas faltantes incluidos nas consultas. Use só quando muitos temas estiverem faltando; as seleções manuais são reaplicadas por id e sinônimo.

## Etapa 5 — Plano de ensino a partir dos temas aprovados

O prompt do plano de ensino deixa de receber a pesquisa em texto corrido. Recebe a lista de temas selecionados (ids, nível, evidências) e precisa distribuí-los em módulos.

- **Saída estruturada:** cada módulo lista `temas: ["T01", "T07"]` e horas. Todo tema selecionado deve aparecer em um módulo.
- **Ordem pedagógica:** o modelo ordena por dependência (básicos antes; fetch depois de funções e objetos).
- **Checagem em código (sem LLM):**
  - Plano: tema selecionado sem módulo → nova tentativa com o erro no prompt; se persistir, alerta na tela.
  - Horas: soma dos módulos = carga do curso.
  - Aulas: o id do tema é repassado ao plano de aula e ao conteúdo; ao final, um relatório mostra temas aprovados sem aula correspondente.
- **Pesquisa por módulo:** passa a usar os sinônimos e evidências do catálogo como consulta, mantendo o foco nos temas aprovados.
- **Relatório de qualidade:** inclui a tabela tema → módulo → aulas, para a revisão humana final.

## Modelos, entregas e critérios de aceite

Modelo por etapa:

| Etapa | Modelo | Chamadas por curso |
| --- | --- | --- |
| 1. Extração por pesquisa | gpt-4o-mini | 1 por pesquisa (4 no exemplo) |
| 2. Consolidação e nível | gpt-4o / gpt-4.1 | 1 |
| 4. Pesquisa complementar | gpt-4o + web search | 1 por tema adicionado |
| 5. Plano de ensino | gpt-4o / gpt-4.1 | 1 (+ tentativas) |
| Planos de aula e conteúdo | gpt-4o-mini (sem mudança) | inalterado |

O custo extra fica concentrado em 2 a 3 chamadas maiores por curso; o volume (aulas) continua no mini.

Entregas sugeridas, em ordem:

1. Schemas JSON + Etapa 1 e 2 gerando `catalogo_temas.json` (sem tela, só arquivo).
2. Etapa 5 lendo o catálogo + checagem de cobertura em código.
3. Tela de curadoria com checkboxes, níveis e confirmação.
4. Pesquisa complementar (Adicionar tema faltante).
5. Rastreio tema → aula no relatório de qualidade.

Critérios de aceite (teste com o curso JavaScript Básico):

- [ ] O catálogo contém fetch/HTTP e JSON, com fontes c1–c3.
- [ ] Todo tópico extraído aparece em exatamente um tema consolidado.
- [ ] Desmarcar um tema citado em ≥ 50% das pesquisas exibe alerta.
- [ ] Adicionar "Promises e async/await" cria pesquisa c5 e o tema volta à tela marcado e classificado.
- [ ] Todo tema marcado aparece em um módulo do plano e em ao menos uma aula.
- [ ] A decisão do revisor fica registrada em `revisao_log.json`.

Pergunta em aberto: qual é a stack da tela atual do sistema (web, desktop)? Ela define como implementar a pausa do fluxo entre as Etapas 2 e 5.
