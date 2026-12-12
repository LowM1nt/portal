import { useMemo, useState, type ReactNode } from 'react'
import { chaveDia, chaveDiaUtc, diasDaSemana, periodo, proximaSemana, rotuloSemana, semanaAnterior } from './semana.ts'
import {
  diasDaGradeDoMes,
  hrefDeploys,
  mesAnterior,
  nomeMes,
  proximoMes,
  rotuloMes,
  type VisaoDeploys,
} from './mes.ts'
import { useAuth } from '../auth/AuthProvider.tsx'
import { useDeploysDaSemana, useDeploysDoMes, type Deploy, type Fonte } from './useDeploysDaSemana.ts'
import { useAvisoDeErro } from '../../ui/avisos.ts'
import { Carregando, EstadoErro, EstadoVazio } from '../../ui/Estados.tsx'
import { IconeAvancar, IconeDeploys, IconeVoltar } from '../../ui/icones.tsx'
import { STATUS_DEPLOY } from '../deploys/api.ts'
import './calendario.css'

const diaSemana = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
const diaNumero = new Intl.DateTimeFormat('pt-BR', { day: 'numeric' })
const diaLongo = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
const dataCurta = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })

const AMBIENTES: Record<string, string> = { producao: 'produção', homologacao: 'homologação' }
const DIAS_CAB = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
const VISOES: readonly { id: VisaoDeploys; nome: string }[] = [
  { id: 'semana', nome: 'Semana' },
  { id: 'mes', nome: 'Mês' },
  { id: 'lista', nome: 'Lista' },
]

const semPonto = (texto: string) => texto.replace('.', '')

type Props = {
  /** Abre o detalhe do deploy (marcar como foi, editar, cancelar). */
  aoAbrir?: (id: string) => void
  /** Ação do estado vazio (ex.: "Novo deploy"). */
  acaoVazio?: ReactNode
  /** Muda depois de criar, editar, marcar ou cancelar um deploy: busca de novo sem piscar. */
  versao?: number
  /** Visão ativa (Semana, Mês ou Lista). Padrão: Semana. */
  visao?: VisaoDeploys
  /** Se informado, exibe o seletor Semana / Mês / Lista. */
  aoMudarVisao?: (v: VisaoDeploys) => void
}

export function Calendario(props: Props) {
  const { api, workspaceAtivo } = useAuth()
  const fonte = useMemo<Fonte>(
    () => ({ buscar: api, caminho: '/api/deploys', escopo: workspaceAtivo?.id ?? '' }),
    [api, workspaceAtivo?.id],
  )
  return <CalendarioDaFonte fonte={fonte} {...props} />
}

