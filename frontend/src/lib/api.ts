const SERVER_DOWN =
  'Não foi possível falar com o servidor de conversão, necessário para abrir arquivos .mpp. ' +
  'Verifique se o backend está rodando (veja o README) ou, no MS Project, use "Salvar como > XML" e abra o .xml aqui.'

/** Sends a project file to the backend, which converts it to MS Project XML using MPXJ. */
export async function convertOnServer(file: File): Promise<string> {
  const body = new FormData()
  body.append('file', file)
  let res: Response
  try {
    res = await fetch('/api/convert', { method: 'POST', body })
  } catch {
    throw new Error(SERVER_DOWN)
  }
  if (res.ok) return res.text()

  let detail = ''
  try {
    detail = (await res.json()).detail ?? ''
  } catch {
    // Not a JSON error from our backend: the proxy could not reach it.
  }
  if (!detail && res.status >= 500) throw new Error(SERVER_DOWN)
  throw new Error(detail || `O servidor respondeu com erro ${res.status}.`)
}
