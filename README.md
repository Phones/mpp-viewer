# MPP Viewer — visualizador de arquivos do MS Project

Abre arquivos `.mpp` do Microsoft Project no navegador e mostra o cronograma **com a hierarquia completa** (fases, subtarefas, marcos), gráfico de Gantt, filtros e edições básicas. Exporta para **Excel mantendo os níveis** (linhas agrupadas com +/−) e para **XML que reabre no MS Project**.

## Funcionalidades

- **Hierarquia**: tabela em árvore com EDT, recolher/expandir fases, "mostrar até o nível N".
- **Gantt**: barras com progresso, tarefas resumo, marcos, dependências, linha de hoje, fins de semana e feriados do calendário do projeto, zoom (dia / semana / mês / trimestre / ajustar à tela), destaque do caminho crítico.
- **Filtros**: busca (nome, EDT ou responsável, ignorando acentos), status (não iniciada, em andamento, concluída, atrasada), responsável, período, só marcos, só tarefas críticas. As fases "pai" das tarefas encontradas continuam aparecendo, então a hierarquia não se perde.
- **Edição**: nome, início, término, duração, % concluída, marco, responsáveis, predecessoras e notas; adicionar, excluir, recuar/avançar nível e mover tarefas. Arrastar barras no Gantt para mover ou mudar a duração. As tarefas resumo são recalculadas automaticamente. Desfazer/refazer.
- **Exportação**:
  - **Excel (.xlsx)**: nome indentado por nível, resumos em negrito e agrupamento de linhas do Excel (botões 1, 2, 3 e +/−). Se houver filtro ativo, exporta só o que está filtrado.
  - **XML do MS Project**: contém todas as alterações. No Project: *Arquivo › Abrir* e selecione o `.xml` (depois é só salvar como `.mpp`).
- A sessão fica salva no navegador: se fechar a aba, dá para continuar de onde parou.

## Como rodar

```bash
git clone https://github.com/Phones/mpp-viewer.git
cd mpp-viewer
```

### Opção 1 — Docker (mais simples)

```bash
docker compose up --build
```

Abra <http://localhost:8081>.

### Opção 2 — sem Docker

Pré-requisitos: **Node 20+**, **Python 3.10+** e **Java 8+** (o leitor de `.mpp` roda em Java).

```bash
# Ubuntu / WSL
sudo apt install -y openjdk-17-jre-headless python3-venv
```

**Backend** (converte `.mpp` → XML):

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8081
```

Confira em <http://localhost:8081/api/health> — deve aparecer `"ready": true`.

**Frontend** (em outro terminal):

```bash
cd frontend
npm install
npm run dev
```

Abra <http://localhost:5173>. O Vite repassa as chamadas `/api` para o backend na porta 8081.

**Tudo em um processo só** (sem o servidor do Vite): rode `npm run build` dentro de `frontend/` e depois só o `uvicorn` — ele passa a servir o site em <http://localhost:8081>.

> Arquivos `.xml` salvos pelo Project (*Salvar como › XML*) abrem direto no navegador, mesmo sem o backend.

## Como usar

| Ação | Como |
| --- | --- |
| Abrir arquivo | Arraste o `.mpp` para a tela inicial ou use **Abrir** |
| Selecionar / navegar | Clique na linha, ou setas ↑ ↓ |
| Recolher / expandir fase | Clique na seta ao lado do nome, ou ← → |
| Editar uma célula | Duplo clique em nome, duração, início, término ou % |
| Renomear | F2 |
| Detalhes da tarefa | Enter, duplo clique na linha ou no ícone ao passar o mouse |
| Nova tarefa | Botão **Tarefa** ou Insert |
| Recuar / avançar nível | Alt+Shift+← / Alt+Shift+→ |
| Mover tarefa | Alt+Shift+↑ / Alt+Shift+↓ |
| Excluir | Delete (dá para desfazer pelo aviso que aparece) |
| Desfazer / refazer | Ctrl+Z / Ctrl+Y |
| Buscar | Ctrl+F |
| Mover / redimensionar no Gantt | Arraste a barra / arraste a borda direita |

## Como funciona e limitações

- O `.mpp` é um formato fechado da Microsoft. Ele é lido pelo [MPXJ](https://www.mpxj.org/) (biblioteca Java) no backend, que o converte para o XML oficial do Project (MSPDI). O frontend trabalha só com esse XML.
- O navegador **não grava `.mpp`** (nenhuma biblioteca livre grava). Por isso a volta para o Project é pelo XML, que o Project abre normalmente.
- O XML exportado é o arquivo original com as alterações aplicadas: linhas de base, campos personalizados e calendários são preservados.
- Datas respeitam o calendário do projeto (dias úteis e feriados cadastrados como datas). Exceções recorrentes (ex.: "todo dia 25/12") não entram nos cálculos feitos no navegador.
- Mudar o início de uma tarefa grava a restrição *Não iniciar antes de* no XML — o mesmo que o Project faz quando você arrasta uma barra.
- O app não reagenda as sucessoras automaticamente; ao abrir o XML, o Project recalcula o cronograma.
- Status "Atrasada" = término já passou e a tarefa não está 100% concluída.

## Estrutura

```
backend/            API (FastAPI) que usa o MPXJ para converter .mpp → XML
frontend/
  public/exemplo.xml    projeto de exemplo ("Abrir projeto de exemplo")
  src/lib/              leitura e gravação do XML, calendário, hierarquia, filtros, Excel
  src/state/            estado da aplicação (Zustand)
  src/components/       interface (tabela, Gantt, painel de detalhes, barra de ferramentas)
Dockerfile, docker-compose.yml
```

## Testes e qualidade de código

```bash
cd frontend
npm test
```

No backend, o [ruff](https://docs.astral.sh/ruff/) formata e verifica o código Python (inclusive as docstrings, no estilo Google):

```bash
cd backend
make install   # dependências + ruff
make format    # formata o código
make lint      # só verifica, sem alterar nada
```

## Licença

Distribuído sob a [GNU General Public License v3.0](LICENSE) ou posterior.
