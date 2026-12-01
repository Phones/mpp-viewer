# Python backend tasks. Uses .venv when it exists, otherwise the python3 on PATH.
VENV ?= .venv
PYTHON ?= $(if $(wildcard $(VENV)/bin/python),$(VENV)/bin/python,python3)

.PHONY: help install format lint run

help: ## Lista os comandos disponíveis
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  make %-8s %s\n", $$1, $$2}'

install: ## Instala as dependências, incluindo as de desenvolvimento (ruff)
	$(PYTHON) -m pip install -r requirements-dev.txt

format: ## Formata o código e organiza os imports com o ruff
	$(PYTHON) -m ruff check --select I --fix .
	$(PYTHON) -m ruff format .

lint: ## Verifica estilo, erros e docstrings sem alterar arquivos
	$(PYTHON) -m ruff check .
	$(PYTHON) -m ruff format --check .

run: ## Sobe a API em modo de desenvolvimento na porta 8081
	$(PYTHON) -m uvicorn app.main:app --reload --port 8081
