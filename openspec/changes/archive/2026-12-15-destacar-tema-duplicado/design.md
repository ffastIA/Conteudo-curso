## Context

Três peças já existem e nunca foram ligadas:

1. O servidor manda o tema inteiro na recusa:
   `sseError(res, 'O tema "X" já existe no catálogo (id: Y).', { status: 409, tema: duplicata })`.
   `duplicata` é a entrada do catálogo, `id` incluído.
2. A tabela identifica cada linha: `tr.dataset.id = t.id`, tanto na renderização
   inicial quanto na linha inserida por pesquisa complementar.
3. O frontend já distingue o 409 das demais recusas e escreve a mensagem.

Falta o passo entre 1 e 3: usar o `id` que chegou.

## Goals / Non-Goals

**Goals**
- Quem pede tema duplicado vê **onde** ele está, não só que existe.
- As duas specs passam a descrever o mesmo comportamento.

**Non-Goals**
- Mudar quem decide se é duplicata, ou permitir duplicata deliberada.
- Realçar em outras recusas: nenhuma outra aponta para uma linha.

## Decisions

### Achar a linha pelo `tr[data-id]`, não pelo checkbox

Caminho direto. O `id` do tema está no `dataset` do próprio `<tr>` desde a
renderização, e a alternativa — achar o `input[data-id]` e subir com
`closest('tr')` — depende de a primeira célula continuar sendo o checkbox.

### Realce por classe CSS com remoção por tempo, não por `style` inline

A política de CSP do projeto já barra handler inline; manter o realce numa classe
(`.tema-realcado` em `public/style.css`) mantém a aparência fora do JS e deixa a
duração num lugar só. A classe é removida depois de alguns segundos, para que o
realce não vire estado permanente da linha — quem pedir dois temas duplicados
seguidos vê o segundo realçado, não os dois.

### A linha ausente não é erro

A duplicata vem do catálogo em disco; a tabela vem do catálogo renderizado. Em
teoria são o mesmo, mas basta a tela estar desatualizada para o `id` não achar
linha. Nesse caso a mensagem aparece e nada é realçado — não se troca um aviso
útil por um erro de script.

### A busca complementar pergunta pelo conteúdo, e isso fica num cenário só

`curadoria-temas` tinha dois cenários para a mesma busca: um mandando pesquisar
*"como ensinar \<tema>"*, outro pedindo conteúdo. O código pede conteúdo,
aplicações práticas e referências, e é o que deve pedir: o eixo `didatica` existe
justamente para as consultas sobre ensino, e um tema que falta no catálogo falta
como **assunto**. O cenário de "como ensinar" sai.

## Risks / Trade-offs

- **`scrollIntoView` mexe na posição da página sem o usuário pedir.** É o ponto:
  ele acabou de pedir um tema, e o resultado é aquela linha. Usamos
  `block: 'center'` para a linha não encostar na borda.
- **O realce depende de a tabela estar renderizada.** Coberto pelo caso da linha
  ausente.
- **Teste de interface é estático.** O que se prova é que o código procura a
  linha pelo `id` do evento, rola e aplica a classe, e que a classe existe no
  CSS. Que o navegador role de fato não é testável na suíte — limite declarado,
  igual ao dos demais testes de `public/app.js`.

## Migration Plan

Não há. Mudança só de interface, sem estado persistido.
