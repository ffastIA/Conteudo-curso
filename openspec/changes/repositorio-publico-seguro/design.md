## Contexto

O repositório é público desde antes desta change. A auditoria de 2026-12-07
verificou o histórico e encontrou o essencial em ordem: `.env` e `.env.key`
**nunca** foram commitados, a pasta `saídas/` (conteúdo de curso de clientes)
nunca foi commitada, e só há dois binários no histórico, ambos intencionais.

O que não estava em ordem era o `.env.encrypted` e os restos das etapas
removidas em `6a2470d`.

## Decisão: rotação em vez de reescrita de histórico

O instinto diante de "segredo no histórico público" é `git filter-repo`. Aqui
seria a escolha errada.

O que está no histórico é **ciphertext**, não texto em claro. Ele só tem valor
para quem tiver a passphrase, que nunca foi commitada. Rotacionar as
credenciais e gerar passphrase nova torna as seis versões publicadas
inservíveis — sem reescrever nada, sem quebrar clones, sem invalidar
referências de commit em documentação e specs arquivadas.

Reescrever o histórico resolveria o mesmo problema com um custo muito maior e
um efeito colateral garantido: todo clone e todo fork existente passaria a
divergir.

**Consequência:** a rotação é pré-requisito, não opcional. Enquanto as chaves
antigas forem válidas, tirar o arquivo do git é cosmético — o ciphertext já
publicado continua abrível pela passphrase atual.

## Decisão: o `.env.encrypted` sai do git, o `env-crypto.js` fica

Poderiam ter saído os dois. A criptografia do `.env` continua resolvendo um
problema real — levar segredos para outra máquina sem digitá-los de novo — e
resolve bem. O que não funciona num repositório público é o **canal de
distribuição** escolhido na change original: o git.

Então muda o canal, não a ferramenta. O `.env.encrypted` e o `.env.key` passam
a viajar juntos por gerenciador de senhas compartilhado ou entrega presencial.

Isso tem um custo honesto: o fluxo "git pull e pronto" acabou. A máquina nova
agora precisa receber dois arquivos por fora. Em troca, nenhuma versão futura
do ciphertext fica publicada para sempre.

## Decisão: a detecção de arquivo rastreado cobre os três arquivos

O `warnIfKeyTracked` já existia e olhava só para o `.env.key`. Era coerente com
o desenho antigo, em que o `.env.encrypted` **devia** estar no git.

Com a regra nova, os três arquivos têm o mesmo status, e o aviso passa a listar
qualquer um deles que apareça no índice — com o comando de correção na própria
mensagem. O nome da função foi mantido para não espalhar a mudança; o que
mudou foi a lista.

## Decisão: `keygen` grava com modo 0600

Defesa em profundidade barata. Em Windows — onde o projeto roda hoje — o modo é
ignorado pelo sistema, e por isso o JSDoc e a mensagem do comando dizem isso em
vez de dar falsa segurança. Em Linux e macOS (onde um deploy futuro pode
acontecer) ele evita que a passphrase fique legível para outros usuários da
máquina.

## Decisão: aposentar as specs em vez de arquivá-las como change

As cinco capacidades não foram "concluídas" — foram **removidas do produto**. A
spec de uma capacidade que não existe mais é pior do que nenhuma spec: ela
afirma comportamento que ninguém pode verificar, e `openspec validate --specs`
continua passando, porque validade estrutural não tem como saber que o código
sumiu.

Por isso o delta é `## REMOVED Requirements` e o `.openspec.yaml` declara
`retire_capabilities: true` — a sincronia apaga os `spec.md` em vez de deixar
uma seção `## Requirements` vazia.

O histórico das capacidades não se perde: as changes que as criaram continuam
em `openspec/changes/archive/`.

## Decisão: o que NÃO foi removido

Três itens pareciam lixo e não são:

- **`Implementacoes231016.pdf`** — citado por `docs/governanca-de-custo.md` e
  por três proposals arquivadas. É fonte, não resíduo.
- **`Curadoria de temas da pesquisa.md`** — entrou deliberadamente em `1f78c4b`.
- **`docs/baseline/capcut/*`** — baseline de regressão gerada por
  `scripts/gerar-baseline.js`, usada para comparar saídas entre versões.

E um que parecia problema e é desenho: `/api/carregar-projeto` aceita qualquer
pasta que o usuário escolher. Num aplicativo local-first que grava na pasta do
curso, essa é a funcionalidade — e `validarPastaProjeto` já faz a checagem que
cabe fazer.
