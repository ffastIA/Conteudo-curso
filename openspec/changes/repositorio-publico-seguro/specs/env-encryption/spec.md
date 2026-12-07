# Spec Delta

## MODIFIED Requirements

### Requirement: Script de criptografia do .env
O sistema SHALL fornecer um script CLI `scripts/env-crypto.js` com três subcomandos: `encrypt`, `decrypt` e `keygen`, usando exclusivamente módulos nativos do Node.js (`node:crypto`, `node:fs`, `node:path`, `node:child_process`).

#### Scenario: Encrypt bem-sucedido
- **WHEN** o operador executa `node scripts/env-crypto.js encrypt` com `.env` e `.env.key` presentes
- **THEN** o arquivo `.env.encrypted` é criado (ou sobrescrito) com formato JSON `{ v, salt, iv, tag, data }` em base64, usando AES-256-GCM com chave derivada via PBKDF2 (100.000 iterações, SHA-256)

#### Scenario: Decrypt para stdout
- **WHEN** o operador executa `node scripts/env-crypto.js decrypt` com `.env.encrypted` e `.env.key` presentes
- **THEN** o conteúdo original do `.env` é impresso na stdout sem gravar nada em disco

#### Scenario: Keygen gera passphrase segura com permissão restrita
- **WHEN** o operador executa `node scripts/env-crypto.js keygen`
- **THEN** uma passphrase de 32 bytes aleatórios em base64url é gravada em `.env.key` com modo `0600`, e o operador é orientado a transportá-la por gerenciador de senhas compartilhado ou entrega presencial, com WhatsApp, e-mail, Slack e Teams nomeados como proibidos

#### Scenario: Arquivos ausentes produzem erro claro
- **WHEN** o operador executa `encrypt` sem `.env` ou `decrypt` sem `.env.encrypted`
- **THEN** o script imprime mensagem de erro descritiva na stderr e encerra com código de saída 1

#### Scenario: Aviso se algum arquivo de segredo estiver rastreado pelo git
- **WHEN** `encrypt` ou `keygen` detecta, via `git ls-files`, que `.env`, `.env.key` ou `.env.encrypted` é rastreado pelo git
- **THEN** imprime na stderr, para cada arquivo encontrado, um aviso nomeando o arquivo e o comando de correção (`git rm --cached <arquivo>`) antes de prosseguir

---

### Requirement: Atualização do .gitignore
O `.gitignore` SHALL incluir `.env`, `.env.key` e `.env.encrypted`, porque o repositório é público e ciphertext versionado é ciphertext publicado para sempre.

#### Scenario: Os três arquivos são ignorados pelo git
- **WHEN** o operador executa `git check-ignore .env .env.key .env.encrypted`
- **THEN** os três são reportados como ignorados

#### Scenario: Ciphertext deixa de ser rastreado
- **WHEN** o `.env.encrypted` é retirado do índice com `git rm --cached .env.encrypted`
- **THEN** o arquivo permanece em disco e deixa de aparecer em `git ls-files`

---

### Requirement: Documentação do fluxo de deploy no .env.example
O `.env.example` SHALL conter uma seção explicando o fluxo de setup em nova máquina, deixando explícito que o `.env.encrypted` não é commitado e nomeando os canais de transporte aceitos e proibidos.

#### Scenario: Operador consulta .env.example em máquina nova
- **WHEN** o operador lê `.env.example` ao configurar uma nova máquina
- **THEN** encontra as instruções: (1) clonar o repositório, (2) receber `.env.encrypted` e `.env.key` por canal seguro e colocá-los na raiz, (3) `node server.js` descriptografa automaticamente no startup

#### Scenario: Canal de transporte é nomeado
- **WHEN** o operador procura no `.env.example` como enviar os arquivos de segredo para outra máquina
- **THEN** encontra gerenciador de senhas compartilhado e entrega presencial como aceitos, e WhatsApp, e-mail, Slack e Teams explicitamente proibidos, com a razão (a mensagem fica no histórico do serviço)
