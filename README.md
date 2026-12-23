# Gibimania

Leitor de quadrinhos para celular (PDF, CBR e CBZ) com zoom no balão, e um site de admin que organiza a biblioteca externa a partir de links do Telegram.

- **App** (`leitor/`): biblioteca do aparelho, biblioteca externa ou as duas juntas. Vira APK pelo GitHub Actions e também abre no navegador em `/app/`.
- **Site** (`server/`): `/admin/` para organizar prateleiras, `/api/catalogo` que o app lê.
- O servidor guarda só link, título, descrição e capa, em `dados/`. O arquivo é baixado para uma pasta temporária para tirar a capa e apagado em seguida.

## 1. Subir o site (VPS Windows)

Use o instalador: extraia `Gibimania-Instalador-Windows.zip`, abra `INSTALAR.bat` e responda às perguntas. Ele traz o próprio Node, inicia com o Windows e cria o "Painel Gibimania" para manutenção. Para atualizar, rode o INSTALAR da versão nova.

Para gerar o instalador depois de mudar o código: `npm ci && npm run build && npm run pacote-windows` (em Linux ou no GitHub Actions).

Sem instalador (Linux ou manual): Node 22+, `npm ci --omit=dev`, copie `.env.example` para `.env`, defina `ADMIN_SENHA` e rode `npm start`.

O celular precisa alcançar o endereço da VPS. O ideal é um domínio com HTTPS na frente (proxy reverso para a porta do site): sem HTTPS, a senha do admin passa sem criptografia, e a versão de navegador não instala nem funciona sem internet.

## 2. Vincular o Telegram

No admin, toque em "Vincular Telegram" e siga os passos. Você precisa do `api_id` e do `api_hash` de https://my.telegram.org (API development tools), uma única vez. A sessão fica em `dados/telegram.json` e dá acesso à conta: não compartilhe.

Sem a vinculação, o site só lê canais públicos, com a miniatura no lugar da primeira página, quando existir.

O admin de fora da VPS usa `https://IP:PORT_ADMIN/admin/` com certificado próprio, em `dados/tls/`. Para usar um certificado de verdade, troque `chave.pem` e `certificado.pem` nessa pasta e reinicie.

## 3. Gerar o APK

1. Crie um repositório no GitHub e envie todos os arquivos, inclusive a pasta `.github`.
2. Em Settings > Secrets and variables > Actions:
   - Secrets: `KEYSTORE_BASE64` e `KEYSTORE_PASSWORD` (vieram separados deste projeto).
   - O endereço do site fica em `leitor/config.js` (fonte única do APK). A variável `SERVIDOR_URL`, se existir, tem prioridade.
3. A cada envio para `main`, o APK sai em Releases > apk-latest > `Gibimania.apk`.

Sem os dois segredos o APK também é gerado, mas cada um com uma assinatura diferente: para atualizar seria preciso desinstalar, e isso apaga a biblioteca do aparelho.

## Como funciona no celular

- Item da biblioteca externa: "Baixar no Telegram" abre a mensagem. Depois de baixar, toque no arquivo e escolha Gibimania. O app reconhece o arquivo pelo nome e tamanho e usa a capa e o título do site.
- Prateleiras de mesmo nome nas duas bibliotecas aparecem como uma só quando os dois filtros estão ligados.
- Pastas podem ter subpastas. No admin, digite `Histórias Brasileiras/Curupira` para criar as duas de uma vez.
- Toque em um quadro (cena) amplia o quadro; toque no topo da tela mostra os controles.
- Toque no balão amplia; toque em outro balão troca; toque fora fecha. Segurar o dedo ou usar a pinça dá zoom livre.

## Desenvolvimento

`npm ci`, `npm test`, `npm run build` (monta `server/public/app`). Depois de mudar algo em `leitor/`, rode o build. Cópia de segurança: a pasta `dados/`.
