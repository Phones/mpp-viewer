"""API HTTP: recebe um arquivo de projeto e responde com o XML do MS Project.

Quando o frontend já foi compilado (``frontend/dist``), ele é servido no mesmo
endereço, então um único processo roda a aplicação inteira.
"""

import logging
import os
import tempfile
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from . import converter

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "100"))
FRONTEND_DIST = Path(os.environ.get("FRONTEND_DIST", Path(__file__).resolve().parents[2] / "frontend" / "dist"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Inicia a JVM do conversor quando a aplicação sobe.

    Args:
        _: A aplicação FastAPI (não utilizada).

    Yields:
        Nada; o controle volta ao FastAPI enquanto a aplicação está no ar.
    """
    converter.start()
    yield


app = FastAPI(title="Cronograma", lifespan=lifespan)


@app.exception_handler(converter.ConversionError)
async def conversion_error(_: Request, exc: converter.ConversionError):
    """Transforma um ``ConversionError`` em resposta JSON.

    Args:
        _: A requisição que causou o erro (não utilizada).
        exc: O erro de conversão.

    Returns:
        Resposta com ``{"detail": mensagem}`` e o status HTTP do erro.
    """
    return JSONResponse({"detail": exc.message}, status_code=exc.status)


@app.get("/api/health")
def health():
    """Informa se o conversor está pronto.

    Returns:
        O estado do conversor (veja ``converter.status``).
    """
    return converter.status()


@app.post("/api/convert")
def convert(file: UploadFile = File(...)):
    """Converte o arquivo enviado para XML MSPDI.

    O arquivo é gravado numa pasta temporária, apagada ao final da requisição.

    Args:
        file: Arquivo de projeto enviado no campo ``file`` do formulário.

    Returns:
        O XML MSPDI com o tipo ``application/xml``.

    Raises:
        ConversionError: Se o arquivo estiver vazio (400), passar do limite de
            ``MAX_UPLOAD_MB`` (413) ou não puder ser convertido.
    """
    suffix = Path(file.filename or "").suffix.lower() or ".mpp"
    limit = MAX_UPLOAD_MB * 1024 * 1024
    with tempfile.TemporaryDirectory(prefix="mpp-viewer-") as tmp:
        source = Path(tmp) / f"input{suffix}"
        size = 0
        with source.open("wb") as out:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise converter.ConversionError(f"O arquivo passa do limite de {MAX_UPLOAD_MB} MB.", 413)
                out.write(chunk)
        if size == 0:
            raise converter.ConversionError("O arquivo enviado está vazio.", 400)
        xml = converter.to_mspdi(source)
    return Response(content=xml, media_type="application/xml")


if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
