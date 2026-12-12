import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { chamadas, json, montarApp, stubApi } from '../../test/app.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('Bloco 2 — Revisões arquivadas, editar/excluir Bugs e excluir Roadmap', () => {
  it('arquivar e desarquivar PR com botão Desfazer no toast', async () => {
    stubApi({
      'GET /api/revisoes': [
        {
          repositorio: 'acme/portal',
          numero: 42,
          titulo: 'Ajustar cabeçalho',
          autor: 'ana',
          revisores: [],
          statusCi: 'sucesso',
          url: 'https://github.com/acme/portal/pull/42',
          atualizadaEm: new Date().toISOString(),
        },
      ],
    })
    montarApp('#/revisoes?f=todas')
    expect(await screen.findByText('Ajustar cabeçalho')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }))
    expect(await screen.findByText('PR arquivada')).toBeInTheDocument()
    expect(await screen.findByText('Nenhuma PR esperando revisão')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(await screen.findByText('Ajustar cabeçalho')).toBeInTheDocument()
  })

  it('neutraliza URL javascript: na fila de revisão (anti-XSS)', async () => {
    stubApi({
      'GET /api/revisoes': [
        {
          repositorio: 'acme/portal',
          numero: 99,
          titulo: 'PR maliciosa',
          autor: 'eve',
          revisores: [],
          statusCi: 'sucesso',
          url: 'javascript:alert(1)',
          atualizadaEm: new Date().toISOString(),
        },
      ],
    })
    montarApp('#/revisoes?f=todas')
    const link = await screen.findByRole('link', { name: 'PR maliciosa' })
    expect(link).toHaveAttribute('href', '#')
  })

  it('editar e excluir bug com confirmação e Desfazer', async () => {
    let bug = {
      id: 'b1',
      titulo: 'Botão some no mobile',
      relato: 'Ao rolar a tela some',
      passos: '',
      esperado: '',
      obtido: '',
      severidade: 'media',
      origem: 'manual',
      status: 'a_triar',
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    }
    const f = stubApi({
      'GET /api/bugs': () => json([bug]),
      'GET /api/triagem': [],
      'PUT /api/bugs/b1': (init: RequestInit | undefined) => {
        bug = { ...bug, ...JSON.parse(String(init?.body)) }
        return json(bug)
      },
      'DELETE /api/bugs/b1': () => new Response(null, { status: 204 }),
      'POST /api/bugs': () => json({ ...bug, id: 'b2' }, 201),
    })
    montarApp('#/bugs/b1?f=a_triar')
    const painel = await screen.findByRole('dialog', { name: 'Botão some no mobile' })

    fireEvent.click(within(painel).getByRole('button', { name: 'Editar' }))
    const modal = await screen.findByRole('dialog', { name: 'Editar bug' })
    fireEvent.change(within(modal).getByLabelText('Título'), { target: { value: 'Botão some no Safari' } })
    fireEvent.click(within(modal).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Bug atualizado!')).toBeInTheDocument()
    expect(chamadas(f, 'PUT /api/bugs/b1')).toHaveLength(1)

    const painelAtualizado = await screen.findByRole('dialog', { name: 'Botão some no Safari' })
    fireEvent.click(within(painelAtualizado).getByRole('button', { name: 'Excluir' }))
    const confirmar = await screen.findByRole('dialog', { name: 'Excluir este bug?' })
    fireEvent.click(within(confirmar).getByRole('button', { name: 'Excluir' }))
    expect(await screen.findByText('Bug excluído')).toBeInTheDocument()
    expect(chamadas(f, 'DELETE /api/bugs/b1')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(await screen.findByText('Bug restaurado!')).toBeInTheDocument()
    expect(chamadas(f, 'POST /api/bugs')).toHaveLength(1)
  })

  it('excluir item do roadmap com confirmação e Desfazer', async () => {
    const item = {
      id: 'i1',
      titulo: 'Notificações por e-mail',
      descricao: 'Avisar convites',
      status: 'planejado',
      prazo: '2026-12-20',
      progresso: 30,
      deployId: null,
      pullRequestId: null,
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    }
    const f = stubApi({
      'GET /api/roadmap': [item],
      'DELETE /api/roadmap/i1': () => new Response(null, { status: 204 }),
      'POST /api/roadmap': () => json({ ...item, id: 'i2' }, 201),
    })
    montarApp('#/roadmap/i1')
    const painel = await screen.findByRole('dialog', { name: 'Editar item' })
    fireEvent.click(within(painel).getByRole('button', { name: 'Excluir' }))
    const confirmar = await screen.findByRole('dialog', { name: 'Excluir este item?' })
    fireEvent.click(within(confirmar).getByRole('button', { name: 'Excluir' }))
    expect(await screen.findByText('Item removido')).toBeInTheDocument()
    expect(chamadas(f, 'DELETE /api/roadmap/i1')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(await screen.findByText('Item restaurado!')).toBeInTheDocument()
    expect(chamadas(f, 'POST /api/roadmap')).toHaveLength(1)
  })
})
