# Gerador de Conteúdo Educacional

Leia `PROJECT.md` antes de qualquer mudança — é o guia canônico
(arquitetura §3, modelos de dados §4, catálogo de skills §5, padrões de
código §8, gaps priorizados §9, non-goals §10).

## Comandos
- `npm test` — suíte Jest (deve ficar verde antes e depois de qualquer mudança)
- `npm run test:coverage` — cobertura com gate de 70% de linhas
- `npm run dev` — sobe em http://localhost:3000 (requer `.env`, ver `.env.example`).
  **É este o comando para usar o sistema e gerar curso.** Equivale a
  `node server.js`, também disponível como `npm start`.
- `npm run dev:watch` — o mesmo **com recarga automática**, só para desenvolver
  código de servidor. **Nunca gere curso por aqui**: sob `--watch` as rotas
  geradoras recusam iniciar (escotilha: `PERMITIR_GERACAO_SOB_WATCH=1`).
  O `--watch` reinicia o processo a cada toque em `server.js` ou em qualquer
  módulo que ele `require`, inclusive um toque do OneDrive sincronizando a
  pasta. No meio de uma geração isso mata a sessão (que vive só em memória) e
  derruba o SSE com "Erro de conexão com o servidor". No Windows o filho morre
  sem sinal e sem evento `exit`: não escreve nada em `falhas.log`, então a queda
  parece um crash sem rastro.
  O nome com `:watch` existe porque a guarda sozinha não bastou: em 10/12/2026 o
  log mostrava 37 subidas seguidas sob recarga automática e nenhuma sem ela —
  `npm run dev` era o comando que o dedo digita, e era o único que não gerava
  curso. Agora o comando óbvio é o seguro, e a recarga se pede por extenso.
- `npm run lint:docs` — confere os comentários JSDoc (deve terminar sem avisos)
- `npm run docs` — regenera o catálogo de prompts e o site da documentação
  (`docs/api`, ou a pasta que `DOCS_API_DIR` indicar — útil quando o repositório
  vive dentro de uma pasta sincronizada: o site é gerado, não versionado, e tem
  milhares de arquivos);
  `npm run docs:ver` abre o site em http://localhost:4000

## Regras que sempre se aplicam (resumo do PROJECT.md §8/§10)
- Nenhuma dependência npm nova sem aprovação explícita.
- Toda operação assíncrona nova usa SSE (nunca polling/WebSockets).
- Toda etapa geradora persiste `.txt` + `.docx` e injeta o contexto
  pedagógico via `pedagCtxBlock(...)`.
- Commits em português.
- Non-goals permanentes: códigos BNCC específicos, certificação oficial,
  PPC regulado (SENAI/SENAC/MEC), multi-tenancy/autenticação, WebSockets.

## Segredos (o repositório é público)
- Nada de segredo, caminho pessoal, nome de cliente ou dado de curso em
  arquivo versionado — inclusive em comentário, exemplo, spec ou plano.
- `.env`, `.env.key` e `.env.encrypted` **nunca** são commitados. Ciphertext
  versionado é ciphertext publicado: o histórico não se apaga.
- Chave de integração removida do produto é **revogada no provedor**, não só
  apagada do `.env`.
- Script de uso único com caminho de máquina hardcoded não entra no repo.

## Documentação (obrigatória em todo código novo ou alterado)
- Ao terminar qualquer mudança de código, use a skill `finalizar-mudanca`
  (ou `/finalizar-mudanca`): ela roda `npm run lint:docs`, `npm run docs` e
  `npm test` e só dá a tarefa por concluída com tudo verde.
- Toda função, skill ou constante exportada nova ou alterada leva comentário JSDoc
  em português: descrição (o quê e por quê), `@param`, `@returns` e `@example`
  quando ajudar. Ao mudar a assinatura ou o comportamento, atualize o comentário.
- Arquivo novo começa com um bloco `@module` descrevendo o seu papel.
- Skill nova em `skills.js`: inclua-a em um grupo de `GRUPOS` em
  `scripts/gerar-catalogo-prompts.js` (senão ela cai em "Outros prompts").
- Ao terminar uma mudança, rode `npm run docs` e inclua
  `docs/tutoriais/catalogo-de-prompts.md` no commit. O teste
  `tests/unit/documentacao.test.js` falha se faltar comentário ou se o catálogo
  estiver desatualizado; o hook de pre-commit (`.githooks/pre-commit`) faz o mesmo.

## Mudanças de funcionalidade
Propostas via workflow OpenSpec (`openspec/`) — ver PROJECT.md §11.
