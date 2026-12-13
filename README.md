# Rodas no tabuleiro

Jogo de lógica: posicione rodas de carro no tabuleiro de forma que cada linha, cada coluna e cada região colorida tenha exatamente 1 roda, sem que duas rodas encostem uma na outra (nem na diagonal).

- 40 níveis, de 5×5 até 10×10, cada um com solução única
- Toque: ✕ → roda → vazio; arraste para marcar vários ✕
- Desfazer, dica e limpar (com confirmação)
- Animação de carro entre os níveis e comemoração ao concluir
- Ranking geral com os 9 tempos mais rápidos de cada nível (melhor tempo de cada jogador) e festa especial ao bater o recorde

## Rodar

Precisa de Node.js 18 ou mais novo. Não há dependências obrigatórias.

```bash
npm start
```

Abra http://localhost:3000. A porta pode ser trocada com a variável `PORT`.

## Ranking

Por padrão o ranking fica em `data/scores.json` (criado automaticamente).

Para usar MySQL, instale o pacote (`npm install`) e defina as variáveis:

```
DB_HOST=...
DB_PORT=3306
DB_USER=...
DB_PASSWORD=...
DB_NAME=...
```

A tabela `rodas_scores` é criada sozinha na primeira execução. Se o MySQL não conectar, o servidor volta para o arquivo JSON e avisa no log.

O servidor só aceita um tempo se as posições das rodas enviadas forem a solução correta do nível.

## API

- `GET /api/records` — recorde de cada nível
- `GET /api/ranking/:nivel?player=<id>` — 9 melhores tempos do nível
- `POST /api/score` — `{ player, name, level, time, cats }`

## Hospedagem (Hostinger, app Node.js)

1. Envie o repositório (ou conecte o GitHub) no painel de apps Node.js.
2. Arquivo de entrada: `server.js`. Comando de início: `npm start`.
3. Opcional: defina as variáveis `DB_*` acima para usar o MySQL da hospedagem.
