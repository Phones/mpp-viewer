"""Converts project files to MS Project XML (MSPDI) using MPXJ, a Java library run through JPype."""

import logging
import os
import shlex
import threading
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path

log = logging.getLogger(__name__)

_lock = threading.Lock()
_ready = False
_error: str | None = None


class ConversionError(Exception):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.message = message
        self.status = status


def mpxj_version() -> str | None:
    try:
        return version("mpxj")
    except PackageNotFoundError:
        return None


def status() -> dict:
    return {"ready": _ready, "error": _error, "mpxj": mpxj_version()}


def start() -> None:
    """Starts the JVM once. Failures are recorded so the API can explain them instead of crashing."""
    global _ready, _error
    with _lock:
        if _ready:
            return
        try:
            import jpype
            import mpxj  # noqa: F401  (puts the MPXJ jars on the classpath)

            if not jpype.isJVMStarted():
                jpype.startJVM(*shlex.split(os.environ.get("JVM_ARGS", "")), convertStrings=False)
            _ready, _error = True, None
            log.info("JVM iniciada (MPXJ %s)", mpxj_version())
        except ImportError as e:
            _error = f"Dependências Python ausentes ({e.name}). Rode: pip install -r requirements.txt"
        except Exception as e:  # JVMNotFoundException and friends
            if "JVMNotFound" in type(e).__name__ or "No JVM" in str(e):
                _error = (
                    "Java não encontrado. Instale o Java 11 ou mais novo "
                    "(ex.: sudo apt install openjdk-17-jre-headless) ou defina JAVA_HOME."
                )
            else:
                _error = f"Não foi possível iniciar o Java: {e}"
        if _error:
            log.error(_error)


def _jclass(*names: str):
    import jpype

    for name in names:
        try:
            return jpype.JClass(name)
        except Exception:
            continue  # class not found under this package name
    raise ConversionError("Versão do MPXJ incompatível.", 500)


def to_mspdi(path: Path) -> bytes:
    if not _ready:
        start()
    if not _ready:
        raise ConversionError(_error or "Conversor indisponível.", 503)

    # MPXJ 14 moved from net.sf.mpxj to org.mpxj; support both.
    reader = _jclass("org.mpxj.reader.UniversalProjectReader", "net.sf.mpxj.reader.UniversalProjectReader")()
    writer = _jclass("org.mpxj.mspdi.MSPDIWriter", "net.sf.mpxj.mspdi.MSPDIWriter")()

    try:
        project = reader.read(str(path))
    except Exception as e:
        message = str(e)
        if "password" in message.lower():
            raise ConversionError("O arquivo está protegido por senha. Remova a senha no MS Project e tente novamente.")
        if "unsupported" in message.lower() or "not recognized" in message.lower():
            raise ConversionError(_UNSUPPORTED, 415)
        log.exception("Falha ao ler %s", path.name)
        raise ConversionError(f"Não foi possível ler o arquivo: {message}")

    if project is None:
        raise ConversionError(_UNSUPPORTED, 415)

    out = path.with_name("convertido.xml")
    try:
        writer.write(project, str(out))
    except Exception as e:
        log.exception("Falha ao gerar XML")
        raise ConversionError(f"Não foi possível converter o arquivo: {e}", 500)
    return out.read_bytes()


_UNSUPPORTED = (
    "Formato de arquivo não reconhecido. Envie um .mpp do MS Project "
    "(ou .xml, .mpx, .xer e outros formatos suportados pelo MPXJ)."
)
