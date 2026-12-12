import { chaveDia } from './semana.ts'

export type VisaoDeploys = 'semana' | 'mes' | 'lista'

export function visaoDeploysDaRota(params: URLSearchParams): VisaoDeploys {
  const v = params.get('v')
  if (v === 'mes' || v === 'lista') return v
  return 'semana'
}

export function hrefDeploys(visao: VisaoDeploys): string {
  return visao === 'semana' ? '#/deploys' : `#/deploys?v=${visao}`
}

/** Rótulo 'AAAA-MM' do mês de uma data local. */
export function rotuloMes(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function partesMes(m: string): [number, number] {
  const r = /^(\d{4})-(\d{2})$/.exec(m)
  if (!r) throw new Error(`Rótulo de mês inválido: ${m}`)
  return [Number(r[1]), Number(r[2])]
}

function deslocarMes(m: string, delta: number): string {
  const [ano, mes] = partesMes(m)
  return rotuloMes(new Date(ano, mes - 1 + delta, 1))
}

export const mesAnterior = (m: string): string => deslocarMes(m, -1)
export const proximoMes = (m: string): string => deslocarMes(m, 1)

const formatoMesAno = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })

/** "dezembro de 2026" com a primeira letra maiúscula. */
export function nomeMes(m: string): string {
  const [ano, mes] = partesMes(m)
  const texto = formatoMesAno.format(new Date(ano, mes - 1, 1))
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

export type DiaDaGrade = { data: Date; chave: string; doMes: boolean }

/** Grade completa de semanas (segunda a domingo) que cobrem o mês. */
export function diasDaGradeDoMes(m: string): DiaDaGrade[] {
  const [ano, mes] = partesMes(m)
  const primeiro = new Date(ano, mes - 1, 1)
  const ultimo = new Date(ano, mes, 0)
  const deslocInicio = (primeiro.getDay() + 6) % 7 // segunda = 0
  const deslocFim = 6 - ((ultimo.getDay() + 6) % 7)
  const inicio = new Date(ano, mes - 1, 1 - deslocInicio)
  const total = deslocInicio + ultimo.getDate() + deslocFim
  return Array.from({ length: total }, (_, i) => {
    const data = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i)
    return { data, chave: chaveDia(data), doMes: data.getMonth() === mes - 1 }
  })
}
