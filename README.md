# OneView 1.1 — versão compatível sem módulo nativo SQLite

Esta versão substitui `better-sqlite3` por um pequeno armazenamento JSON local (`data/videos.json`). Isso evita compilação de módulos nativos e corrige a falha observada com Node.js 26 no Windows.

## Requisitos
- Node.js 20 ou superior
- npm

## Instalação no Windows PowerShell
Abra o PowerShell dentro desta pasta do projeto e execute:

```powershell
npm.cmd install
npm.cmd start
```

Acesse `http://localhost:3000`.

Se ainda existir uma instalação incompleta anterior, apague `node_modules` e `package-lock.json` antes de rodar `npm.cmd install` novamente.

## Configuração
Copie `.env.example` para `.env`. Defina uma senha forte em `ADMIN_PASSWORD` e um `SESSION_SECRET` aleatório com pelo menos 32 caracteres. Reinicie o servidor após alterar `.env`.

## Regras
- Link aleatório e privado.
- Expira 24 horas após o upload.
- Primeiro navegador a iniciar a reprodução reserva a sessão.
- Ao terminar normalmente, o servidor marca o link como consumido e apaga o vídeo.
- Arquivos expirados são removidos pela rotina de limpeza.
- Suporte a HTTP Range para o player.

## Atenção: versão inicial
O arquivo JSON é adequado para testes e uso pequeno em uma única instância Node. Não é banco de dados para alto volume, nem deve ser compartilhado entre múltiplos processos/servidores. Para produção, recomendo migrar para PostgreSQL ou um serviço de armazenamento com controle transacional.

Não é DRM: gravação de tela, captura do fluxo e manipulação do navegador continuam possíveis. O navegador informa o evento de término; uma pessoa pode tentar avançar até o final. Sem DRM não há garantia absoluta de impedir cópia.