/** Calendário de uma fonte de dados; sem `aoAbrir` é somente leitura (a demo, sem sessão). */
export function CalendarioDaFonte({ fonte, aoAbrir, acaoVazio, versao = 0, visao = 'semana', aoMudarVisao }: Props & { fonte: Fonte }) {
  const [semana, setSemana] = useState(() => rotuloSemana(new Date()))
  const [mes, setMes] = useState(() => rotuloMes(new Date()))
  const porSemana = visao === 'semana'
  const resSemana = useDeploysDaSemana(semana, fonte, versao)
  const resMes = useDeploysDoMes(mes, fonte, versao, !porSemana)
  const { carregando, erro, vazio, dados, recarregar } = porSemana ? resSemana : resMes

  const dias = diasDaSemana(semana)
  const gradeMes = useMemo(() => diasDaGradeDoMes(mes), [mes])
  const hoje = chaveDia(new Date())
  useAvisoDeErro(erro, 'Os deploys não vieram', 'Pode ser a conexão. O botão "Tentar de novo" está logo ali.')

  const porDia = useMemo(() => {
    const mapa = new Map<string, Deploy[]>()
    for (const d of dados) {
      const chave = chaveDiaUtc(new Date(d.agendadoPara))
      mapa.set(chave, [...(mapa.get(chave) ?? []), d])
    }
    return mapa
  }, [dados])

  const cartaoDeploy = (d: Deploy, compacto = false) => (
    <article
      key={d.id}
      className={`dep${compacto ? ' dep-compacto' : ''}${d.status === 'cancelado' ? ' dep-cancelado' : ''}${aoAbrir ? ' dep-clicavel' : ''}`}
      data-testid="cartao-deploy"
    >
      {aoAbrir ? (
        <a
          className="dep-titulo link-esticado"
          title={d.titulo}
          href={`#/deploys/${encodeURIComponent(d.id)}`}
          onClick={(e) => {
            e.preventDefault()
            aoAbrir(d.id)
          }}
        >
          {d.titulo}
        </a>
      ) : (
        <span className="dep-titulo" title={d.titulo}>
          {d.titulo}
        </span>
      )}
      <span className="dep-linha">
        <time className="dep-hora" dateTime={d.agendadoPara}>
          {hora.format(new Date(d.agendadoPara))}
        </time>
        <span className="dep-ambiente">{AMBIENTES[d.ambiente] ?? d.ambiente}</span>
      </span>
      {!compacto && d.status !== 'agendado' && STATUS_DEPLOY[d.status] && (
        <span className={`selo ${STATUS_DEPLOY[d.status].classe}`}>{STATUS_DEPLOY[d.status].nome}</span>
      )}
    </article>
  )

  let corpo
  if (carregando) {
    corpo = porSemana ? (
      <Carregando className="semana-carregando">
        <div className="semana">
          {dias.map((dia) => (
            <div key={chaveDia(dia)} className="cartao dia">
              <span className="osso osso-linha" />
              <span className="osso osso-cartao" />
            </div>
          ))}
        </div>
      </Carregando>
    ) : (
      <Carregando className="cartao tela-carregando">
        <span className="osso osso-titulo" />
        <span className="osso osso-bloco" />
        <span className="osso osso-bloco" />
      </Carregando>
    )
  } else if (erro) {
    corpo = (
      <div className="cartao">
        <EstadoErro
          titulo="Ops, não deu pra carregar os deploys."
          texto="Seus dados estão seguros. Tenta de novo?"
          aoTentar={recarregar}
        />
      </div>
    )
  } else if (vazio) {
    corpo = (
      <div className="cartao">
        <EstadoVazio
          icone={<IconeDeploys />}
          titulo={porSemana ? 'Nenhum deploy nesta semana' : 'Nenhum deploy neste mês'}
          texto={
            porSemana
              ? 'Semana tranquila por aqui. Quando o time agendar um deploy, ele aparece neste calendário.'
              : 'Mês tranquilo por aqui. Quando o time agendar um deploy, ele aparece aqui.'
          }
          acao={acaoVazio}
        />
      </div>
    )
  } else if (visao === 'semana') {
    corpo = (
      <ul className="semana" aria-label="Deploys da semana">
        {dias.map((dia) => {
          const chave = chaveDia(dia)
          const doDia = porDia.get(chave) ?? []
          const eHoje = chave === hoje
          return (
            <li
              key={chave}
              className={`cartao dia${eHoje ? ' dia-hoje' : ''}${doDia.length ? '' : ' dia-livre'}`}
              data-dia={chave}
              aria-label={`${diaLongo.format(dia)}${eHoje ? ', hoje' : ''}`}
            >
              <div className="dia-cab" aria-hidden="true">
                <b>
                  {semPonto(diaSemana.format(dia))}
                  {eHoje && ' · hoje'}
                </b>
                <strong>{diaNumero.format(dia)}</strong>
              </div>
              {doDia.map((d) => cartaoDeploy(d))}
              {doDia.length === 0 && <span className="dia-vazio">Livre</span>}
            </li>
          )
        })}
      </ul>
    )
  } else if (visao === 'mes') {
    corpo = (
      <div className="mes-bloco">
        <div className="mes-cab-dias" aria-hidden="true">
          {DIAS_CAB.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <ul className="mes-grade" aria-label="Deploys do mês">
          {gradeMes.map(({ data, chave, doMes }) => {
            const doDia = porDia.get(chave) ?? []
            const eHoje = chave === hoje
            return (
              <li
                key={chave}
                className={`cartao mes-celula${eHoje ? ' dia-hoje' : ''}${doMes ? '' : ' mes-fora'}${doDia.length ? '' : ' mes-celula-livre'}`}
                data-dia={chave}
                aria-label={`${diaLongo.format(data)}${eHoje ? ', hoje' : ''}`}
              >
                <div className="mes-celula-cab" aria-hidden="true">
                  <strong>{diaNumero.format(data)}</strong>
                  {eHoje && <b>hoje</b>}
                </div>
                {doDia.map((d) => cartaoDeploy(d, true))}
              </li>
            )
          })}
        </ul>
      </div>
    )
  } else {
    corpo = (
      <div className="cartao deploys-lista">
        <div className="tabela-wrap so-desk">
          <table className="tabela" aria-label="Lista de deploys do mês">
            <thead>
              <tr>
                <th>Deploy</th>
                <th>Quando</th>
                <th>Ambiente</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {dados.map((d) => {
                const st = STATUS_DEPLOY[d.status] ?? STATUS_DEPLOY.agendado
                return (
                  <tr key={d.id} className={d.status === 'cancelado' ? 'dep-cancelado' : undefined}>
                    <td className="tabela-titulo">
                      {aoAbrir ? (
                        <a
                          className="dep-titulo"
                          href={`#/deploys/${encodeURIComponent(d.id)}`}
                          onClick={(e) => {
                            e.preventDefault()
                            aoAbrir(d.id)
                          }}
                        >
                          {d.titulo}
                        </a>
                      ) : (
                        <span className="dep-titulo">{d.titulo}</span>
                      )}
                    </td>
                    <td className="mono">{dataCurta.format(new Date(d.agendadoPara))}</td>
                    <td className="mono">{AMBIENTES[d.ambiente] ?? d.ambiente}</td>
                    <td>
                      <span className={`selo ${st.classe}`}>{st.nome}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="deploys-cartoes-cel so-cel">
          {dados.map((d) => cartaoDeploy(d))}
        </div>
      </div>
    )
  }

  return (
    <section className="calendario" aria-label="Calendário de deploys">
      <div className="calendario-topo">
        <div className="calendario-barra">
          <button
            type="button"
            className="botao botao-secundario botao-icone"
            aria-label={porSemana ? 'Semana anterior' : 'Mês anterior'}
            onClick={() => (porSemana ? setSemana(semanaAnterior(semana)) : setMes(mesAnterior(mes)))}
          >
            <IconeVoltar />
          </button>
          <h2 className="calendario-semana">{porSemana ? periodo(dias) : nomeMes(mes)}</h2>
          <button
            type="button"
            className="botao botao-secundario botao-icone"
            aria-label={porSemana ? 'Próxima semana' : 'Próximo mês'}
            onClick={() => (porSemana ? setSemana(proximaSemana(semana)) : setMes(proximoMes(mes)))}
          >
            <IconeAvancar />
          </button>
        </div>
        {aoMudarVisao && (
          <nav className="segmento" aria-label="Visualização dos deploys">
            {VISOES.map((v) => (
              <a
                key={v.id}
                className="segmento-op"
                href={hrefDeploys(v.id)}
                aria-current={v.id === visao ? 'true' : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  aoMudarVisao(v.id)
                }}
              >
                {v.nome}
              </a>
            ))}
          </nav>
        )}
      </div>
      {corpo}
    </section>
  )
}
