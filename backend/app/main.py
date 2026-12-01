"""HTTP API: receives a project file and answers with MS Project XML.

When the frontend has been built (frontend/dist), it is served from the same
address, so a single process runs the whole app.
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
    converter.start()
    yield


app = FastAPI(title="Cronograma", lifespan=lifespan)


@app.exception_handler(converter.ConversionError)
async def conversion_error(_: Request, exc: converter.ConversionError):
    return JSONResponse({"detail": exc.message}, status_code=exc.status)


@app.get("/api/health")
def health():
    return converter.status()


@app.post("/api/convert")
def convert(file: UploadFile = File(...)):
    suffix = Path(file.filename or "").suffix.lower() or ".mpp"
    limit = MAX_UPLOAD_MB * 1024 * 1024
    with tempfile.TemporaryDirectory(prefix="cronograma-") as tmp:
        source = Path(tmp) / f"entrada{suffix}"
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
