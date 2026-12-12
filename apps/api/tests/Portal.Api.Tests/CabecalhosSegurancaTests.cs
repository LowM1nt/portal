using System.Net;

namespace Portal.Api.Tests;

/// <summary>Prova que a API devolve cabeçalhos de segurança defensivos e no-store nas rotas privadas.</summary>
[Collection("postgres")]
public class CabecalhosSegurancaTests
{
    private readonly PostgresFixture _pg;

    public CabecalhosSegurancaTests(PostgresFixture pg) => _pg = pg;

    [Fact]
    public async Task Respostas_da_api_trazem_nosniff_deny_csp_e_no_store_em_rotas_privadas()
    {
        await using var api = new ApiFactory("Testing", await _pg.NovoBancoAsync());
        await api.MigrarAsync();
        using var c = api.CreateClient();

        using var health = await c.GetAsync("/health");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
        Assert.Equal("nosniff", health.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", health.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("no-referrer", health.Headers.GetValues("Referrer-Policy").Single());
        Assert.Contains("frame-ancestors 'none'", health.Headers.GetValues("Content-Security-Policy").Single());

        using var privado = await c.GetAsync("/api/bugs");
        Assert.Equal(HttpStatusCode.Unauthorized, privado.StatusCode);
        Assert.True(privado.Headers.CacheControl?.NoStore);
    }
}
