import { useEffect, useId, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthProvider.tsx'
import { pedeRevisaoDe } from '../conta/github.ts'
import { buscarFila, type PrRevisao, type StatusCi } from './api.ts'
import { haQuantoTempo } from './tempo.ts'
import { useAvisoDeErro, useAvisos } from '../../ui/avisos.ts'
import { Carregando, EstadoErro, EstadoVazio } from '../../ui/Estados.tsx'
import { IconeRevisoes } from '../../ui/icones.tsx'
import './fila.css'

export type FiltroRevisoes = 'minhas' | 'todas' | 'sem' | 'arquivadas'

const CI: Record<StatusCi, { rotulo: string; classe: string }> = {
  sucesso: { rotulo: 'Sucesso', classe: 'selo-ok' },
  falhou: { rotulo: 'Falhou', classe: 'selo-erro' },
  rodando: { rotulo: 'Rodando', classe: 'selo-andamento' },
  'sem CI': { rotulo: 'Sem CI', classe: 'selo-neutro' },
}

type Resultado = { chave: string; lista: PrRevisao[] | null }

const chavePr = (p: Pick<PrRevisao, 'repositorio' | 'numero'>) => `${p.repositorio}#${p.numero}`

/** Só permite links http(s) vindos da API/GitHub; neutraliza javascript:/data: XSS. */
function urlSegura(url: string): string {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '#'
  } catch {
    return '#'
  }
}

