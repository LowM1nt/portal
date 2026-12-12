using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Portal.Api.Dados;
using Portal.Api.Dados.Entidades;

namespace Portal.Api.Tests;

/// <summary>Listagem de deploys por mês (visões Mês e Lista) e restauração de deploy cancelado (Desfazer).</summary>
[Collection("postgres")]
public class DeploysMesERestaurarTests
{
    private readonly PostgresFixture _pg;

    public DeploysMesERestaurarTests(PostgresFixture pg) => _pg = pg;

    private async Task<ApiFactory> NovaApiAsync()
    {
        var api = new ApiFactory("Testing", await _pg.NovoBancoAsync());
        await api.MigrarAsync();
        return api;
    }

    private static async Task<Guid> CriarWorkspace(ApiFactory api, Guid usuario, string nome = "Time")
    {
        using var c = api.ClienteCom(usuario);
        using var r = await c.PostAsJsonAsync("/api/workspaces", new { nome });
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static async Task<Guid> CriarRepositorio(ApiFactory api, Guid workspace, string nome = "acme/portal")
    {
        using var escopo = api.Services.CreateScope();
        var db = escopo.ServiceProvider.GetRequiredService<PortalDbContext>();
        var repo = new Repositorio { WorkspaceId = workspace, Nome = nome };
        db.Repositorios.Add(repo);
        await db.SaveChangesAsync();
        return repo.Id;
    }

    private static async Task<Guid> CriarDeploy(HttpClient c, Guid repo, string titulo, DateTimeOffset quando)
    {
        using var r = await c.PostAsJsonAsync("/api/deploys",
            new { repositorioId = repo, titulo, ambiente = "producao", agendadoPara = quando });
        Assert.Equal(HttpStatusCode.Created, r.StatusCode);
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    [Fact]
    public async Task Listar_por_mes_traz_so_o_mes_e_isola_por_workspace()
    {
        await using var api = await NovaApiAsync();
        var ana = Guid.NewGuid();
        var beto = Guid.NewGuid();
        var wsAna = await CriarWorkspace(api, ana, "Ana");
        var wsBeto = await CriarWorkspace(api, beto, "Beto");
        var repoAna = await CriarRepositorio(api, wsAna);
        var repoBeto = await CriarRepositorio(api, wsBeto);
        using var cAna = api.ClienteCom(ana, workspace: wsAna);
        using var cBeto = api.ClienteCom(beto, workspace: wsBeto);

        await CriarDeploy(cAna, repoAna, "Novembro", new DateTimeOffset(2026, 11, 30, 23, 59, 0, TimeSpan.Zero));
        await CriarDeploy(cAna, repoAna, "Dezembro 2", new DateTimeOffset(2026, 12, 20, 14, 0, 0, TimeSpan.Zero));
        await CriarDeploy(cAna, repoAna, "Dezembro 1", new DateTimeOffset(2026, 12, 1, 0, 0, 0, TimeSpan.Zero));
        await CriarDeploy(cAna, repoAna, "Janeiro", new DateTimeOffset(2027, 1, 1, 0, 0, 0, TimeSpan.Zero));
        await CriarDeploy(cBeto, repoBeto, "Outro workspace", new DateTimeOffset(2026, 12, 10, 10, 0, 0, TimeSpan.Zero));

        using var r = await cAna.GetAsync("/api/deploys?mes=2026-12");

        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var titulos = (await Json(r)).EnumerateArray().Select(x => x.GetProperty("titulo").GetString()).ToArray();
        Assert.Equal(new[] { "Dezembro 1", "Dezembro 2" }, titulos);
    }

    [Theory]
    [InlineData("mes=2026-13")]
    [InlineData("mes=2026-00")]
    [InlineData("mes=2026-1")]
    [InlineData("mes=invalido")]
    [InlineData("semana=2026-W50&mes=2026-12")]
    public async Task Listar_por_mes_invalido_devolve_400(string query)
    {
        await using var api = await NovaApiAsync();
        var dono = Guid.NewGuid();
        var ws = await CriarWorkspace(api, dono);
        using var c = api.ClienteCom(dono, workspace: ws);

        using var r = await c.GetAsync($"/api/deploys?{query}");

        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.False(string.IsNullOrWhiteSpace((await Json(r)).GetProperty("erro").GetString()));
    }

    [Fact]
    public async Task Restaurar_deploy_cancelado_volta_para_agendado_e_isola_workspace()
    {
        await using var api = await NovaApiAsync();
        var ana = Guid.NewGuid();
        var beto = Guid.NewGuid();
        var wsAna = await CriarWorkspace(api, ana, "Ana");
        var wsBeto = await CriarWorkspace(api, beto, "Beto");
        var repo = await CriarRepositorio(api, wsAna);
        using var cAna = api.ClienteCom(ana, workspace: wsAna);
        using var cBeto = api.ClienteCom(beto, workspace: wsBeto);
        var id = await CriarDeploy(cAna, repo, "Deploy A", DateTimeOffset.UtcNow);

        // Não cancelado -> 409
        using (var r = await cAna.PostAsync($"/api/deploys/{id}/restaurar", null))
            Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);

        // Cancela -> restaura -> volta para agendado
        (await cAna.DeleteAsync($"/api/deploys/{id}")).Dispose();

        // Outro workspace -> 404 (IDOR)
        using (var r = await cBeto.PostAsync($"/api/deploys/{id}/restaurar", null))
            Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);

        using (var r = await cAna.PostAsync($"/api/deploys/{id}/restaurar", null))
        {
            Assert.Equal(HttpStatusCode.OK, r.StatusCode);
            Assert.Equal("agendado", (await Json(r)).GetProperty("status").GetString());
        }
    }
}
