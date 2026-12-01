"""Converte arquivos de projeto para o XML do MS Project (MSPDI).

A conversão usa o MPXJ, uma biblioteca Java executada pelo JPype. A JVM é
iniciada uma única vez por processo e compartilhada entre as requisições.
"""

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

_UNSUPPORTED = (
    "Formato de arquivo não reconhecido. Envie um .mpp do MS Project "
    "(ou .xml, .mpx, .xer e outros formatos suportados pelo MPXJ)."
)


class ConversionError(Exception):
    """Erro de conversão com mensagem para o usuário e status HTTP.

    Attributes:
        message: Mensagem em português exibida ao usuário.
        status: Código de status HTTP da resposta.
    """

    def __init__(self, message: str, status: int = 422):
        """Cria o erro.

        Args:
            message: Mensagem em português exibida ao usuário.
            status: Código de status HTTP da resposta. O padrão é 422.
        """
        super().__init__(message)
        self.message = message
        self.status = status


def mpxj_version() -> str | None:
    """Retorna a versão instalada do pacote Python do MPXJ.

    Returns:
        A versão do pacote, ou ``None`` se ele não estiver instalado.
    """
    try:
        return version("mpxj")
    except PackageNotFoundError:
        return None


def status() -> dict:
    """Informa se o conversor está pronto para uso.

    Returns:
        Dicionário com ``ready`` (JVM iniciada), ``error`` (motivo da falha,
        se houver) e ``mpxj`` (versão do MPXJ).
    """
    return {"ready": _ready, "error": _error, "mpxj": mpxj_version()}


def start() -> None:
    """Inicia a JVM uma única vez.

    Falhas não são propagadas: o motivo fica registrado para que a API possa
    explicá-lo ao usuário (via ``status``) em vez de derrubar o servidor. A
    variável de ambiente ``JVM_ARGS`` permite passar opções para a JVM.
    """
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
            log.info("JVM started (MPXJ %s)", mpxj_version())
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
    """Carrega a primeira classe Java encontrada entre os nomes informados.

    Args:
        *names: Nomes completos de classes Java, em ordem de preferência.

    Returns:
        A classe Java carregada pelo JPype.

    Raises:
        ConversionError: Se nenhuma das classes existir na versão instalada
            do MPXJ.
    """
    import jpype

    for name in names:
        try:
            return jpype.JClass(name)
        except Exception:
            continue  # class not found under this package name
    raise ConversionError("Versão do MPXJ incompatível.", 500)


def to_mspdi(path: Path) -> bytes:
    """Converte um arquivo de projeto para MSPDI.

    O XML gerado é gravado na mesma pasta do arquivo de entrada, que deve ser
    uma pasta temporária descartada pelo chamador.

    Args:
        path: Caminho do arquivo a converter (``.mpp``, ``.mpx``, ``.xer`` ou
            outro formato lido pelo MPXJ).

    Returns:
        O conteúdo do XML MSPDI gerado.

    Raises:
        ConversionError: Se o conversor não estiver disponível (503), o
            formato não for reconhecido (415), o arquivo estiver protegido por
            senha ou corrompido (422) ou a gravação do XML falhar (500).
    """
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
            raise ConversionError(
                "O arquivo está protegido por senha. Remova a senha no MS Project e tente novamente."
            ) from e
        if "unsupported" in message.lower() or "not recognized" in message.lower():
            raise ConversionError(_UNSUPPORTED, 415) from e
        log.exception("Failed to read %s", path.name)
        raise ConversionError(f"Não foi possível ler o arquivo: {message}") from e

    if project is None:
        raise ConversionError(_UNSUPPORTED, 415)

    out = path.with_name("converted.xml")
    try:
        writer.write(project, str(out))
    except Exception as e:
        log.exception("Failed to write MSPDI XML")
        raise ConversionError(f"Não foi possível converter o arquivo: {e}", 500) from e
    return out.read_bytes()