function lerArquivadas(wsId: string): string[] {
  if (!wsId) return []
  try {
    const bruto = window.localStorage.getItem(`releasy:revisoes-arquivadas:${wsId}`)
    const parsed: unknown = bruto ? JSON.parse(bruto) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function salvarArquivadas(wsId: string, lista: string[]) {
  if (!wsId) return
  try {
    window.localStorage.setItem(`releasy:revisoes-arquivadas:${wsId}`, JSON.stringify(lista))
  } catch {
    // Armazenamento bloqueado/cheio: mantém só em memória.
  }
}

/**
 * Fila de revisão: suporta Esperando você, Todas, Sem revisor e Arquivadas (`#/revisoes?f=...`).
 * `soMinhas` permanece para compatibilidade: quando `filtro` não é passado, `soMinhas` escolhe entre `minhas` e `todas`.
 */
export function FilaRevisao({ soMinhas = true, filtro }: { soMinhas?: boolean; filtro?: FiltroRevisoes }) {
  const { api, workspaceAtivo, githubLogin } = useAuth()
  const { avisar } = useAvisos()
  const wsId = workspaceAtivo?.id ?? ''
  const [tentativa, setTentativa] = useState(0)
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [repo, setRepo] = useState('')
  const [revisor, setRevisor] = useState('')
  const [arqEstado, setArqEstado] = useState<{ wsId: string; lista: string[] }>(() => ({ wsId, lista: lerArquivadas(wsId) }))
  const arquivadas = arqEstado.wsId === wsId ? arqEstado.lista : lerArquivadas(wsId)
  const id = useId()
  const chave = `${wsId}#${tentativa}`

  useEffect(() => {
    let ativo = true
    buscarFila(api)
      .then((lista) => ativo && setResultado({ chave, lista }))
      .catch(() => ativo && setResultado({ chave, lista: null }))
    return () => {
      ativo = false
    }
  }, [api, chave])

  const lista = resultado?.chave === chave ? resultado.lista : null
  const pronto = resultado?.chave === chave
  useAvisoDeErro(pronto && lista === null, 'A fila não veio', 'Pode ser a conexão. Dá pra tentar de novo ali na fila.')

  const arquivadasSet = useMemo(() => new Set(arquivadas), [arquivadas])
  const ativas = useMemo(() => (lista ?? []).filter((p) => !arquivadasSet.has(chavePr(p))), [lista, arquivadasSet])
  const listaArquivadas = useMemo(() => (lista ?? []).filter((p) => arquivadasSet.has(chavePr(p))), [lista, arquivadasSet])

  const filtroAtivo: FiltroRevisoes = filtro ?? (soMinhas ? 'minhas' : 'todas')
  const minhas = Boolean(githubLogin) && filtroAtivo === 'minhas'

  function alternarArquivo(p: PrRevisao, arquivar: boolean) {
    const k = chavePr(p)
    const aplicar = (novoEstado: boolean) => {
      setArqEstado((atual) => {
        const baseLista = atual.wsId === wsId ? atual.lista : lerArquivadas(wsId)
        const next = novoEstado ? [...new Set([...baseLista, k])] : baseLista.filter((x) => x !== k)
        salvarArquivadas(wsId, next)
        return { wsId, lista: next }
      })
    }
    aplicar(arquivar)
    avisar({
      tipo: 'ok',
      titulo: arquivar ? 'PR arquivada' : 'PR voltou pra fila',
      texto: `“${p.titulo}” ${arquivar ? 'foi pra aba Arquivadas.' : 'voltou pras revisões ativas.'}`,
      acao: { rotulo: 'Desfazer', executar: () => aplicar(!arquivar) },
    })
  }

  const repositorios = useMemo(() => [...new Set((lista ?? []).map((p) => p.repositorio))].sort(), [lista])
  const revisores = useMemo(() => [...new Set((lista ?? []).flatMap((p) => p.revisores))].sort(), [lista])

  let corpo
  if (!pronto) {
    corpo = (
      <Carregando className="cartao fila-carregando">
        {[0, 1, 2, 3].map((n) => (
          <span key={n} className="osso osso-fila" />
        ))}
      </Carregando>
    )
  } else if (lista === null) {
    corpo = (
      <div className="cartao">
        <EstadoErro
          titulo="Ops, não deu pra carregar a fila de revisão."
          texto="Seus dados estão seguros. Tenta de novo?"
          aoTentar={() => setTentativa((n) => n + 1)}
        />
      </div>
    )
  } else {
    const base =
      filtroAtivo === 'arquivadas'
        ? listaArquivadas
        : filtroAtivo === 'sem'
          ? ativas.filter((p) => p.revisores.length === 0)
          : minhas
            ? ativas.filter((p) => pedeRevisaoDe(p.revisores, githubLogin))
            : ativas

    const visiveis = base.filter((p) => (!repo || p.repositorio === repo) && (!revisor || p.revisores.includes(revisor)))
    const filtrando = Boolean(repo || revisor)
    const agora = new Date()
    corpo =
      visiveis.length === 0 ? (
        <div className="cartao">
          <EstadoVazio
            icone={<IconeRevisoes />}
            titulo={
              filtroAtivo === 'arquivadas'
                ? 'Nenhuma PR arquivada'
                : filtroAtivo === 'sem' && !filtrando
                  ? 'Todas as PRs têm revisor'
                  : minhas && !filtrando
                    ? 'Nada esperando você'
                    : 'Nenhuma PR esperando revisão'
            }
            texto={
              filtrando
                ? 'Nada com esses filtros. Que tal ver tudo?'
                : filtroAtivo === 'arquivadas'
                  ? 'Quando você arquivar uma PR da fila, ela fica guardada aqui.'
                  : minhas
                    ? 'Ninguém pediu a sua revisão agora. Dá uma olhada na fila do time em "Todas".'
                    : 'Fila zerada! Bom trabalho, time.'
            }
            acao={
              filtrando && (
                <button
                  type="button"
                  className="botao botao-secundario"
                  onClick={() => {
                    setRepo('')
                    setRevisor('')
                  }}
                >
                  Limpar filtros
                </button>
              )
            }
          />
        </div>
      ) : (
        <div className="cartao fila">
          <div className="fila-cab" aria-hidden="true">
            <span>Pull request</span>
            <span>Autor</span>
            <span>Revisores</span>
            <span>CI</span>
            <span className="fila-dir">Atualizada</span>
          </div>
          <ul className="fila-lista" aria-label="PRs esperando revisão">
            {visiveis.map((p) => {
              const ci = CI[p.statusCi] ?? CI['sem CI']
              const arquivada = arquivadasSet.has(chavePr(p))
              return (
                <li key={chavePr(p)} className="fila-linha">
                  <span className="fila-pr">
                    <a href={urlSegura(p.url)} target="_blank" rel="noopener noreferrer" className="fila-titulo">
                      {p.titulo}
                    </a>
                    <span className="fila-repo">{p.repositorio}</span>
                  </span>
                  <span className="fila-autor">{p.autor}</span>
                  <span className="fila-revisores">{p.revisores.join(', ') || 'Sem revisor'}</span>
                  <span className="fila-ci">
                    <span className={`selo ${ci.classe}`}>{ci.rotulo}</span>
                  </span>
                  <span className="fila-tempo">
                    <span>{haQuantoTempo(p.atualizadaEm, agora)}</span>
                    <button
                      type="button"
                      className="link-botao"
                      onClick={() => alternarArquivo(p, !arquivada)}
                    >
                      {arquivada ? 'Desarquivar' : 'Arquivar'}
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )
  }

  return (
    <section className="fila-revisao" aria-label="Fila de revisão">
      {pronto && lista !== null && (
        <nav className="segmento" aria-label="Quais PRs mostrar">
          {githubLogin && (
            <a className="segmento-op" href="#/revisoes" aria-current={filtroAtivo === 'minhas' ? 'true' : undefined}>
              Esperando você
              <span className="segmento-cont">{ativas.filter((p) => pedeRevisaoDe(p.revisores, githubLogin)).length}</span>
            </a>
          )}
          <a
            className="segmento-op"
            href="#/revisoes?f=todas"
            aria-current={filtroAtivo === 'todas' || (!githubLogin && filtroAtivo === 'minhas') ? 'true' : undefined}
          >
            Todas
            <span className="segmento-cont">{ativas.length}</span>
          </a>
          <a className="segmento-op" href="#/revisoes?f=sem" aria-current={filtroAtivo === 'sem' ? 'true' : undefined}>
            Sem revisor
            <span className="segmento-cont">{ativas.filter((p) => p.revisores.length === 0).length}</span>
          </a>
          <a className="segmento-op" href="#/revisoes?f=arquivadas" aria-current={filtroAtivo === 'arquivadas' ? 'true' : undefined}>
            Arquivadas
            <span className="segmento-cont">{listaArquivadas.length}</span>
          </a>
        </nav>
      )}
      {pronto && lista !== null && !githubLogin && (
        <p className="faixa-info" role="note">
          Configure seu login do GitHub em <a href="#/conta">Minha conta</a> pra ver só o que espera a sua revisão.
        </p>
      )}
      {pronto && lista !== null && (
        <div className="fila-filtros">
          <div className="campo">
            <label className="campo-rotulo" htmlFor={`${id}-repo`}>
              Repositório
            </label>
            <select id={`${id}-repo`} className="controle" value={repo} onChange={(e) => setRepo(e.target.value)}>
              <option value="">Todos</option>
              {repositorios.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label className="campo-rotulo" htmlFor={`${id}-revisor`}>
              Revisor
            </label>
            <select
              id={`${id}-revisor`}
              className="controle"
              value={revisor}
              onChange={(e) => setRevisor(e.target.value)}
            >
              <option value="">Todos</option>
              {revisores.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {corpo}
    </section>
  )
}
