# Spec Delta

## MODIFIED Requirements

### Requirement: Pastas de projeto validadas
`/api/carregar-projeto` e `pastaProjeto` SHALL validar a pasta escolhida por
`validarPastaProjeto` e SHALL registrar no log o caminho aceito.

São aceitos **seis** casos, cada um por um motivo que SHALL permanecer escrito aqui
— uma lista mais curta que esta parece um relaxamento indevido e convida a apertar
a validação, e apertá-la quebra reconfiguração, criação de pasta e projeto legado:

1. **A pasta já configurada no projeto atual.** Sem isso, reconfigurar o mesmo
   projeto era recusado porque o projeto estava lá. Vale só em `/api/config`, que
   conhece a pasta anterior.
2. **Pasta inexistente.** `/api/config` a cria logo depois de validar; recusá-la
   obrigaria o usuário a criá-la à mão antes. Em `/api/carregar-projeto` este caso
   não chega ao validador: a rota já respondeu 404 antes.
3. **Pasta com `scr/projeto.json`.** O caso central: é um projeto.
4. **Pasta cujo `scr/` tem `projeto.json.corrompido-*.bak`.** O carregamento
   preserva o `projeto.json` ilegível com esse nome; a pasta continua sendo um
   projeto, e recusá-la trancaria o usuário para fora do que acabou de abrir.
5. **Pasta dentro de `saídas/`** (ou a própria). É onde moram os projetos legados,
   que por definição não têm `projeto.json`.
6. **Pasta vazia**, sendo que um `scr/` **vazio** não conta como conteúdo: quem o
   criou foi o próprio sistema ao abrir a pasta. Sem esse desconto, o sistema
   recusava a pasta que ele mesmo tinha sujado, e só restava apagar o `scr/` à mão.
   Um `scr/` **com** arquivos continua contando: pasta com conteúdo desconhecido e
   sem `projeto.json` exige decisão de quem usa, não adivinhação nossa.

Nenhuma operação de **leitura** SHALL criar `scr/` — é a leitura que sujava a pasta
que a validação depois recusava.

A recusa SHALL usar a mensagem "A pasta não está vazia e não é um projeto existente
(falta scr/projeto.json). Escolha uma pasta vazia ou a pasta de um projeto.", e
SHALL ser status 400 com `{ error }`: estas são rotas JSON, não SSE.

Além dessa validação, `POST /api/config` SHALL recusar caminho que contenha `..` e
caminho que aponte para o diretório da aplicação ou para dentro dele, e SHALL
recusar pasta sem permissão de escrita.

#### Scenario: Pasta arbitrária
- **WHEN** o caminho aponta para uma pasta não vazia, fora de `saídas/`, sem `scr/projeto.json` nem `.bak` de corrompido
- **THEN** a resposta é 400 com a mensagem de pasta não vazia

#### Scenario: Reconfigurar o mesmo projeto
- **WHEN** `POST /api/config` recebe a pasta que já é a do projeto atual
- **THEN** a pasta é aceita, mesmo tendo conteúdo

#### Scenario: Pasta que ainda não existe
- **WHEN** `POST /api/config` recebe o caminho de uma pasta inexistente
- **THEN** a pasta é aceita e criada em seguida

#### Scenario: Pasta com projeto.json preservado como .bak
- **WHEN** o `scr/` da pasta tem `projeto.json.corrompido-<data>.bak` e nenhum `projeto.json`
- **THEN** a pasta é aceita

#### Scenario: Pasta de projeto legado em saídas/
- **WHEN** o caminho aponta para uma pasta dentro de `saídas/`, com `.txt` e sem `projeto.json`
- **THEN** a pasta é aceita

#### Scenario: Pasta com scr/ não vazio e sem projeto.json
- **WHEN** o `scr/` tem arquivos mas nenhum `projeto.json` nem `.bak` de corrompido, fora de `saídas/`
- **THEN** a resposta é 400: o conteúdo é desconhecido e a decisão é de quem usa

#### Scenario: Caminho para o diretório da aplicação
- **WHEN** `POST /api/config` recebe um caminho que aponta para o diretório da aplicação ou para dentro dele
- **THEN** a resposta é 400, sem chegar à validação de conteúdo da pasta

#### Scenario: Pasta com apenas um `scr/` vazio
- **WHEN** o caminho aponta para uma pasta cujo único conteúdo é um `scr/` vazio
- **THEN** a pasta é aceita

#### Scenario: Leitura de projeto em pasta vazia
- **WHEN** `/api/carregar-projeto` aponta para uma pasta vazia
- **THEN** a pasta continua vazia depois da requisição
